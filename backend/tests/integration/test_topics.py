import sqlite3

import pytest
from alembic import command
from fastapi.testclient import TestClient
from sqlalchemy.exc import IntegrityError

from app.db.connection import make_engine
from app.db.migrations import migration_config, upgrade_database
from app.main import create_app


def snapshot(path):
    with sqlite3.connect(path) as connection:
        return tuple(connection.execute(f"SELECT * FROM {table} ORDER BY id").fetchall()
                     for table in ("usuarios", "asignaturas", "temas"))


def test_topics_are_scoped_to_subject_and_names_are_normalized(client):
    first = client.post("/asignaturas", json={"nombre": "Álgebra"}).json()
    second = client.post("/asignaturas", json={"nombre": "Historia"}).json()
    assert client.get(f"/asignaturas/{first['id']}").json() == first
    assert client.get(f"/asignaturas/{second['id']}/temas").json() == []
    one = client.post(f"/asignaturas/{first['id']}/temas", json={"nombre": " \tMatrices\u2003"})
    two = client.post(f"/asignaturas/{second['id']}/temas", json={"nombre": "Matrices"})
    duplicate = client.post(f"/asignaturas/{first['id']}/temas", json={"nombre": "Matrices"})
    assert one.status_code == two.status_code == duplicate.status_code == 201
    assert one.json() == {"id": 1, "asignatura_id": first["id"], "nombre": "Matrices"}
    assert two.json()["asignatura_id"] == second["id"]
    assert client.get(f"/asignaturas/{first['id']}/temas").json() == [one.json(), duplicate.json()]
    assert client.get(f"/asignaturas/{second['id']}/temas").json() == [two.json()]


@pytest.mark.parametrize("payload", [
    {}, {"nombre": " \t\n"}, {"nombre": "\u2003\u00a0"},
    {"nombre": "texto\0oculto"}, {"nombre": None}, {"nombre": 7},
    {"nombre": True}, {"nombre": "Válido", "asignatura_id": 2},
])
def test_invalid_topic_does_not_write_any_table(client, db_path, payload):
    subject = client.post("/asignaturas", json={"nombre": "Álgebra"}).json()
    url = f"/asignaturas/{subject['id']}/temas"
    assert client.post(url, json={"nombre": "Existente"}).status_code == 201
    before = snapshot(db_path)
    response = client.post(url, json=payload)
    assert response.status_code == 422
    assert response.json()["detail"]
    assert snapshot(db_path) == before


def test_missing_subject_returns_404_without_creating_subject_or_topic(client, db_path):
    before = snapshot(db_path)
    for url in ("/asignaturas/999", "/asignaturas/999/temas"):
        assert client.get(url).status_code == 404
    assert client.post("/asignaturas/999/temas", json={"nombre": "No crear"}).status_code == 404
    assert snapshot(db_path) == before


@pytest.mark.parametrize("subject_id", [0, -1, 2**63])
def test_out_of_range_subject_id_returns_422_without_writes(client, db_path, subject_id):
    before = snapshot(db_path)
    assert client.get(f"/asignaturas/{subject_id}").status_code == 422
    assert client.get(f"/asignaturas/{subject_id}/temas").status_code == 422
    assert client.post(f"/asignaturas/{subject_id}/temas", json={"nombre": "No crear"}).status_code == 422
    assert snapshot(db_path) == before


def test_topic_failure_rolls_back_and_next_request_recovers(client, db_path):
    subject = client.post("/asignaturas", json={"nombre": "Álgebra"}).json()
    url = f"/asignaturas/{subject['id']}/temas"
    with sqlite3.connect(db_path) as connection:
        connection.execute(
            "CREATE TRIGGER fallo_tema AFTER INSERT ON temas "
            "WHEN NEW.nombre = 'Fallo sintético' "
            "BEGIN SELECT RAISE(ABORT, 'fallo de prueba'); END"
        )
    before = snapshot(db_path)
    with TestClient(create_app(db_path), raise_server_exceptions=False) as isolated_client:
        assert isolated_client.post(url, json={"nombre": "Fallo sintético"}).status_code == 500
        assert snapshot(db_path) == before
        recovered = isolated_client.post(url, json={"nombre": "Recuperado"})
        assert recovered.status_code == 201
        assert isolated_client.get(url).json() == [recovered.json()]


def test_upgrade_from_m01_preserves_subjects_and_topic_constraints(tmp_path):
    path = tmp_path / "m01.sqlite3"
    engine = make_engine(path)
    try:
        with engine.begin() as connection:
            config = migration_config()
            config.attributes["connection"] = connection
            command.upgrade(config, "0001_perfil_asignaturas")
            connection.exec_driver_sql("INSERT INTO asignaturas VALUES (1, 1, 'Anterior')")
        upgrade_database(path)
        with engine.connect() as connection:
            assert connection.exec_driver_sql("SELECT * FROM usuarios").all() == [(1, "Perfil local")]
            assert connection.exec_driver_sql("SELECT * FROM asignaturas").all() == [(1, 1, "Anterior")]
            assert connection.exec_driver_sql("SELECT * FROM temas").all() == []
        for sql in (
            "INSERT INTO temas (asignatura_id, nombre) VALUES (999, 'Huérfano')",
            "INSERT INTO temas (asignatura_id, nombre) VALUES (1, '   ')",
            "INSERT INTO temas (asignatura_id, nombre) VALUES (1, NULL)",
        ):
            with pytest.raises(IntegrityError), engine.begin() as connection:
                connection.exec_driver_sql(sql)
        with engine.connect() as connection:
            config = migration_config()
            config.attributes["connection"] = connection
            command.check(config)
            assert connection.exec_driver_sql("PRAGMA foreign_key_check").all() == []
    finally:
        engine.dispose()
