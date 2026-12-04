import sqlite3
from pathlib import Path

import pytest
from alembic import command
from fastapi.testclient import TestClient
from sqlalchemy import inspect
from sqlalchemy.exc import IntegrityError

from app.db import config
from app.db.config import database_path, materials_path
from app.db.connection import make_engine
from app.db.migrations import migration_config, upgrade_database
from app.main import create_app


@pytest.mark.parametrize("from_m08", [False, True])
def test_migration_and_repeated_upgrade_preserve_data(tmp_path, from_m08):
    path = tmp_path / "base vacía" / "catálogo.sqlite3"
    assert not path.exists()
    if from_m08:
        path.parent.mkdir()
    else:
        assert upgrade_database(path) == path
    engine = make_engine(path)
    try:
        with engine.begin() as connection:
            if from_m08:
                config = migration_config()
                config.attributes["connection"] = connection
                command.upgrade(config, "0006_progreso_ejercicio")
                assert "material_ejercicio" not in inspect(connection).get_table_names()
            assert connection.exec_driver_sql("PRAGMA foreign_keys").scalar_one() == 1
            assert connection.exec_driver_sql("SELECT id, nombre FROM usuarios").all() == [(1, "Perfil local")]
            connection.exec_driver_sql("INSERT INTO asignaturas (usuario_id, nombre) VALUES (1, 'Persistente')")
            connection.exec_driver_sql("INSERT INTO temas (asignatura_id, nombre) VALUES (1, 'Tema')")
            connection.exec_driver_sql(
                "INSERT INTO ejercicios (tema_id, titulo, enunciado) VALUES (1, 'Ejercicio', 'Enunciado')"
            )
            connection.exec_driver_sql(
                "INSERT INTO respuestas_ejercicio (ejercicio_id, borrador, confirmada, revision) "
                "VALUES (1, 'B', 'A', 2)"
            )
            connection.exec_driver_sql(
                "INSERT INTO sesiones_ejercicio (ejercicio_id, acumulado_ms, revision) "
                "VALUES (1, 2500, 1)"
            )
            connection.exec_driver_sql(
                "INSERT INTO progreso_ejercicio (ejercicio_id, completado, autoevaluacion) "
                "VALUES (1, 1, 'lo_domino')"
            )
        upgrade_database(path)
        with engine.connect() as connection:
            assert set(inspect(connection).get_table_names()) == {
                "usuarios", "asignaturas", "temas", "ejercicios", "respuestas_ejercicio",
                "sesiones_ejercicio", "progreso_ejercicio", "material_ejercicio", "alembic_version",
            }
            assert connection.exec_driver_sql(
                "SELECT version_num FROM alembic_version"
            ).scalar_one() == "0008_material_bytes_integer"
            assert connection.exec_driver_sql("SELECT * FROM material_ejercicio").all() == []
            with pytest.raises(IntegrityError, match="ck_material_ejercicio_bytes"):
                connection.exec_driver_sql(
                    "INSERT INTO material_ejercicio (ejercicio_id, clave, nombre, referencia, bytes) "
                    "VALUES (1, '0123456789abcdef0123456789abcdef', 'Archivo', 'Referencia', 1.5)"
                )
            assert connection.exec_driver_sql("PRAGMA foreign_key_check").all() == []
            assert connection.exec_driver_sql("SELECT id, usuario_id, nombre FROM asignaturas").all() == [(1, 1, "Persistente")]
            assert connection.exec_driver_sql("SELECT count(*) FROM usuarios").scalar_one() == 1
            assert connection.exec_driver_sql("SELECT id, tema_id, titulo, enunciado FROM ejercicios").all() == [
                (1, 1, "Ejercicio", "Enunciado"),
            ]
            assert connection.exec_driver_sql(
                "SELECT ejercicio_id, borrador, confirmada, revision FROM respuestas_ejercicio"
            ).all() == [(1, "B", "A", 2)]
            assert connection.exec_driver_sql(
                "SELECT ejercicio_id, acumulado_ms, revision FROM sesiones_ejercicio"
            ).all() == [(1, 2500, 1)]
            assert connection.exec_driver_sql(
                "SELECT ejercicio_id, completado, autoevaluacion FROM progreso_ejercicio"
            ).all() == [(1, 1, "lo_domino")]
            # Check ORM metadata against the migration, not create_all().
            config = migration_config()
            config.attributes["connection"] = connection
            command.check(config)
    finally:
        engine.dispose()



def test_upgrading_m09_legacy_preserves_material_and_checks_new_sizes(tmp_path):
    path = tmp_path / "legacy.sqlite3"
    engine = make_engine(path)
    try:
        with engine.begin() as connection:
            config = migration_config()
            config.attributes["connection"] = connection
            command.upgrade(config, "0007_material_ejercicio")
            connection.exec_driver_sql("INSERT INTO asignaturas (usuario_id, nombre) VALUES (1, 'Álgebra')")
            connection.exec_driver_sql("INSERT INTO temas (asignatura_id, nombre) VALUES (1, 'Matrices')")
            connection.exec_driver_sql(
                "INSERT INTO ejercicios (tema_id, titulo, enunciado) VALUES (1, 'Uno', 'A'), (1, 'Dos', 'B')"
            )
            values = "INSERT INTO material_ejercicio (ejercicio_id, clave, nombre, referencia, bytes) VALUES (?, ?, ?, ?, ?)"
            connection.exec_driver_sql(values, (1, "0" * 32, "existente", "referencia", 1.5))

        upgrade_database(path)
        with engine.begin() as connection:
            assert connection.exec_driver_sql(
                "SELECT nombre, referencia, bytes FROM material_ejercicio WHERE ejercicio_id = 1"
            ).one() == ("existente", "referencia", 1.5)
            with pytest.raises(IntegrityError, match="ck_material_ejercicio_bytes"):
                connection.exec_driver_sql(values, (2, "1" * 32, "nuevo", "referencia", 1.5))
            connection.exec_driver_sql(values, (2, "1" * 32, "nuevo", "referencia", 4))
            with pytest.raises(IntegrityError, match="ck_material_ejercicio_bytes"):
                connection.exec_driver_sql("UPDATE material_ejercicio SET bytes=2.5 WHERE ejercicio_id=2")
            assert connection.exec_driver_sql("SELECT bytes FROM material_ejercicio WHERE ejercicio_id=2").scalar_one() == 4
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
                "INSERT INTO material_ejercicio (ejercicio_id, clave, nombre, referencia, bytes) "
                "VALUES (9, '0123456789abcdef0123456789abcdef', 'Archivo', 'Referencia', 1)",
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


def test_materials_path_is_private_absolute_and_stable(tmp_path, monkeypatch):
    assert materials_path() == tmp_path / "materiales"
    monkeypatch.delenv("DUOSTUDY_MATERIALS_PATH")
    monkeypatch.delenv("DUOSTUDY_DB_PATH")
    default_database = database_path()
    expected = default_database.parent / "materials"
    for checkout in ("copia-a", "copia-b"):
        root = tmp_path / checkout
        monkeypatch.setattr(config, "__file__", str(root / "backend/app/db/config.py"))
        assert materials_path() == expected
        assert config.legacy_materials_path(default_database) == root / "data/materials"
    monkeypatch.setenv("DUOSTUDY_DB_PATH", str(default_database))
    assert materials_path() == materials_path(default_database) == expected
    monkeypatch.chdir(tmp_path)
    assert materials_path() == expected
    for value in ["", "   ", "relative"]:
        monkeypatch.setenv("DUOSTUDY_MATERIALS_PATH", value)
        with pytest.raises(ValueError, match="ruta absoluta"):
            materials_path()


def test_materials_path_accepts_private_storage_under_frontend_named_ancestor(
    tmp_path, monkeypatch,
):
    checkout = tmp_path / "proyectos" / "DuoStudy"
    monkeypatch.setattr(config, "__file__", str(checkout / "backend/app/db/config.py"))
    private = tmp_path / "datos" / "frontend" / "duostudy-privado" / "materiales"
    monkeypatch.setenv("DUOSTUDY_MATERIALS_PATH", str(private))
    assert materials_path() == private.resolve()


@pytest.mark.parametrize("relative", [
    "frontend", "frontend/public/privado", "frontend/dist/materials",
    "otra-copia/frontend/public/materiales", "otra-copia/frontend/dist/materiales",
])
def test_materials_path_rejects_frontend_storage(tmp_path, monkeypatch, relative):
    monkeypatch.setattr(config, "__file__", str(tmp_path / "backend/app/db/config.py"))
    other_frontend = tmp_path / "otra-copia" / "frontend"
    other_frontend.mkdir(parents=True)
    (other_frontend / "vite.config.ts").touch()
    monkeypatch.setenv("DUOSTUDY_MATERIALS_PATH", str(tmp_path / relative))
    with pytest.raises(ValueError, match="fuera del frontend"):
        materials_path()


def test_legacy_source_override_is_absolute_private_and_only_for_default_storage(
    tmp_path, monkeypatch,
):
    monkeypatch.delenv("DUOSTUDY_DB_PATH")
    monkeypatch.delenv("DUOSTUDY_MATERIALS_PATH")
    monkeypatch.setattr(config, "__file__", str(tmp_path / "B/backend/app/db/config.py"))
    default_database = database_path()
    previous = tmp_path / "A/data/materials"
    monkeypatch.setenv("DUOSTUDY_LEGACY_MATERIALS_PATH", str(previous))
    assert config.legacy_materials_path(default_database) == previous
    assert config.legacy_materials_path(tmp_path / "isolated.sqlite3") is None

    for source in ("relative", str(tmp_path / "B/frontend/public/materials")):
        monkeypatch.setenv("DUOSTUDY_LEGACY_MATERIALS_PATH", source)
        with pytest.raises(ValueError):
            config.legacy_materials_path(default_database)

    monkeypatch.setenv("DUOSTUDY_MATERIALS_PATH", str(tmp_path / "explicit"))
    assert config.legacy_materials_path(default_database) is None
