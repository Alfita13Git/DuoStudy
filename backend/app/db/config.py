import os
from collections.abc import Iterator
from pathlib import Path


class MaterialsPathInFrontend(ValueError):
    def __init__(self, path: Path):
        super().__init__("La ruta de materiales debe estar fuera del frontend.")
        self.path = path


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


def private_materials_path(path: Path) -> Path:
    if not path.is_absolute():
        raise ValueError("DUOSTUDY_MATERIALS_PATH debe ser una ruta absoluta.")
    frontend = Path(__file__).resolve().parents[3] / "frontend"
    resolved = path.resolve()
    frontend_roots = {frontend}
    for location in (path, resolved):
        for root in (location, *location.parents):
            if root.name.casefold() == "frontend" and (root / "vite.config.ts").is_file():
                frontend_roots.add(root)
    for root in frontend_roots:
        if path.is_relative_to(root) or any(
            resolved.is_relative_to(served.resolve())
            for served in (root, root / "public", root / "dist")
        ):
            raise MaterialsPathInFrontend(resolved)
    return resolved


def materials_path(db_path: Path | None = None) -> Path:
    configured = os.environ.get("DUOSTUDY_MATERIALS_PATH")
    if configured is not None:
        return private_materials_path(Path(configured).expanduser())
    return private_materials_path(database_path(db_path).parent / "materials")


def legacy_materials_path(db_path: Path) -> Path | None:
    local_app_data = os.environ.get("LOCALAPPDATA")
    if "DUOSTUDY_MATERIALS_PATH" in os.environ or not local_app_data:
        return None
    default = Path(local_app_data) / "DuoStudy" / "duostudy.sqlite3"
    if db_path != default.resolve():
        return None
    configured = os.environ.get("DUOSTUDY_LEGACY_MATERIALS_PATH")
    if configured is not None:
        return private_materials_path(Path(configured).expanduser())
    previous = Path(__file__).resolve().parents[3] / "data" / "materials"
    return private_materials_path(previous)


def _local_subdirectories(parent: Path) -> list[Path]:
    directories = []
    try:
        for path in parent.iterdir():
            try:
                if not path.is_symlink() and not path.is_junction() and path.is_dir():
                    directories.append(path)
            except OSError:
                continue
    except OSError:
        pass
    return sorted(directories)


def nearby_legacy_materials_paths(legacy_root: Path | None) -> Iterator[Path]:
    """Check sibling checkouts and checkouts in adjacent parent directories."""
    if legacy_root is None or "DUOSTUDY_LEGACY_MATERIALS_PATH" in os.environ:
        return
    checkout = Path(__file__).resolve().parents[3]
    parent = checkout.parent
    candidates = _local_subdirectories(parent)
    if parent.parent != parent and parent.parent != Path(parent.anchor):
        for adjacent in _local_subdirectories(parent.parent):
            if adjacent != parent:
                candidates.extend(_local_subdirectories(adjacent))
    for candidate in candidates:
        if candidate == checkout:
            continue
        source = candidate / "data" / "materials"
        try:
            if (
                (candidate / "backend/app/db/config.py").is_file()
                and (candidate / "architecture_and_requirements.md").is_file()
                and source.resolve() == source
                and source.is_dir()
            ):
                yield private_materials_path(source)
        except (OSError, RuntimeError, ValueError):
            continue
