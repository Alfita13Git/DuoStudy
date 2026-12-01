from secrets import token_hex

import pytest
from fastapi.testclient import TestClient

from app.db.migrations import upgrade_database
from app.main import create_app


@pytest.fixture(autouse=True)
def isolated_environment(tmp_path, monkeypatch):
    # Even accidental default-path usage cannot access the user's live data.
    monkeypatch.setenv("DUOSTUDY_MATERIAL_SESSION", token_hex(32))
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path / "local_app_data"))
    monkeypatch.setenv("DUOSTUDY_DB_PATH", str(tmp_path / "datos" / "catalogo.sqlite3"))
    monkeypatch.setenv("DUOSTUDY_MATERIALS_PATH", str(tmp_path / "materiales"))
    monkeypatch.delenv("DUOSTUDY_LEGACY_MATERIALS_PATH", raising=False)


@pytest.fixture
def db_path(tmp_path):
    path = tmp_path / "datos" / "catalogo.sqlite3"
    upgrade_database(path)
    return path


@pytest.fixture
def client(db_path):
    app = create_app(db_path)
    with TestClient(app) as client:
        client.headers["Authorization"] = f"Bearer {app.state.material_session}"
        yield client
