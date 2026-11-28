from base64 import b64encode
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from urllib.parse import quote

import pytest
from sqlalchemy import event
from sqlalchemy.exc import OperationalError

from app.db.config import materials_path
from app.db.models import MAX_MATERIAL_BYTES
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
    assert client.get(path).json() is None
    assert not materials_path().exists()


def test_exact_limit_and_second_upload_preserve_original(client, exercise_material_paths):
    path, _ = exercise_material_paths
    original = b"X" * MAX_MATERIAL_BYTES
    assert upload(client, path, data=original + b"Y").status_code == 413
    assert client.get(path).json() is None
    assert not materials_path().exists()
    saved = upload(client, path, data=original)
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
