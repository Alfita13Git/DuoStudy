from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

import pytest
from alembic import command
from fastapi.testclient import TestClient
from sqlalchemy.exc import IntegrityError

from app.db.connection import make_engine
from app.db.migrations import migration_config, upgrade_database
from app.main import create_app


EMPTY = {"completado": False, "dominio": None, "procedencia": None}
COMPLETE = {**EMPTY, "completado": True}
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


def test_completing_without_an_answer_or_rating_is_idempotent(client, exercise_url):
    progress = f"{exercise_url}/progreso"
    unanswered = {"confirmada": None, "borrador": None, "revision": 0}
    assert client.get(progress).json() == EMPTY
    assert client.get(f"{exercise_url}/respuesta").json() == unanswered
    for _ in range(2):
        completed = client.put(f"{progress}/completado")
        assert completed.status_code == 200
        assert completed.json() == COMPLETE
    assert client.get(progress).json() == COMPLETE
    assert client.get(f"{exercise_url}/respuesta").json() == unanswered
    assert client.get(f"{exercise_url}/cronometro").json() == {"acumulado_ms": 0, "revision": 0}

    rating = client.put(f"{progress}/autoevaluacion", json={"dominio": "aun_no_lo_domino"})
    assert rating.status_code == 200
    assert rating.json() == {
        "completado": True, "dominio": "aun_no_lo_domino", "procedencia": "autoevaluacion",
    }


def test_rating_then_completing_preserves_rating_answer_draft_and_time(client, exercise_url):
    progress = f"{exercise_url}/progreso"
    answers = f"{exercise_url}/respuesta"
    timer = f"{exercise_url}/cronometro"
    assert client.put(f"{answers}/confirmada", json={"texto": "A", "revision": 0}).status_code == 200
    draft = client.put(f"{answers}/borrador", json={"texto": "B", "revision": 1})
    elapsed = client.put(timer, json={"acumulado_ms": 3456, "revision": 0})
    assert draft.status_code == elapsed.status_code == 200

    rating = client.put(f"{progress}/autoevaluacion", json={"dominio": "lo_domino"})
    assert rating.status_code == 200
    assert rating.json() == {
        "completado": False, "dominio": "lo_domino", "procedencia": "autoevaluacion",
    }
    assert client.get(answers).json() == draft.json()
    assert client.get(timer).json() == elapsed.json()

    completed = client.put(f"{progress}/completado")
    assert completed.status_code == 200
    assert completed.json() == {**rating.json(), "completado": True}
    assert client.get(progress).json() == completed.json()
    assert client.get(answers).json() == draft.json()
    assert client.get(timer).json() == elapsed.json()


def test_progress_is_scoped_to_the_exercise_and_its_parents(client, exercise_url):
    collection, exercise_id = exercise_url.rsplit("/", 1)
    other_exercise = client.post(collection, json=EXERCISE)
    assert other_exercise.status_code == 201
    other_progress = f"{collection}/{other_exercise.json()['id']}/progreso"
    topics = collection.split("/temas/")[0] + "/temas"
    other_topic = client.post(topics, json={"nombre": "Vectores"})
    other_subject = client.post("/asignaturas", json={"nombre": "Física"})
    assert other_topic.status_code == other_subject.status_code == 201
    wrong_paths = (
        f"{topics}/{other_topic.json()['id']}/ejercicios/{exercise_id}/progreso",
        f"/asignaturas/{other_subject.json()['id']}/temas/{exercise_url.split('/temas/')[1]}/progreso",
        f"{collection}/999/progreso",
    )
    progress = f"{exercise_url}/progreso"
    assert client.put(f"{progress}/completado").status_code == 200
    for path in wrong_paths:
        assert client.get(path).status_code == 404
        assert client.put(f"{path}/completado").status_code == 404
        assert client.put(f"{path}/autoevaluacion", json={"dominio": "lo_domino"}).status_code == 404
    assert client.get(progress).json() == COMPLETE
    assert client.get(other_progress).json() == EMPTY


@pytest.mark.parametrize(
    "payload",
    [None, {}, {"dominio": None}, {"dominio": 1}, {"dominio": "Sin valorar"},
     {"dominio": "lo_domino", "procedencia": "externa"}],
)
def test_invalid_rating_does_not_mutate_progress(client, exercise_url, payload):
    progress = f"{exercise_url}/progreso"
    response = client.put(f"{progress}/autoevaluacion", json=payload)
    assert response.status_code == 422
    assert client.get(progress).json() == EMPTY


def test_completion_rejects_request_body(client, exercise_url):
    progress = f"{exercise_url}/progreso"
    response = client.put(f"{progress}/completado", json={"dominio": "lo_domino"})
    assert response.status_code == 422
    assert client.get(progress).json() == EMPTY


@pytest.mark.parametrize("existing", [False, True])
def test_concurrent_completion_and_rating_preserve_both_fields(client, exercise_url, existing):
    progress = f"{exercise_url}/progreso"
    if existing:
        response = client.put(f"{progress}/autoevaluacion", json={"dominio": "aun_no_lo_domino"})
        assert response.status_code == 200
    barrier = Barrier(2, timeout=5)

    def complete():
        barrier.wait()
        return client.put(f"{progress}/completado")

    def rate():
        barrier.wait()
        return client.put(f"{progress}/autoevaluacion", json={"dominio": "lo_domino"})

    with ThreadPoolExecutor(max_workers=2) as pool:
        completion = pool.submit(complete)
        rating = pool.submit(rate)
        assert completion.result(timeout=10).status_code == 200
        assert rating.result(timeout=10).status_code == 200

    assert client.get(progress).json() == {
        "completado": True, "dominio": "lo_domino", "procedencia": "autoevaluacion",
    }


def test_upgrade_from_m07_preserves_answers_and_time(tmp_path):
    path = tmp_path / "m07.sqlite3"
    engine = make_engine(path)
    try:
        with engine.begin() as connection:
            config = migration_config()
            config.attributes["connection"] = connection
            command.upgrade(config, "0005_sesiones_ejercicio")
            connection.exec_driver_sql("INSERT INTO asignaturas VALUES (11, 1, 'Anterior')")
            connection.exec_driver_sql("INSERT INTO temas VALUES (12, 11, 'Anterior')")
            connection.exec_driver_sql("INSERT INTO ejercicios VALUES (13, 12, 'Ejercicio', 'Enunciado')")
            connection.exec_driver_sql("INSERT INTO respuestas_ejercicio VALUES (13, 'B', 'A', 2)")
            connection.exec_driver_sql("INSERT INTO sesiones_ejercicio VALUES (13, 3500, 3)")

        upgrade_database(path)
        for values in ((999, 1, None), (13, 2, None), (13, 0, "externa")):
            with pytest.raises(IntegrityError), engine.begin() as connection:
                connection.exec_driver_sql(
                    "INSERT INTO progreso_ejercicio (ejercicio_id, completado, autoevaluacion) "
                    "VALUES (?, ?, ?)",
                    values,
                )
        with TestClient(create_app(path)) as client:
            exercise_url = "/asignaturas/11/temas/12/ejercicios/13"
            assert client.get(f"{exercise_url}/progreso").json() == EMPTY
            assert client.get(f"{exercise_url}/respuesta").json() == {
                "borrador": "B", "confirmada": "A", "revision": 2,
            }
            assert client.get(f"{exercise_url}/cronometro").json() == {
                "acumulado_ms": 3500, "revision": 3,
            }
        with engine.connect() as connection:
            assert connection.exec_driver_sql("SELECT * FROM progreso_ejercicio").all() == []
            assert connection.exec_driver_sql("PRAGMA foreign_key_check").all() == []
    finally:
        engine.dispose()
