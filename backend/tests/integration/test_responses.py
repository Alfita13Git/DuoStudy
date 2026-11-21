from concurrent.futures import ThreadPoolExecutor
import json
from threading import Barrier

from alembic import command
from fastapi.testclient import TestClient
import pytest
from sqlalchemy.exc import IntegrityError

from app.db.connection import make_engine
from app.db.migrations import migration_config, upgrade_database
from app.main import create_app


EMPTY = {"borrador": None, "confirmada": None, "revision": 0}
EXERCISE = {"titulo": "Determinante", "enunciado": "Calcula el determinante."}


@pytest.fixture
def exercise_collection(client):
    subject = client.post("/asignaturas", json={"nombre": "Álgebra"})
    assert subject.status_code == 201
    topics = f"/asignaturas/{subject.json()['id']}/temas"
    topic = client.post(topics, json={"nombre": "Matrices"})
    assert topic.status_code == 201
    return f"{topics}/{topic.json()['id']}/ejercicios"


def add_exercise(client, collection):
    exercise = client.post(collection, json=EXERCISE)
    assert exercise.status_code == 201
    return f"{collection}/{exercise.json()['id']}"


@pytest.fixture
def answer_url(client, exercise_collection):
    return add_exercise(client, exercise_collection) + "/respuesta"


def write(client, url, kind, text, revision):
    return client.put(f"{url}/{kind}", json={"texto": text, "revision": revision})


def test_draft_and_confirmed_answer_are_independent(client, answer_url):
    initial = client.get(answer_url)
    assert initial.status_code == 200
    assert initial.headers["cache-control"] == "no-store"
    assert initial.json() == EMPTY
    first = "  Respuesta A\r\n"
    second = "\n\tRespuesta B: π = π\n  "

    a = write(client, answer_url, "confirmada", first, 0)
    assert a.status_code == 200
    assert a.json() == {"borrador": None, "confirmada": first, "revision": 1}
    b = write(client, answer_url, "borrador", second, 1)
    assert b.status_code == 200
    assert b.json() == {"borrador": second, "confirmada": first, "revision": 2}
    assert client.get(answer_url).json() == b.json()

    confirmed = write(client, answer_url, "confirmada", second, 2)
    assert confirmed.status_code == 200
    assert confirmed.json() == {"borrador": None, "confirmada": second, "revision": 3}
    assert client.get(answer_url).json() == confirmed.json()

    # Clearing the editor is an edit in its own right, distinct from no draft.
    cleared = write(client, answer_url, "borrador", "", 3)
    assert cleared.status_code == 200
    assert cleared.json() == {"borrador": "", "confirmada": second, "revision": 4}
    empty_confirmed = write(client, answer_url, "confirmada", "", 4)
    assert empty_confirmed.status_code == 200
    assert empty_confirmed.json() == {"borrador": None, "confirmada": "", "revision": 5}


def test_responses_are_isolated_and_mismatched_paths_cannot_write(
    client, answer_url, exercise_collection
):
    other_exercise = add_exercise(client, exercise_collection)
    topics = exercise_collection.split("/temas/")[0] + "/temas"
    other_topic = client.post(topics, json={"nombre": "Vectores"})
    assert other_topic.status_code == 201
    exercise_id = answer_url.split("/")[-2]
    wrong_topic = f"{topics}/{other_topic.json()['id']}/ejercicios/{exercise_id}/respuesta"
    other_subject = client.post("/asignaturas", json={"nombre": "Física"})
    assert other_subject.status_code == 201
    wrong_subject = f"/asignaturas/{other_subject.json()['id']}/temas/{answer_url.split('/temas/')[1]}"
    unknown_exercise = f"{exercise_collection}/999/respuesta"

    for missing_url in (wrong_topic, wrong_subject, unknown_exercise):
        assert client.get(missing_url).status_code == 404
        assert write(client, missing_url, "borrador", "No se incorpora", 0).status_code == 404

    valid = write(client, answer_url, "borrador", "Solo aquí", 0)
    assert valid.status_code == 200
    assert client.get(other_exercise + "/respuesta").json() == EMPTY
    for missing_url in (wrong_topic, wrong_subject, unknown_exercise):
        assert write(client, missing_url, "confirmada", "No se incorpora", 1).status_code == 404
    assert client.get(answer_url).json() == valid.json()


def test_stale_confirmation_and_autosave_leave_newer_state_intact(client, answer_url):
    assert write(client, answer_url, "confirmada", "Estado ausente", 1).status_code == 409
    assert client.get(answer_url).json() == EMPTY
    draft = write(client, answer_url, "borrador", "Nuevo", 0)
    assert draft.status_code == 200
    assert write(client, answer_url, "confirmada", "Obsoleto", 0).status_code == 409
    assert client.get(answer_url).json() == draft.json()

    confirmed = write(client, answer_url, "confirmada", "Nuevo", 1)
    assert confirmed.status_code == 200
    assert write(client, answer_url, "borrador", "Retrasado", 1).status_code == 409
    assert client.get(answer_url).json() == confirmed.json()


@pytest.mark.parametrize("revision", [0, 1])
def test_concurrent_writers_using_the_same_revision_cannot_both_succeed(
    client, answer_url, revision
):
    if revision:
        assert write(client, answer_url, "confirmada", "Inicial", 0).status_code == 200
    barrier = Barrier(2, timeout=5)

    def attempt(kind, answer):
        barrier.wait()
        return write(client, answer_url, kind, answer, revision)

    with ThreadPoolExecutor(max_workers=2) as pool:
        autosave = pool.submit(attempt, "borrador", "Borrador")
        confirmation = pool.submit(attempt, "confirmada", "Confirmada")
        results = [autosave.result(timeout=10), confirmation.result(timeout=10)]

    assert sorted(response.status_code for response in results) == [200, 409]
    winner = next(response.json() for response in results if response.status_code == 200)
    assert winner["revision"] == revision + 1
    assert client.get(answer_url).json() == winner


@pytest.mark.parametrize(("payload", "field"), [
    ({"revision": 0}, "texto"),
    ({"texto": "T"}, "revision"),
    ({"texto": True, "revision": 0}, "texto"),
    ({"texto": None, "revision": 0}, "texto"),
    ({"texto": "\x00", "revision": 0}, "texto"),
    ({"texto": "\ud800", "revision": 0}, "texto"),
    ({"texto": "T", "revision": True}, "revision"),
    ({"texto": "T", "revision": "0"}, "revision"),
    ({"texto": "T", "revision": -1}, "revision"),
    ({"texto": "T", "revision": 2**63 - 1}, "revision"),
    ({"texto": "T", "revision": 0, "confirmada": "Otro"}, "confirmada"),
])
def test_invalid_response_body_leaves_both_versions_unset(client, answer_url, payload, field):
    response = client.put(
        answer_url + "/borrador", content=json.dumps(payload, ensure_ascii=True),
        headers={"Content-Type": "application/json"},
    )
    assert response.status_code == 422
    assert ["body", field] in [error["loc"] for error in response.json()["detail"]]
    assert client.get(answer_url).json() == EMPTY


def test_upgrade_from_m04_preserves_existing_exercises(tmp_path):
    path = tmp_path / "m04.sqlite3"
    engine = make_engine(path)
    try:
        with engine.begin() as connection:
            config = migration_config()
            config.attributes["connection"] = connection
            command.upgrade(config, "0003_ejercicios")
            connection.exec_driver_sql("INSERT INTO asignaturas VALUES (11, 1, 'Anterior')")
            connection.exec_driver_sql("INSERT INTO temas VALUES (12, 11, 'Anterior')")
            connection.exec_driver_sql("INSERT INTO ejercicios VALUES (13, 12, 'Ejercicio', 'Enunciado')")

        upgrade_database(path)
        with engine.connect() as connection:
            assert connection.exec_driver_sql("SELECT * FROM ejercicios").all() == [
                (13, 12, "Ejercicio", "Enunciado"),
            ]
            assert connection.exec_driver_sql("SELECT * FROM respuestas_ejercicio").all() == []
        for values in ((999, "Huérfana", None, 1), (13, "Inválida", None, 0)):
            with pytest.raises(IntegrityError), engine.begin() as connection:
                connection.exec_driver_sql(
                    "INSERT INTO respuestas_ejercicio (ejercicio_id, borrador, confirmada, revision) "
                    "VALUES (?, ?, ?, ?)",
                    values,
                )
        with TestClient(create_app(path)) as client:
            url = "/asignaturas/11/temas/12/ejercicios/13/respuesta"
            assert client.get(url).json() == EMPTY
            written = write(client, url, "borrador", "Nuevo", 0)
            assert written.status_code == 200
            assert written.json() == {"borrador": "Nuevo", "confirmada": None, "revision": 1}
        with engine.connect() as connection:
            assert connection.exec_driver_sql("PRAGMA foreign_key_check").all() == []
    finally:
        engine.dispose()
