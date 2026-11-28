import os
from pathlib import Path


def database_path(override: Path | None = None) -> Path:
    """Resolve a stable path; never silently depend on the working directory."""
    configured = override if override is not None else os.environ.get("DUOSTUDY_DB_PATH")
    if configured is not None:
        if not str(configured).strip():
            raise ValueError("DUOSTUDY_DB_PATH debe ser una ruta absoluta no vacía.")
        path = Path(configured).expanduser()
    else:
        local_app_data = os.environ.get("LOCALAPPDATA")
        if not local_app_data:
            raise ValueError("Defina LOCALAPPDATA o una ruta absoluta en DUOSTUDY_DB_PATH.")
        path = Path(local_app_data) / "DuoStudy" / "duostudy.sqlite3"
    if not path.is_absolute():
        raise ValueError("DUOSTUDY_DB_PATH debe ser una ruta absoluta.")
    return path.resolve()


def materials_path(db_path: Path | None = None) -> Path:
    configured = os.environ.get("DUOSTUDY_MATERIALS_PATH")
    if configured is None:
        resolved = database_path(db_path)
        local_app_data = os.environ.get("LOCALAPPDATA")
        if local_app_data:
            default = Path(local_app_data) / "DuoStudy" / "duostudy.sqlite3"
            if resolved == default.resolve():
                return Path(__file__).resolve().parents[3] / "data" / "materials"
        return resolved.parent / "materials"
    path = Path(configured).expanduser()
    if not path.is_absolute():
        raise ValueError("DUOSTUDY_MATERIALS_PATH debe ser una ruta absoluta.")
    return path.resolve()
