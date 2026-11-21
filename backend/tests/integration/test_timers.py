from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

from alembic import command
from fastapi.testclient import TestClient
import pytest
from sqlalchemy.exc import IntegrityError

from app.db.connection import make_engine
from app.db.migrations import migration_config, upgrade_database
from app.db.models import MAX_SAFE_INTEGER
from app.main import create_app


EMPTY = {"acumulado_ms": 0, "revision": 0}
EXERCISE = {"titulo": "Determinante", "enunciado": "Calcula el determinante."}


@pytest.fixture
def exercise_url(client):
    subject = client.post("/asignaturas", json={"nombre": "Álgebra"})
    assert subject.status_code == 201
    topics = f"/asignaturas/{subject.json()['id']}/temas"
    topic = client.post(topics, json={"nombre": "Matrices"})
    assert topic.status_code == 201
    exercises = f"{topics}/{topic.json()['id']}/ejercicios"
    exercise = client.post(exercises, json=EXERCISE)
    assert exercise.status_code == 201
    return f"{exercises}/{exercise.json()['id']}"


def write(client, url, acumulado_ms, revision):
    return client.put(url, json={"acumulado_ms": acumulado_ms, "revision": revision})


def test_timer_advances_without_touching_the_answer(client, exercise_url):
    timer_url = exercise_url + "/cronometro"
    answer_url = exercise_url + "/respuesta"
    assert client.put(answer_url + "/confirmada", json={"texto": "A", "revision": 0}).status_code == 200
    assert client.put(answer_url + "/borrador", json={"texto": "B", "revision": 1}).status_code == 200
    answer_before = {"borrador": "B", "confirmada": "A", "revision": 2}
    initial = client.get(timer_url)
    assert initial.status_code == 200
    assert initial.headers["cache-control"] == "no-store"
    assert initial.json() == EMPTY
    assert write(client, timer_url, 900, 1).status_code == 409
    assert client.get(timer_url).json() == EMPTY

    first = write(client, timer_url, 2500, 0)
    assert first.status_code == 200
    assert first.json() == {"acumulado_ms": 2500, "revision": 1}
    assert write(client, timer_url, 3000, 0).status_code == 409
    assert write(client, timer_url, 1000, 1).status_code == 409
    assert client.get(timer_url).json() == first.json()
    second = write(client, timer_url, MAX_SAFE_INTEGER, 1)
    assert second.status_code == 200
    assert second.json() == {"acumulado_ms": MAX_SAFE_INTEGER, "revision": 2}
    assert client.get(timer_url).json() == second.json()
    assert client.get(answer_url).json() == answer_before
    assert client.put(answer_url + "/confirmada", json={"texto": "B", "revision": 2}).status_code == 200
    assert client.get(timer_url).json() == second.json()


def test_timer_is_scoped_to_the_exercise_and_its_parents(client, exercise_url):
    collection, exercise_id = exercise_url.rsplit("/", 1)
    other = client.post(collection, json=EXERCISE)
    assert other.status_code == 201
    other_timer = f"{collection}/{other.json()['id']}/cronometro"
    topics = collection.split("/temas/")[0] + "/temas"
    another_topic = client.post(topics, json={"nombre": "Vectores"})
    assert another_topic.status_code == 201
    another_subject = client.post("/asignaturas", json={"nombre": "Física"})
    assert another_subject.status_code == 201
    wrong_timer_paths = (
        f"{topics}/{another_topic.json()['id']}/ejercicios/{exercise_id}/cronometro",
        f"/asignaturas/{another_subject.json()['id']}/temas/{exercise_url.split('/temas/')[1]}/cronometro",
        f"{collection}/999/cronometro",
    )

    timer_url = exercise_url + "/cronometro"
    for path in wrong_timer_paths:
        assert client.get(path).status_code == 404
        assert write(client, path, 1000, 0).status_code == 404
    assert client.get(timer_url).json() == EMPTY
    first = write(client, timer_url, 2000, 0)
    assert first.status_code == 200
    for path in wrong_timer_paths:
        assert write(client, path, 3000, 1).status_code == 404
    assert client.get(timer_url).json() == first.json()
    assert client.get(other_timer).json() == EMPTY
    assert write(client, other_timer, 700, 0).status_code == 200
    assert client.get(timer_url).json() == first.json()


@pytest.mark.parametrize("revision", [0, 1])
def test_timer_rejects_concurrent_writes_at_the_same_revision(client, exercise_url, revision):
    timer_url = exercise_url + "/cronometro"
    if revision:
        assert write(client, timer_url, 1000, 0).status_code == 200
    barrier = Barrier(2, timeout=5)

    def attempt(acumulado_ms):
        barrier.wait()
        return write(client, timer_url, acumulado_ms, revision)

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(attempt, [2000, 3000], timeout=10))

    assert sorted(response.status_code for response in results) == [200, 409]
    winner = next(response.json() for response in results if response.status_code == 200)
    assert winner["revision"] == revision + 1
    assert client.get(timer_url).json() == winner


@pytest.mark.parametrize(("field", "value"), [
    ("acumulado_ms", -1),
    ("acumulado_ms", True),
    ("acumulado_ms", 1.0),
    ("acumulado_ms", "1"),
    ("acumulado_ms", MAX_SAFE_INTEGER + 1),
    ("revision", -1),
    ("revision", False),
    ("revision", MAX_SAFE_INTEGER + 1),
    ("en_marcha", True),
])
def test_invalid_timer_values_leave_the_session_empty(client, exercise_url, field, value):
    timer_url = exercise_url + "/cronometro"
    payload = {"acumulado_ms": 1000, "revision": 0, field: value}
    response = client.put(timer_url, json=payload)
    assert response.status_code == 422
    assert ["body", field] in [error["loc"] for error in response.json()["detail"]]
    assert client.get(timer_url).json() == EMPTY


def test_upgrade_from_m06_preserves_answers_and_adds_optional_sessions(tmp_path):
    path = tmp_path / "m06.sqlite3"
    engine = make_engine(path)
    try:
        with engine.begin() as connection:
            config = migration_config()
            config.attributes["connection"] = connection
            command.upgrade(config, "0004_respuestas")
            connection.exec_driver_sql("INSERT INTO asignaturas VALUES (11, 1, 'Anterior')")
            connection.exec_driver_sql("INSERT INTO temas VALUES (12, 11, 'Anterior')")
            connection.exec_driver_sql("INSERT INTO ejercicios VALUES (13, 12, 'Ejercicio', 'Enunciado')")
            connection.exec_driver_sql("INSERT INTO respuestas_ejercicio VALUES (13, 'B', 'A', 2)")

        upgrade_database(path)
        for values in ((999, 2000, 1), (13, -1, 1), (13, 2000, 0)):
            with pytest.raises(IntegrityError), engine.begin() as connection:
                connection.exec_driver_sql(
                    "INSERT INTO sesiones_ejercicio (ejercicio_id, acumulado_ms, revision) VALUES (?, ?, ?)",
                    values,
                )
        with TestClient(create_app(path)) as client:
            exercise_url = "/asignaturas/11/temas/12/ejercicios/13"
            assert client.get(exercise_url + "/respuesta").json() == {
                "borrador": "B", "confirmada": "A", "revision": 2,
            }
            assert client.get(exercise_url + "/cronometro").json() == EMPTY
        with engine.connect() as connection:
            assert connection.exec_driver_sql("SELECT * FROM sesiones_ejercicio").all() == []
            assert connection.exec_driver_sql("PRAGMA foreign_key_check").all() == []
    finally:
        engine.dispose()
