import sqlite3

import pytest
from fastapi.testclient import TestClient

from app.main import create_app


def snapshot(path):
    with sqlite3.connect(path) as connection:
        return (
            connection.execute("SELECT * FROM usuarios ORDER BY id").fetchall(),
            connection.execute("SELECT * FROM asignaturas ORDER BY id").fetchall(),
        )


def test_create_and_list_local_subjects(client, db_path):
    empty = client.get("/asignaturas")
    assert empty.status_code == 200
    assert empty.json() == []

    created = client.post("/asignaturas", json={"nombre": " \tÁlgebra  lineal\u2003"})
    assert created.status_code == 201
    assert created.json() == {"id": 1, "nombre": "Álgebra  lineal"}
    second = client.post("/asignaturas", json={"nombre": "Álgebra  lineal"})
    assert second.status_code == 201
    assert second.json() == {"id": 2, "nombre": "Álgebra  lineal"}
    listed = client.get("/asignaturas")
    assert listed.status_code == 200
    assert listed.json() == [created.json(), second.json()]
    assert snapshot(db_path) == (
        [(1, "Perfil local")],
        [(1, 1, "Álgebra  lineal"), (2, 1, "Álgebra  lineal")],
    )


@pytest.mark.parametrize(
    "payload",
    [
        {},
        {"nombre": ""},
        {"nombre": " \t\r\n "},
        {"nombre": "\u2003\u00a0"},
        {"nombre": "\u0000"},
        {"nombre": "Texto\u0000oculto"},
        {"nombre": None},
        {"nombre": 12},
        {"nombre": True},
        {"nombre": []},
        {"nombre": {}},
        {"nombre": "Válida", "usuario_id": 2},
        {"nombre": "Válida", "extra": "no admitido"},
        [],
        "texto",
    ],
)
def test_invalid_input_does_not_write(client, db_path, payload):
    assert client.post("/asignaturas", json={"nombre": "Existente"}).status_code == 201
    before = snapshot(db_path)
    response = client.post("/asignaturas", json=payload)
    assert response.status_code == 422
    assert "detail" in response.json()
    assert snapshot(db_path) == before


@pytest.mark.parametrize("body", [
    b'', b'{"nombre":', b'null',
    b'{"nombre":"\\ud800"}',
    b'{"nombre":NaN}',
    b'{"nombre":"Valida","\\ud800":1}',
])
def test_missing_or_malformed_json_does_not_write(client, db_path, body):
    before = snapshot(db_path)
    response = client.post("/asignaturas", content=body, headers={"Content-Type": "application/json"})
    assert response.status_code == 422
    assert response.json()["detail"]
    assert snapshot(db_path) == before


def test_database_failure_rolls_back_insert_and_next_request_recovers(db_path):
    with sqlite3.connect(db_path) as connection:
        connection.execute(
            "CREATE TRIGGER fallo_simulado AFTER INSERT ON asignaturas "
            "WHEN NEW.nombre = 'Fallo sintético' "
            "BEGIN SELECT RAISE(ABORT, 'fallo de prueba'); END"
        )
    before = snapshot(db_path)
    with TestClient(create_app(db_path), raise_server_exceptions=False) as client:
        assert client.post("/asignaturas", json={"nombre": "Fallo sintético"}).status_code == 500
        assert snapshot(db_path) == before
        response = client.post("/asignaturas", json={"nombre": "Recuperada"})
        assert response.status_code == 201
        assert client.get("/asignaturas").json() == [response.json()]
