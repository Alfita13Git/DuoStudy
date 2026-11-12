from alembic import context

from app.db.config import database_path
from app.db.connection import database_url, make_engine
from app.db.models import Base

config = context.config


def run_migrations(connection):
    context.configure(
        connection=connection,
        target_metadata=Base.metadata,
        transactional_ddl=True,
    )
    with context.begin_transaction():
        context.run_migrations()


if context.is_offline_mode():
    context.configure(
        url=database_url(database_path()),
        target_metadata=Base.metadata,
        literal_binds=True,
        transactional_ddl=True,
    )
    with context.begin_transaction():
        context.run_migrations()
else:
    connection = config.attributes.get("connection")
    if connection is not None:
        run_migrations(connection)
    else:
        path = database_path()
        path.parent.mkdir(parents=True, exist_ok=True)
        engine = make_engine(path)
        try:
            with engine.begin() as connection:
                run_migrations(connection)
        finally:
            engine.dispose()
