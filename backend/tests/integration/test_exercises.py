import json
import sqlite3

import pytest
from alembic import command
from fastapi.testclient import TestClient
from sqlalchemy.exc import IntegrityError

from app.db.connection import make_engine
from app.db.migrations import migration_config, upgrade_database
from app.main import create_app


EXERCISE = {"titulo": "Determinante", "enunciado": "  Calcula:\r\n\t|a|\n "}


def add_topic(client, subject, name):
    response = client.post(f"/asignaturas/{subject['id']}/temas", json={"nombre": name})
    assert response.status_code == 201
    return response.json()


@pytest.fixture
def subject_and_topic(client):
    response = client.post("/asignaturas", json={"nombre": "Álgebra"})
    assert response.status_code == 201
    subject = response.json()
    return subject, add_topic(client, subject, "Matrices")


def test_exercises_are_listed_by_topic_and_statements_round_trip(client, subject_and_topic):
    subject, topic = subject_and_topic
    other_topic = add_topic(client, subject, "Vectores")
    topic_url = f"/asignaturas/{subject['id']}/temas/{topic['id']}"
    first = topic_url + "/ejercicios"
    second = f"/asignaturas/{subject['id']}/temas/{other_topic['id']}/ejercicios"
    assert client.get(topic_url).json() == topic
    assert client.get(first).json() == client.get(second).json() == []

    text = "\n  <b>Calcula el determinante</b>\r\n\t|π|\n  "
    one = client.post(first, json={"titulo": " \tDeterminante\u2003", "enunciado": text})
    other = client.post(second, json={"titulo": "Vector", "enunciado": "Dibuja un vector."})
    two = client.post(first, json={"titulo": "Traspuesta", "enunciado": "\tObtén Aᵀ."})
    assert one.status_code == other.status_code == two.status_code == 201

    first_exercise = one.json()
    assert first_exercise == {
        "id": first_exercise["id"], "tema_id": topic["id"], "titulo": "Determinante", "enunciado": text,
    }
    assert client.get(f"{first}/{first_exercise['id']}").json() == first_exercise
    assert client.get(first).json() == [
        {"id": first_exercise["id"], "tema_id": topic["id"], "titulo": "Determinante"},
        {"id": two.json()["id"], "tema_id": topic["id"], "titulo": "Traspuesta"},
    ]
    assert client.get(second).json() == [
        {"id": other.json()["id"], "tema_id": other_topic["id"], "titulo": "Vector"},
    ]


def test_missing_and_crossed_ids_return_404_without_writing(client, subject_and_topic):
    subject, topic = subject_and_topic
    other_subject = client.post("/asignaturas", json={"nombre": "Cálculo"}).json()
    other_topic = add_topic(client, subject, "Vectores")
    collection = f"/asignaturas/{subject['id']}/temas/{topic['id']}/ejercicios"
    saved = client.post(collection, json=EXERCISE)
    assert saved.status_code == 201
    exercise_id = saved.json()["id"]

    for topic_url in (
        f"/asignaturas/{other_subject['id']}/temas/{topic['id']}",
        f"/asignaturas/{subject['id']}/temas/999",
        f"/asignaturas/999/temas/{topic['id']}",
    ):
        assert client.get(topic_url).status_code == 404
        assert client.get(f"{topic_url}/ejercicios").status_code == 404
        assert client.get(f"{topic_url}/ejercicios/{exercise_id}").status_code == 404
        assert client.post(f"{topic_url}/ejercicios", json=EXERCISE).status_code == 404

    assert client.get(f"{collection}/999").status_code == 404
    assert client.get(f"{collection}/{2**63 - 1}").status_code == 404
    assert client.get(
        f"/asignaturas/{subject['id']}/temas/{other_topic['id']}/ejercicios/{exercise_id}"
    ).status_code == 404
    assert client.get(collection).json() == [
        {"id": exercise_id, "tema_id": topic["id"], "titulo": EXERCISE["titulo"]},
    ]
    assert client.get(f"/asignaturas/{other_subject['id']}/temas").json() == []


@pytest.mark.parametrize(("subject_id", "topic_id"), [
    (0, 1), (1, -1), (2**63, 1), (1, 2**63),
])
def test_invalid_catalog_parent_id_returns_422(client, subject_id, topic_id):
    topic = f"/asignaturas/{subject_id}/temas/{topic_id}"
    collection = topic + "/ejercicios"
    assert client.get(topic).status_code == 422
    assert client.get(collection).status_code == 422
    assert client.get(f"{collection}/1").status_code == 422
    assert client.post(collection, json=EXERCISE).status_code == 422


@pytest.mark.parametrize("exercise_id", [0, -1, 2**63, "texto"])
def test_invalid_exercise_id_returns_422(client, subject_and_topic, exercise_id):
    subject, topic = subject_and_topic
    collection = f"/asignaturas/{subject['id']}/temas/{topic['id']}/ejercicios"
    response = client.get(f"{collection}/{exercise_id}")
    assert response.status_code == 422
    assert response.json()["detail"][0]["loc"] == ["path", "ejercicio_id"]


@pytest.mark.parametrize(("payload", "field"), [
    ({"enunciado": "Texto"}, "titulo"),
    ({"titulo": "Título"}, "enunciado"),
    ({**EXERCISE, "titulo": "\u2003\n"}, "titulo"),
    ({**EXERCISE, "titulo": "a\x00b"}, "titulo"),
    ({**EXERCISE, "titulo": "\ud800"}, "titulo"),
    ({**EXERCISE, "titulo": 3}, "titulo"),
    ({**EXERCISE, "enunciado": ""}, "enunciado"),
    ({**EXERCISE, "enunciado": "\u2003 \r\n\t\u00a0"}, "enunciado"),
    ({**EXERCISE, "enunciado": "a\x00b"}, "enunciado"),
    ({**EXERCISE, "enunciado": "\ud800"}, "enunciado"),
    ({**EXERCISE, "enunciado": True}, "enunciado"),
    ({**EXERCISE, "enunciado": None}, "enunciado"),
    ({**EXERCISE, "tema_id": 999}, "tema_id"),
])
def test_invalid_body_returns_field_error_without_writing(client, subject_and_topic, payload, field):
    subject, topic = subject_and_topic
    collection = f"/asignaturas/{subject['id']}/temas/{topic['id']}/ejercicios"
    response = client.post(
        collection, content=json.dumps(payload, ensure_ascii=True), headers={"Content-Type": "application/json"}
    )
    assert response.status_code == 422
    assert ["body", field] in [error["loc"] for error in response.json()["detail"]]
    assert client.get(collection).json() == []


def test_create_rolls_back_and_recovers_after_a_sqlite_failure(client, db_path, subject_and_topic):
    subject, topic = subject_and_topic
    collection = f"/asignaturas/{subject['id']}/temas/{topic['id']}/ejercicios"
    with sqlite3.connect(db_path) as connection:
        connection.execute(
            "CREATE TRIGGER fallo_ejercicio AFTER INSERT ON ejercicios "
            "WHEN NEW.titulo = 'Fallo sintético' "
            "BEGIN SELECT RAISE(ABORT, 'fallo de prueba'); END"
        )
    with TestClient(create_app(db_path), raise_server_exceptions=False) as client_accepting_failure:
        failure = client_accepting_failure.post(collection, json={**EXERCISE, "titulo": "Fallo sintético"})
        assert failure.status_code == 500
        assert client_accepting_failure.get(collection).json() == []
        recovered = client_accepting_failure.post(collection, json=EXERCISE)
        assert recovered.status_code == 201
        assert client_accepting_failure.get(f"{collection}/{recovered.json()['id']}").json() == recovered.json()


def test_upgrade_from_m03_preserves_data_and_exercise_constraints(tmp_path):
    path = tmp_path / "m03.sqlite3"
    engine = make_engine(path)
    try:
        with engine.begin() as connection:
            config = migration_config()
            config.attributes["connection"] = connection
            command.upgrade(config, "0002_temas")
            connection.exec_driver_sql("INSERT INTO asignaturas VALUES (11, 1, 'Anterior')")
            connection.exec_driver_sql("INSERT INTO temas VALUES (12, 11, 'Tema anterior')")

        upgrade_database(path)
        with engine.connect() as connection:
            assert connection.exec_driver_sql("SELECT * FROM usuarios").all() == [(1, "Perfil local")]
            assert connection.exec_driver_sql("SELECT * FROM asignaturas").all() == [(11, 1, "Anterior")]
            assert connection.exec_driver_sql("SELECT * FROM temas").all() == [(12, 11, "Tema anterior")]
            assert connection.exec_driver_sql("SELECT * FROM ejercicios").all() == []

        for values in ((999, "Huérfano", "Texto"), (12, "   ", "Texto"), (12, "Título", "  "),
                       (12, None, "Texto"), (12, "Título", None)):
            with pytest.raises(IntegrityError), engine.begin() as connection:
                connection.exec_driver_sql(
                    "INSERT INTO ejercicios (tema_id, titulo, enunciado) VALUES (?, ?, ?)", values
                )

        with TestClient(create_app(path)) as client:
            assert client.get("/asignaturas/11/temas/12").json() == {
                "id": 12, "asignatura_id": 11, "nombre": "Tema anterior",
            }
            assert client.post("/asignaturas/11/temas/12/ejercicios", json=EXERCISE).status_code == 201
        with engine.connect() as connection:
            assert connection.exec_driver_sql("PRAGMA foreign_key_check").all() == []
    finally:
        engine.dispose()
