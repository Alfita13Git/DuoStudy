from base64 import b64encode
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
import os
from pathlib import Path
from sqlite3 import connect
from threading import Barrier, Event
from urllib.parse import quote
from unittest.mock import Mock
from uuid import uuid4

import pytest
from alembic import command
from fastapi.testclient import TestClient
from sqlalchemy import event
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session

from app import main
from app.db import config
from app.db.config import materials_path
from app.db.migrations import migration_config, upgrade_database
from app.db.models import MAX_MATERIAL_BYTES, MaterialEjercicio
from app.main import create_app
from app.modules.catalog import materials


@pytest.fixture
def exercise_material_paths(client):
    def create_exercise(subject_name):
        subject = client.post("/asignaturas", json={"nombre": subject_name})
        assert subject.status_code == 201
        topics = f"/asignaturas/{subject.json()['id']}/temas"
        topic = client.post(topics, json={"nombre": "Tema sintético"})
        assert topic.status_code == 201
        exercises = f"{topics}/{topic.json()['id']}/ejercicios"
        exercise = client.post(exercises, json={"titulo": "Ejercicio", "enunciado": "Calcula 1 + 1."})
        assert exercise.status_code == 201
        return f"{exercises}/{exercise.json()['id']}/material"

    return create_exercise("Álgebra"), create_exercise("Física")


def upload(client, path, data=b"material\x00\xff\r\n", name="Guía nº 1.pdf", reference="Capítulo 3"):
    return client.post(path, json={
        "nombre": name,
        "referencia": reference,
        "contenido_base64": b64encode(data).decode("ascii"),
    })


def test_get_and_download_are_scoped_to_the_full_catalog_chain(client, exercise_material_paths):
    first, second = exercise_material_paths
    response = upload(client, first, reference="  Capítulo 3\n")
    assert response.status_code == 201
    assert response.json() == {"nombre": "Guía nº 1.pdf", "referencia": "Capítulo 3", "bytes": 12}
    assert client.get(first).json() == response.json()
    assert client.get(first).headers["cache-control"] == "no-store"
    download = client.get(first + "/archivo")
    assert download.status_code == 200
    assert download.content == b"material\x00\xff\r\n"
    assert download.headers["content-type"] == "application/octet-stream"
    assert download.headers["content-disposition"] == "attachment; filename*=UTF-8''" + quote("Guía nº 1.pdf")
    assert download.headers["x-content-type-options"] == "nosniff"
    assert client.get(second).json() is None
    assert client.get(second + "/archivo").status_code == 404
    unrelated = [
        first.replace("/asignaturas/1/", "/asignaturas/2/"),
        first.replace("/temas/1/", "/temas/2/"),
        first.replace("/ejercicios/1/", "/ejercicios/2/"),
        first.replace("/asignaturas/1/", "/asignaturas/999/"),
        first.replace("/temas/1/", "/temas/999/"),
        first.replace("/ejercicios/1/", "/ejercicios/999/"),
    ]
    for path in unrelated:
        assert client.get(path).status_code == 404
        assert client.get(path + "/archivo").status_code == 404
        assert upload(client, path).status_code == 404
    [stored] = list(materials_path().iterdir())
    assert len(stored.name) == 32
    assert stored.read_bytes() == download.content


@pytest.mark.parametrize("options", [
    {"reference": " \t\n"}, {"reference": "a\x00b"}, {"data": b""},
    {"name": "../fuera.txt"}, {"name": "..\\fuera.txt"}, {"name": "C:\\fuera.txt"},
    {"name": "//red/fuera.txt"}, {"name": "foo.txt:stream"}, {"name": "archivo\r.txt"},
])
def test_invalid_upload_has_no_effect(client, exercise_material_paths, options):
    path, _ = exercise_material_paths
    assert upload(client, path, **options).status_code == 422
    assert client.get(path).json() is None
    root = materials_path()
    assert not root.exists()
    assert not (root.parent / "fuera.txt").exists()


def test_oversized_download_name_does_not_block_the_attachment(client, db_path, exercise_material_paths):
    path, _ = exercise_material_paths
    oversized = "a" * 20_000 + ".txt"
    assert upload(client, path, data=b"a", name=oversized).status_code == 422
    assert client.get(path).json() is None
    assert upload(client, path, data=b"a").status_code == 201

    # A previous version could already have stored the oversized name.
    with closing(connect(db_path)) as database, database:
        database.execute("UPDATE material_ejercicio SET nombre = ?", (oversized,))
    assert client.get(path).json()["nombre"] == oversized
    download = client.get(path + "/archivo")
    assert download.status_code == 200
    assert download.headers["content-disposition"] == "attachment"
    assert download.content == b"a"


@pytest.mark.parametrize("reference", ["\ufeff", " \ufeff\t\ufeff\n"])
def test_blank_reference_does_not_prevent_valid_retry(client, exercise_material_paths, reference):
    path, _ = exercise_material_paths
    assert upload(client, path, data=b"x", reference=reference).status_code == 422
    assert client.get(path).json() is None
    assert not materials_path().exists()
    assert upload(client, path, data=b"x").status_code == 201
    assert client.get(path).json()["referencia"] == "Capítulo 3"


def test_invalid_format_and_body_limit(client, exercise_material_paths):
    path, _ = exercise_material_paths
    assert client.post(path, content=b"archivo").status_code == 415
    assert client.post(path, json={
        "nombre": "prueba.txt", "referencia": "Referencia", "contenido_base64": "%%%="
    }).status_code == 422
    response = client.post(
        path, headers={"Content-Type": "application/json"},
        content=b" " * (materials.MAX_BODY_BYTES + 1),
    )
    assert response.status_code == 413
    assert response.json()["detail"] == materials.BODY_TOO_LARGE
    assert client.get(path).json() is None
    assert not materials_path().exists()


def test_exact_limit_and_second_upload_preserve_original(client, exercise_material_paths):
    path, _ = exercise_material_paths
    original = b"X" * MAX_MATERIAL_BYTES
    assert upload(client, path, data=original + b"Y").status_code == 413
    assert client.get(path).json() is None
    assert not materials_path().exists()
    saved = upload(client, path, data=original, reference="a" * 65536)
    assert saved.status_code == 201
    assert saved.json()["bytes"] == MAX_MATERIAL_BYTES
    assert upload(client, path, data=b"Otro", name="Otro.txt").status_code == 409
    assert client.get(path).json() == saved.json()
    assert client.get(path + "/archivo").content == original
    assert len(list(materials_path().iterdir())) == 1


def test_parallel_uploads_keep_only_the_winner(client, exercise_material_paths):
    path, _ = exercise_material_paths
    ready = Barrier(2)

    def send(content):
        ready.wait(timeout=5)
        return upload(client, path, data=content)

    payloads = [b"Primero", b"Segundo"]
    with ThreadPoolExecutor(max_workers=2) as workers:
        responses = list(workers.map(send, payloads))
    assert sorted(response.status_code for response in responses) == [201, 409]
    winner = payloads[0 if responses[0].status_code == 201 else 1]
    assert client.get(path + "/archivo").content == winner
    assert len(list(materials_path().iterdir())) == 1


def test_write_failure_rolls_back_metadata_and_partial_copy(client, exercise_material_paths, monkeypatch):
    path, _ = exercise_material_paths

    def fail_after_partial_write(destination, data):
        destination.write(data[:1])
        raise OSError("Fallo sintético de escritura")

    with monkeypatch.context() as patch:
        patch.setattr(materials, "write_bytes", fail_after_partial_write)
        assert upload(client, path).status_code == 500
        assert client.get(path).json() is None
        assert not list(materials_path().iterdir())
    assert upload(client, path).status_code == 201


def test_commit_failure_removes_written_copy_and_rolls_back(client, exercise_material_paths):
    path, _ = exercise_material_paths
    engine = client.app.state.engine

    def fail_commit(_connection):
        assert len(list(materials_path().iterdir())) == 1
        raise OperationalError("COMMIT", None, Exception("Fallo sintético de SQLite"))

    event.listen(engine, "commit", fail_commit)
    try:
        assert upload(client, path).status_code == 500
    finally:
        event.remove(engine, "commit", fail_commit)
    assert client.get(path).json() is None
    assert not list(materials_path().iterdir())
    assert upload(client, path).status_code == 201


def test_missing_copy_is_reported_after_metadata_lookup(client, exercise_material_paths):
    path, _ = exercise_material_paths
    saved = upload(client, path)
    assert saved.status_code == 201
    [stored] = list(materials_path().iterdir())
    stored.rename(stored.with_suffix(".ausente"))
    assert client.get(path).json() == saved.json()
    download = client.get(path + "/archivo")
    assert download.status_code == 404
    assert download.json() == {"detail": "La copia local del archivo no está disponible."}


def test_material_operations_require_a_local_session(client, db_path, exercise_material_paths):
    path, _ = exercise_material_paths
    with TestClient(create_app(db_path)) as visitor:
        for headers in ({}, {"Authorization": "Bearer " + "0" * 64}):
            for response in (
                visitor.get(path, headers=headers),
                visitor.post(path, headers=headers, json={}),
                visitor.get(path + "/archivo", headers=headers),
            ):
                assert response.status_code == 401
                assert response.headers["www-authenticate"] == "Bearer"
    assert client.get(path).json() is None
    assert upload(client, path).status_code == 201
    assert client.get(path + "/archivo").content == b"material\x00\xff\r\n"


def test_material_access_without_a_configured_session(client, db_path, exercise_material_paths, monkeypatch):
    path, _ = exercise_material_paths
    monkeypatch.delenv("DUOSTUDY_MATERIAL_SESSION")
    with TestClient(create_app(db_path)) as visitor:
        assert visitor.get(path, headers=client.headers).status_code == 401
        assert visitor.post(path, headers=client.headers, json={}).status_code == 401
        assert visitor.get(path + "/archivo", headers=client.headers).status_code == 401


def test_interactive_session_uses_a_private_fragment_and_recovers_after_restart(
    client, db_path, exercise_material_paths, monkeypatch, capsys,
):
    from types import SimpleNamespace

    from app import main

    path, _ = exercise_material_paths
    frontend = db_path.parent / "frontend-compilado"
    frontend.mkdir()
    (frontend / "index.html").write_text("<h1>DuoStudy</h1>", encoding="utf-8")
    material = "/api" + path
    monkeypatch.setenv("DUOSTUDY_DB_PATH", str(db_path))
    monkeypatch.delenv("DUOSTUDY_MATERIAL_SESSION")
    monkeypatch.setattr(main, "sys", SimpleNamespace(stdout=SimpleNamespace(isatty=lambda: True)))
    sessions = {}

    def session_for_database(scope):
        from secrets import token_hex

        return sessions.setdefault(scope, token_hex(32))

    if os.name == "nt":
        monkeypatch.setattr(main, "interactive_material_session", session_for_database)
    else:
        monkeypatch.setenv("HOME", str(db_path.parent))
    with TestClient(create_app()) as development:
        assert not capsys.readouterr().out
        assert development.get(path).status_code == 401

    with TestClient(create_app(frontend=frontend), base_url="https://127.0.0.1") as local:
        line = capsys.readouterr().out.strip()
        assert "://" not in line
        token = line.split("#material-session=", 1)[1]
        assert len(bytes.fromhex(token)) == 32
        local.headers["Authorization"] = f"Bearer {token}"
        assert client.get(path).json() is None
        assert upload(local, material).status_code == 201
        assert local.get(material + "/archivo").content == b"material\x00\xff\r\n"

    with TestClient(create_app(frontend=frontend), base_url="https://127.0.0.1") as restarted:
        new_token = capsys.readouterr().out.strip().split("#material-session=", 1)[1]
        assert new_token == token
        download = material + "/archivo"
        assert restarted.get(material).status_code == 401
        assert restarted.get(download).status_code == 401
        assert restarted.get(material, headers={"Authorization": "Bearer w1." + "a" * 64}).status_code == 401
        restarted.headers["Authorization"] = f"Bearer {token}"
        assert restarted.get(material).status_code == 200
        assert restarted.get(download).content == b"material\x00\xff\r\n"

    if os.name != "nt":
        directory = db_path.parent / ".duostudy-material-sessions"
        assert directory.stat().st_mode & 0o077 == 0
        [credential] = directory.iterdir()
        assert credential.stat().st_mode & 0o077 == 0
        credential.chmod(0o644)
        with TestClient(create_app(frontend=frontend), base_url="https://127.0.0.1") as unsafe:
            assert unsafe.get(material, headers={"Authorization": f"Bearer {token}"}).status_code == 401


@pytest.mark.skipif(os.name != "nt", reason="Requiere el mutex nativo de Windows")
def test_concurrent_windows_sessions_keep_the_first_credential(monkeypatch):
    import ctypes

    first_write = Event()
    second_arrived = Event()
    credential = None
    writes = []
    load_library = ctypes.WinDLL
    kernel = load_library("kernel32", use_last_error=True)
    native_wait = kernel.WaitForSingleObject
    native_wait.argtypes = [ctypes.c_void_p, ctypes.c_ulong]
    native_wait.restype = ctypes.c_ulong
    waits = []

    def wait(handle, timeout):
        waits.append(handle)
        if len(waits) == 2:
            second_arrived.set()
        return native_wait(handle, timeout)

    def read(_target, _kind, _flags, result):
        if credential is None:
            if first_write.is_set():
                second_arrived.set()
            ctypes.set_last_error(1168)
            return False
        result._obj.contents = credential.contents
        return True

    def write(value, _flags):
        nonlocal credential
        if not first_write.is_set():
            first_write.set()
            assert second_arrived.wait(3)
        # Keep both the copied structure and its buffer alive like the native vault.
        blob = ctypes.create_string_buffer(ctypes.string_at(value._obj.blob, 32))
        copied = type(value._obj).from_buffer_copy(value._obj)
        copied.blob = ctypes.cast(blob, ctypes.c_void_p)
        writes.append((copied, blob))
        credential = ctypes.pointer(copied)
        return True

    vault = Mock(CredReadW=Mock(side_effect=read), CredWriteW=Mock(side_effect=write))
    mutex_api = Mock(
        CreateMutexW=kernel.CreateMutexW,
        WaitForSingleObject=Mock(side_effect=wait),
        ReleaseMutex=kernel.ReleaseMutex,
        CloseHandle=kernel.CloseHandle,
    )
    monkeypatch.setattr(ctypes, "WinDLL", lambda name, **_: vault if name == "advapi32" else mutex_api)
    scope = uuid4().hex
    with ThreadPoolExecutor(max_workers=2) as pool:
        first = pool.submit(materials.interactive_material_session, scope)
        assert first_write.wait(3)
        second = pool.submit(materials.interactive_material_session, scope)
        initial = first.result(timeout=6)
        assert second.result(timeout=6) == initial
    assert materials.interactive_material_session(scope) == initial
    assert len(writes) == 1


def test_legacy_fractional_metadata_returns_a_controlled_error(client, exercise_material_paths):
    path, _ = exercise_material_paths
    assert upload(client, path).status_code == 201
    with client.app.state.engine.begin() as connection:
        config = migration_config()
        config.attributes["connection"] = connection
        command.downgrade(config, "0007_material_ejercicio")
        connection.exec_driver_sql("UPDATE material_ejercicio SET bytes = 1.5")
        command.upgrade(config, "head")
    assert client.get(path).status_code == 409
    assert client.get(path + "/archivo").status_code == 409


def test_download_checks_the_bytes_actually_returned(client, exercise_material_paths):
    path, _ = exercise_material_paths
    assert upload(client, path, data=b"original").status_code == 201
    [stored] = list(materials_path().iterdir())
    stored.rename(stored.with_suffix(".original"))
    stored.write_bytes(b"alterado")
    response = client.get(path + "/archivo")
    assert response.status_code == 409
    assert response.json() == {"detail": "La copia local del archivo ha cambiado."}
    assert client.get(path).json()["bytes"] == 8


def test_legacy_copy_remains_associated_but_is_not_downloadable(client, exercise_material_paths):
    path, _ = exercise_material_paths
    assert upload(client, path, data=b"original").status_code == 201
    [stored] = list(materials_path().iterdir())
    legacy_key = "0123456789ab4def8123456789abcdef"
    legacy = stored.with_name(legacy_key)
    stored.rename(legacy)
    with Session(client.app.state.engine) as session, session.begin():
        session.get(MaterialEjercicio, 1).clave = legacy_key
    assert client.get(path).json()["bytes"] == 8
    response = client.get(path + "/archivo")
    assert response.status_code == 409
    assert response.json() == {"detail": "La copia local está pendiente de verificación."}
    assert legacy.read_bytes() == b"original"


def test_material_openapi_documents_binary_download_and_both_validation_shapes(client):
    path = "/asignaturas/{asignatura_id}/temas/{tema_id}/ejercicios/{ejercicio_id}/material"
    routes = client.get("/openapi.json").json()["paths"]
    post = routes[path]["post"]["responses"]
    download_route = routes[path + "/archivo"]["get"]
    for route in (routes[path]["get"], routes[path]["post"], download_route):
        assert route["security"] == [{"HTTPBearer": []}]
        assert "401" in route["responses"]
    for responses, codes in ((post, ("404", "409", "413", "415")),
                             (download_route["responses"], ("401", "404", "409"))):
        for code in codes:
            schema = responses[code]["content"]["application/json"]["schema"]
            assert schema["properties"]["detail"] == {"type": "string"}
    download = download_route["responses"]["200"]["content"]
    assert download["application/octet-stream"]["schema"] == {"type": "string", "format": "binary"}
    validation = routes[path]["post"]["responses"]["422"]["content"]["application/json"]["schema"]
    assert {item["type"] for item in validation["properties"]["detail"]["oneOf"]} == {"string", "array"}


def test_pending_disk_write_does_not_block_another_exercise_draft(
    client, exercise_material_paths, monkeypatch,
):
    first, second = exercise_material_paths
    writing = Event()
    release = Event()
    write_bytes = materials.write_bytes

    def paused_write(destination, content):
        writing.set()
        assert release.wait(15)
        write_bytes(destination, content)

    monkeypatch.setattr(materials, "write_bytes", paused_write)
    with ThreadPoolExecutor(max_workers=2) as workers:
        pending = workers.submit(upload, client, first)
        try:
            assert writing.wait(5)
            draft_path = second.removesuffix("/material") + "/respuesta/borrador"
            draft = workers.submit(
                client.put, draft_path, json={"texto": "Borrador sintético", "revision": 0},
            )
            assert draft.result(timeout=8).status_code == 200
            assert client.get(draft_path.removesuffix("/borrador")).json()["borrador"] == "Borrador sintético"
            assert not pending.done()
        finally:
            release.set()
        assert pending.result(timeout=5).status_code == 201


def test_materials_follow_explicit_database_without_material_override(tmp_path, monkeypatch):
    monkeypatch.delenv("DUOSTUDY_MATERIALS_PATH")
    database = tmp_path / "demo" / "catalogo.sqlite3"
    monkeypatch.setenv("DUOSTUDY_DB_PATH", str(database))
    assert materials_path() == database.parent / "materials"
    other = tmp_path / "otro" / "db.sqlite3"
    assert materials_path(other) == other.parent / "materials"


def test_pending_disk_read_does_not_block_another_exercise_draft(
    client, exercise_material_paths, monkeypatch,
):
    first, second = exercise_material_paths
    original = b"Adjunto de prueba"
    assert upload(client, first, data=original).status_code == 201
    [stored] = list(materials_path().iterdir())
    reading = Event()
    release = Event()
    open_file = type(stored).open

    def paused_open(path, mode="r", *args, **kwargs):
        if path == stored and mode == "rb":
            reading.set()
            assert release.wait(15)
        return open_file(path, mode, *args, **kwargs)

    monkeypatch.setattr(type(stored), "open", paused_open)
    with ThreadPoolExecutor(max_workers=2) as workers:
        pending = workers.submit(client.get, first + "/archivo")
        try:
            assert reading.wait(5)
            response_path = second.removesuffix("/material") + "/respuesta"
            draft = workers.submit(
                client.put, response_path + "/borrador",
                json={"texto": "Borrador sintético", "revision": 0},
            )
            assert draft.result(timeout=8).status_code == 200
            assert client.get(response_path).json()["borrador"] == "Borrador sintético"
            assert not pending.done()
        finally:
            release.set()
        download = pending.result(timeout=5)
        assert download.status_code == 200
        assert download.content == original


def test_download_preserves_verified_copy_in_previous_location(
    client, exercise_material_paths, tmp_path,
):
    path, _ = exercise_material_paths
    original = b"Adjunto original"
    assert upload(client, path, data=original).status_code == 201
    previous = client.app.state.materials_path
    [stored] = list(previous.iterdir())
    client.app.state.materials_path = tmp_path / "nuevo" / "materials"
    client.app.state.legacy_materials_path = previous

    download = client.get(path + "/archivo")
    assert download.status_code == 200
    assert download.content == original
    assert stored.read_bytes() == original
    assert not client.app.state.materials_path.exists()


def test_download_returns_json_when_primary_copy_probe_is_denied(
    client, exercise_material_paths, tmp_path, monkeypatch,
):
    path, _ = exercise_material_paths
    uploaded = upload(client, path)
    assert uploaded.status_code == 201
    [stored] = list(client.app.state.materials_path.iterdir())
    legacy = tmp_path / "legacy"
    legacy.mkdir()
    (legacy / stored.name).write_bytes(stored.read_bytes())
    client.app.state.legacy_materials_path = legacy
    original_exists = Path.exists

    def deny_primary_copy(candidate):
        if candidate == stored:
            raise PermissionError("Acceso denegado")
        return original_exists(candidate)

    monkeypatch.setattr(Path, "exists", deny_primary_copy)
    metadata = client.get(path)
    assert metadata.status_code == 200
    assert metadata.json() == uploaded.json()
    download = client.get(path + "/archivo")
    assert download.status_code == 500
    assert download.headers["content-type"] == "application/json"
    assert download.json() == {"detail": "No hemos podido leer la copia local del archivo."}


def test_invalid_materials_path_leaves_catalog_and_study_available(
    client, exercise_material_paths, db_path, monkeypatch,
):
    first, second = exercise_material_paths
    uploaded = upload(client, first)
    assert uploaded.status_code == 201
    monkeypatch.setenv("DUOSTUDY_MATERIALS_PATH", "materiales-relativos")

    with TestClient(create_app(db_path), headers=dict(client.headers)) as restarted:
        assert restarted.get("/asignaturas").status_code == 200
        exercise = first.removesuffix("/material")
        draft = restarted.put(exercise + "/respuesta/borrador", json={"revision": 0, "texto": "Borrador"})
        assert draft.status_code == 200
        assert draft.json()["borrador"] == "Borrador"
        assert restarted.get(first).json() == uploaded.json()
        assert restarted.get(first + "/archivo").json() == {"detail": materials.READ_ERROR}
        rejected = upload(restarted, second)
        assert rejected.status_code == 500
        assert rejected.json() == {"detail": materials.STORAGE_ERROR}
        assert restarted.get(second).json() is None

    assert client.get(first + "/archivo").content == b"material\x00\xff\r\n"


def test_legacy_inventory_failure_leaves_catalog_and_study_available(
    client, exercise_material_paths, db_path, tmp_path, monkeypatch, caplog,
):
    first, _ = exercise_material_paths
    legacy = tmp_path / "legacy"
    legacy.mkdir()
    monkeypatch.setattr(main, "legacy_materials_path", lambda _: legacy)
    engine = client.app.state.engine
    monkeypatch.setattr(main, "make_engine", lambda _: engine)

    def fail_inventory(_connection, _cursor, statement, parameters, *_):
        if "FROM material_ejercicio" in statement:
            raise OperationalError(statement, parameters, Exception("Fallo sintético de SQLite"))

    event.listen(engine, "before_cursor_execute", fail_inventory)
    try:
        with TestClient(create_app(db_path), headers=client.headers) as restarted:
            catalog = restarted.get("/asignaturas")
            assert catalog.status_code == 200
            assert [subject["nombre"] for subject in catalog.json()] == ["Álgebra", "Física"]
            draft_path = first.removesuffix("/material") + "/respuesta/borrador"
            draft = restarted.put(draft_path, json={"revision": 0, "texto": "Borrador"})
            assert draft.status_code == 200
            assert draft.json()["borrador"] == "Borrador"
        assert "No se pudo recuperar el inventario de materiales anteriores." in caplog.text
    finally:
        event.remove(engine, "before_cursor_execute", fail_inventory)


@pytest.mark.parametrize(("altered", "first_start", "denied_probe"), [
    (altered, first_start, None)
    for altered in (False, True)
    for first_start in ("A", "B", "B-other-parent", "B-explicit")
] + [
    (False, "B-explicit", "is_dir"),
    (False, "B-explicit", "exists"),
    (False, "B", "resolve"),
    (False, "B", "neighbor_is_dir"),
])
def test_startup_recovers_only_verified_legacy_bytes_for_other_checkouts(
    client, exercise_material_paths, tmp_path, monkeypatch, altered, first_start, denied_probe,
):
    path, _ = exercise_material_paths
    original = b"Adjunto original"
    metadata = upload(client, path, data=original)
    assert metadata.status_code == 201
    [stored] = list(client.app.state.materials_path.iterdir())

    monkeypatch.delenv("DUOSTUDY_DB_PATH")
    default_database = config.database_path()
    default_database.parent.mkdir(parents=True)
    with client.app.state.engine.connect() as connection:
        driver = connection.connection.driver_connection
        with closing(connect(default_database, autocommit=True)) as target:
            driver.backup(target)
    monkeypatch.delenv("DUOSTUDY_MATERIALS_PATH")
    checkout_a = tmp_path / "grupo1" / "A"
    config_file = checkout_a / "backend/app/db/config.py"
    config_file.parent.mkdir(parents=True)
    config_file.touch()
    (checkout_a / "architecture_and_requirements.md").touch()
    previous = checkout_a / "data" / "materials"
    previous.mkdir(parents=True)
    legacy = previous / stored.name
    legacy_bytes = b"X" * len(original) if altered else original
    legacy.write_bytes(legacy_bytes)

    group_b = "grupo2" if first_start == "B-other-parent" else "grupo1"
    checkout_b = tmp_path / group_b / "B"
    checkout_b.mkdir(parents=True)
    monkeypatch.delenv("DUOSTUDY_LEGACY_MATERIALS_PATH", raising=False)
    if first_start == "B-explicit":
        monkeypatch.setenv("DUOSTUDY_LEGACY_MATERIALS_PATH", str(previous))
    elif first_start == "A":
        monkeypatch.setattr(config, "__file__", str(config_file))
        with TestClient(create_app(), headers=client.headers) as first:
            assert first.get(path + "/archivo").status_code == (409 if altered else 200)

    monkeypatch.setattr(config, "__file__", str(checkout_b / "backend/app/db/config.py"))
    shared = default_database.parent / "materials"
    if denied_probe:
        recovers_despite_failure = denied_probe in ("resolve", "neighbor_is_dir")
        probe_name = "is_dir" if denied_probe == "neighbor_is_dir" else denied_probe
        denied_path = previous if denied_probe == "is_dir" else shared / legacy.name
        if denied_probe == "neighbor_is_dir":
            denied_path = checkout_a.parent / "0-unrelated"
            denied_path.mkdir()
        if denied_probe == "resolve":
            # Cover both an unrelated folder and a checkout with a broken material path.
            unrelated = checkout_a.parent / "0-unrelated/data/materials"
            broken = checkout_a.parent / "1-broken/data/materials"
            for source in (unrelated, broken):
                source.mkdir(parents=True)
            marker = broken.parents[1] / "backend/app/db/config.py"
            marker.parent.mkdir(parents=True)
            marker.touch()
            (broken.parents[1] / "architecture_and_requirements.md").touch()
        original_probe = getattr(Path, probe_name)
        attempted = []

        def probe(candidate, *args, **kwargs):
            if denied_probe == "resolve" and candidate in (unrelated, broken):
                attempted.append(candidate)
                raise RuntimeError("Circularidad simulada en Path.resolve")
            if denied_probe != "resolve" and candidate == denied_path:
                attempted.append(candidate)
                raise PermissionError("Acceso denegado simulado")
            return original_probe(candidate, *args, **kwargs)

        with monkeypatch.context() as fault:
            fault.setattr(Path, probe_name, probe)
            with TestClient(create_app(), headers=client.headers) as degraded:
                assert degraded.get("/asignaturas").status_code == 200
                assert degraded.get(path).json() == metadata.json()
                if recovers_despite_failure:
                    download = degraded.get(path + "/archivo")
                    assert download.status_code == 200
                    assert download.content == original
        if denied_probe == "resolve":
            assert attempted == [broken]
        elif denied_probe == "neighbor_is_dir":
            assert attempted == [denied_path]
        else:
            assert not (shared / legacy.name).exists()
        assert legacy.read_bytes() == original

    with TestClient(create_app(), headers=client.headers) as other_checkout:
        assert other_checkout.get(path).json() == metadata.json()
        download = other_checkout.get(path + "/archivo")
        expected = (409 if first_start == "B-explicit" else 404) if altered else 200
        assert download.status_code == expected
        if not altered:
            assert download.content == original

    monkeypatch.delenv("DUOSTUDY_LEGACY_MATERIALS_PATH", raising=False)
    monkeypatch.setattr(
        config, "__file__", str(tmp_path / "otra-carpeta/C/backend/app/db/config.py"),
    )
    with TestClient(create_app(), headers=client.headers) as restarted:
        download = restarted.get(path + "/archivo")
        assert download.status_code == (404 if altered else 200)
        if not altered:
            assert download.content == original
    assert legacy.read_bytes() == legacy_bytes
    if altered:
        assert not shared.exists()
    else:
        assert list(shared.iterdir()) == [shared / legacy.name]


@pytest.mark.parametrize("error_type", [ValueError, OSError, RuntimeError])
def test_https_launcher_keeps_serving_when_legacy_resolution_fails(
    db_path, tmp_path, monkeypatch, caplog, error_type,
):
    frontend = tmp_path / "sitio-personalizado"
    frontend.mkdir()
    (frontend / "index.html").write_text("<h1>DuoStudy</h1>", encoding="utf-8")

    def fail_resolution(_):
        raise error_type("Fallo sintético de resolución")

    monkeypatch.setattr(main, "legacy_materials_path", fail_resolution)
    with TestClient(create_app(frontend=frontend), base_url="https://127.0.0.1") as https:
        assert https.get("/").status_code == 200
        assert https.get("/api/asignaturas").status_code == 200
        assert https.app.state.legacy_materials_path is None
        assert https.app.state.materials_path is not None
    assert "No se pudo configurar el almacén de materiales anteriores." in caplog.text


@pytest.mark.parametrize("configured_store", ["current", "legacy", "legacy-in-vite"])
def test_https_launcher_rejects_an_attachment_store_under_its_static_root(tmp_path, monkeypatch, configured_store):
    frontend = tmp_path / "sitio-personalizado"
    if configured_store == "legacy-in-vite":
        frontend = tmp_path / "frontend" / "dist"
    frontend.mkdir(parents=True)
    if configured_store == "legacy-in-vite":
        (frontend.parent / "vite.config.ts").touch()
    (frontend / "index.html").write_text("<h1>DuoStudy</h1>", encoding="utf-8")
    store = frontend / "copias"
    store.mkdir()
    local = tmp_path / "local"
    db = local / "DuoStudy" / "duostudy.sqlite3"
    monkeypatch.setenv("LOCALAPPDATA", str(local))
    monkeypatch.delenv("DUOSTUDY_DB_PATH")
    monkeypatch.delenv("DUOSTUDY_MATERIALS_PATH")
    configured = "DUOSTUDY_MATERIALS_PATH" if configured_store == "current" else "DUOSTUDY_LEGACY_MATERIALS_PATH"
    monkeypatch.setenv(configured, str(store))
    upgrade_database(db)
    with pytest.raises(RuntimeError, match="almacén de adjuntos.*raíz publicada"):
        with TestClient(create_app(frontend=frontend), base_url="https://127.0.0.1"):
            pass


@pytest.mark.parametrize("suffix", ["", "-wal", "-shm", "-journal"])
def test_https_launcher_rejects_published_sqlite_files(tmp_path, monkeypatch, suffix):
    frontend = tmp_path / "sitio-personalizado"
    frontend.mkdir()
    db = (tmp_path if suffix else frontend) / "catalogo.sqlite3"
    if suffix:
        sidecar = db.with_name(db.name + suffix)
        published_file = frontend / sidecar.name
        published_file.touch()
        original_resolve = Path.resolve

        def resolve(path, *args, **kwargs):
            # Simulate a sidecar symlink without requiring Windows symlink privileges.
            if path == sidecar:
                return published_file
            return original_resolve(path, *args, **kwargs)

        monkeypatch.setattr(Path, "resolve", resolve)

    upgrade_database(db)

    def unexpected_engine(_):
        pytest.fail("SQLite no debe abrirse antes de validar sus rutas de publicación.")

    monkeypatch.setattr(main, "make_engine", unexpected_engine)
    with pytest.raises(RuntimeError, match="SQLite.*raíz publicada"):
        with TestClient(create_app(db, frontend=frontend), base_url="https://127.0.0.1"):
            pass
