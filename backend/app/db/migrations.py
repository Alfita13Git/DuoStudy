from pathlib import Path

from alembic import command
from alembic.config import Config
from alembic.migration import MigrationContext
from alembic.script import ScriptDirectory
from sqlalchemy import Engine, select

from app.db.config import database_path
from app.db.connection import make_engine
from app.db.models import LOCAL_USER_ID, Usuario

BACKEND_DIR = Path(__file__).resolve().parents[2]
MIGRATION_HELP = "Ejecute desde backend: .\\.venv\\Scripts\\python.exe -m app.migrate"


def migration_config() -> Config:
    return Config(str(BACKEND_DIR / "alembic.ini"))


def upgrade_database(path: Path | None = None) -> Path:
    path = database_path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    engine = make_engine(path)
    try:
        with engine.begin() as connection:
            config = migration_config()
            config.attributes["connection"] = connection
            command.upgrade(config, "head")
    finally:
        engine.dispose()
    return path


def verify_database(engine: Engine) -> None:
    expected = set(ScriptDirectory.from_config(migration_config()).get_heads())
    with engine.connect() as connection:
        actual = set(MigrationContext.configure(connection).get_current_heads())
        if actual != expected:
            raise RuntimeError(f"La base no tiene la migración requerida. {MIGRATION_HELP}")
        users = connection.execute(select(Usuario.id)).scalars().all()
        if users != [LOCAL_USER_ID]:
            raise RuntimeError("Base inconsistente: debe existir exactamente el perfil local id=1.")
