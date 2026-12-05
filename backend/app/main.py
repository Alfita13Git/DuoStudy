from contextlib import asynccontextmanager
from hashlib import sha256
from logging import getLogger
from os import environ
from pathlib import Path
import re
import sys

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy.exc import DBAPIError

from app.db.config import (
    MaterialsPathInFrontend,
    database_path,
    legacy_materials_path,
    materials_path,
    nearby_legacy_materials_paths,
)
from app.db.connection import make_engine
from app.db.migrations import MIGRATION_HELP, verify_database
from app.modules.catalog.api import router
from app.modules.catalog.materials import interactive_material_session, recover_legacy_materials

logger = getLogger(__name__)


async def validation_error_handler(_request: Request, error: RequestValidationError) -> JSONResponse:
    def safe_text(value: str) -> str:
        return value.encode("utf-8", errors="backslashreplace").decode("utf-8")

    # Invalid input may itself be impossible to serialize (NaN or lone surrogates).
    # Report the location and reason without echoing raw input or validator context.
    detail = [
        {
            "type": safe_text(item["type"]),
            "loc": [safe_text(part) if isinstance(part, str) else part for part in item["loc"]],
            "msg": safe_text(item["msg"]),
        }
        for item in error.errors()
    ]
    return JSONResponse(status_code=422, content={"detail": detail})


def create_app(db_path: Path | None = None, *, frontend: Path | None = None) -> FastAPI:
    if frontend is not None:
        frontend = frontend.resolve()

    def reject_published_storage(storage: Path) -> None:
        if frontend is not None and (
            storage.is_relative_to(frontend) or frontend.is_relative_to(storage)
        ):
            raise RuntimeError("El almacén de adjuntos debe quedar fuera de la raíz publicada.")

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        path = database_path(db_path)
        if frontend is not None:
            sqlite_files = (path, *(path.with_name(path.name + suffix) for suffix in ("-wal", "-shm", "-journal")))
            if any(file.resolve().is_relative_to(frontend) for file in sqlite_files):
                raise RuntimeError("La base SQLite y sus archivos auxiliares deben quedar fuera de la raíz publicada.")
        if not path.is_file():
            raise RuntimeError(f"No existe la base de datos. {MIGRATION_HELP}")
        engine = make_engine(path)
        try:
            verify_database(engine)
            app.state.engine = engine
            app.state.materials_path = None
            app.state.legacy_materials_path = None
            try:
                app.state.materials_path = materials_path(path)
            except (ValueError, OSError, RuntimeError):
                if frontend is not None:
                    raise
                logger.warning("No se pudo configurar el almacén de materiales.", exc_info=True)
            if app.state.materials_path is not None:
                try:
                    app.state.legacy_materials_path = legacy_materials_path(path)
                except (ValueError, OSError, RuntimeError) as error:
                    if isinstance(error, MaterialsPathInFrontend):
                        reject_published_storage(error.path)
                    logger.warning("No se pudo configurar el almacén de materiales anteriores.", exc_info=True)
                legacy = app.state.legacy_materials_path
                sources = (legacy, *nearby_legacy_materials_paths(legacy))
                for storage in (app.state.materials_path, *sources):
                    if storage is not None:
                        reject_published_storage(storage)
                try:
                    recover_legacy_materials(
                        engine, app.state.materials_path, sources,
                    )
                except DBAPIError:
                    logger.warning("No se pudo recuperar el inventario de materiales anteriores.", exc_info=True)
            token = environ.get("DUOSTUDY_MATERIAL_SESSION", "")
            if not token and frontend is not None and db_path is None and sys.stdout.isatty():
                scope = sha256(str(path).encode("utf-8")).hexdigest()
                try:
                    token = interactive_material_session(scope)
                except OSError:
                    print("No se pudo obtener la sesión privada de materiales.", flush=True)
                if token:
                    print(
                        "Añade este fragmento a la URL de tu instancia de DuoStudy: "
                        f"#material-session={token}",
                        flush=True,
                    )
            app.state.material_session = token if re.fullmatch(r"[a-f0-9]{64}", token) else None
            yield
        finally:
            engine.dispose()

    application = FastAPI(title="DuoStudy — Catálogo académico", version="0.9.0", lifespan=lifespan)
    application.add_exception_handler(RequestValidationError, validation_error_handler)
    if frontend is None:
        application.include_router(router)
    else:
        application.include_router(router, prefix="/api")
        application.mount("/", StaticFiles(directory=frontend, html=True))
    return application


app = create_app()
