import sqlite3

import pytest
from alembic import command
from fastapi.testclient import TestClient
from sqlalchemy import inspect
from sqlalchemy.exc import IntegrityError

from app.db.config import database_path
from app.db.connection import make_engine
from app.db.migrations import migration_config, upgrade_database
from app.main import create_app


def test_empty_migration_and_repeated_upgrade_preserve_data(tmp_path):
    path = tmp_path / "base vacía" / "catálogo.sqlite3"
    assert not path.exists()
    assert upgrade_database(path) == path
    engine = make_engine(path)
    try:
        assert set(inspect(engine).get_table_names()) == {"usuarios", "asignaturas", "alembic_version"}
        with engine.begin() as connection:
            assert connection.exec_driver_sql("SELECT id, nombre FROM usuarios").all() == [(1, "Perfil local")]
            assert connection.exec_driver_sql("SELECT version_num FROM alembic_version").scalar_one() == "0001_perfil_asignaturas"
            connection.exec_driver_sql("INSERT INTO asignaturas (usuario_id, nombre) VALUES (1, 'Persistente')")
        upgrade_database(path)
        with engine.connect() as connection:
            assert connection.exec_driver_sql("SELECT id, usuario_id, nombre FROM asignaturas").all() == [(1, 1, "Persistente")]
            assert connection.exec_driver_sql("SELECT count(*) FROM usuarios").scalar_one() == 1
            # Check ORM metadata against the migration, not create_all().
            config = migration_config()
            config.attributes["connection"] = connection
            command.check(config)
    finally:
        engine.dispose()


def test_constraints_and_foreign_keys_on_each_connection(db_path):
    engine = make_engine(db_path)
    try:
        for _ in range(2):
            with engine.connect() as connection:
                assert connection.exec_driver_sql("PRAGMA foreign_keys").scalar_one() == 1
            for sql in [
                "INSERT INTO usuarios (id, nombre) VALUES (2, 'Otro')",
                "INSERT INTO usuarios (id, nombre) VALUES (1, 'Duplicado')",
                "INSERT INTO asignaturas (usuario_id, nombre) VALUES (2, 'Huérfana')",
                "INSERT INTO asignaturas (usuario_id, nombre) VALUES (1, '   ')",
                "INSERT INTO asignaturas (usuario_id, nombre) VALUES (1, NULL)",
            ]:
                with pytest.raises(IntegrityError), engine.begin() as connection:
                    connection.exec_driver_sql(sql)
            # A fresh physical connection must retain FK enforcement.
            engine.dispose()
        with engine.connect() as connection:
            assert connection.exec_driver_sql("SELECT count(*) FROM usuarios").scalar_one() == 1
            assert connection.exec_driver_sql("SELECT count(*) FROM asignaturas").scalar_one() == 0
            assert connection.exec_driver_sql("PRAGMA integrity_check").scalar_one() == "ok"
            assert connection.exec_driver_sql("PRAGMA foreign_key_check").all() == []
    finally:
        engine.dispose()


def test_startup_does_not_create_unmigrated_database(tmp_path):
    path = tmp_path / "no_crear" / "base.sqlite3"
    with pytest.raises(RuntimeError, match="app.migrate"), TestClient(create_app(path)):
        pass
    assert not path.parent.exists()
    empty = tmp_path / "sin_migrar.sqlite3"
    empty.touch()
    with pytest.raises(RuntimeError, match="app.migrate"), TestClient(create_app(empty)):
        pass
    with sqlite3.connect(empty) as connection:
        assert connection.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall() == []


def test_startup_rejects_missing_profile(db_path):
    with sqlite3.connect(db_path) as connection:
        connection.execute("DELETE FROM usuarios")
    with pytest.raises(RuntimeError, match="perfil local"), TestClient(create_app(db_path)):
        pass


def test_path_is_explicit_and_stable(tmp_path, monkeypatch):
    monkeypatch.delenv("DUOSTUDY_DB_PATH")
    expected = tmp_path / "local_app_data" / "DuoStudy" / "duostudy.sqlite3"
    assert database_path() == expected
    monkeypatch.chdir(tmp_path)
    assert database_path() == expected
    for value in ["", "   ", "relative.sqlite3"]:
        monkeypatch.setenv("DUOSTUDY_DB_PATH", value)
        with pytest.raises(ValueError, match="ruta absoluta"):
            database_path()
