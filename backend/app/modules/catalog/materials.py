import base64
import logging
import os
from contextlib import ExitStack
from pathlib import Path, PureWindowsPath
from typing import BinaryIO
from urllib.parse import quote

from fastapi import HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, ValidationError
from starlette.concurrency import run_in_threadpool

from app.db.models import MAX_MATERIAL_BYTES, MaterialEjercicio

MAX_ENCODED_BYTES = 4 * ((MAX_MATERIAL_BYTES + 2) // 3)
MAX_BODY_BYTES = MAX_ENCODED_BYTES + 64 * 1024  # JSON metadata and framing
TOO_LARGE = "El archivo supera el límite de 10 MiB."
STORAGE_ERROR = "No hemos podido guardar el material. Vuelve a intentarlo."
logger = logging.getLogger(__name__)


class MaterialCarga(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    nombre: str
    referencia: str
    contenido_base64: str


class MaterialPublico(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    nombre: str
    referencia: str
    bytes: int


def decode_material(body: bytearray) -> tuple[str, str, bytes]:
    try:
        upload = MaterialCarga.model_validate_json(body)
    except ValidationError as error:
        raise HTTPException(422, "Indica un archivo y una referencia válidos.") from error

    name = upload.nombre
    if (
        not name.strip() or name in {".", ".."} or name.endswith((".", " "))
        or any(char in '<>:"/\\|?*' or ord(char) < 32 or ord(char) == 127 for char in name)
        or PureWindowsPath(name).is_reserved()
    ):
        raise HTTPException(422, "El nombre del archivo no es válido.")
    reference = upload.referencia.strip()
    if not reference or "\x00" in reference:
        raise HTTPException(422, "La referencia debe contener texto válido.")
    if len(upload.contenido_base64) > MAX_ENCODED_BYTES:
        raise HTTPException(413, TOO_LARGE)
    try:
        content = base64.b64decode(upload.contenido_base64, validate=True)
    except ValueError as error:
        raise HTTPException(422, "El contenido del archivo no es válido.") from error
    if len(content) > MAX_MATERIAL_BYTES:
        raise HTTPException(413, TOO_LARGE)
    if not content:
        raise HTTPException(422, "El archivo está vacío.")
    return name, reference, content


async def read_material_upload(request: Request) -> tuple[str, str, bytes]:
    content_type = request.headers.get("content-type", "").partition(";")[0].strip().lower()
    if content_type != "application/json":
        raise HTTPException(415, "Envía el material como JSON.")
    body = bytearray()
    async for chunk in request.stream():
        if len(body) + len(chunk) > MAX_BODY_BYTES:
            raise HTTPException(413, TOO_LARGE)
        body.extend(chunk)
    return await run_in_threadpool(decode_material, body)


def write_bytes(destination: BinaryIO, content: bytes) -> None:
    destination.write(content)
    destination.flush()
    os.fsync(destination.fileno())


def remove_incomplete_file(path: Path) -> None:
    try:
        path.unlink(missing_ok=True)
    except OSError:
        logger.warning("No se pudo retirar una copia incompleta del material.", exc_info=True)


def store_material(root: Path, key: str, content: bytes, cleanup: ExitStack) -> None:
    root.mkdir(parents=True, exist_ok=True)
    path = root / key
    with path.open("xb") as destination:
        cleanup.callback(remove_incomplete_file, path)
        write_bytes(destination, content)


def download_material(root: Path, material: MaterialEjercicio) -> Response:
    path = root / material.clave
    try:
        if path.is_symlink() or not path.is_file():
            raise FileNotFoundError
        with path.open("rb") as source:
            content = source.read(material.bytes + 1)
    except FileNotFoundError as error:
        raise HTTPException(404, "La copia local del archivo no está disponible.") from error
    except OSError as error:
        raise HTTPException(500, "No hemos podido leer la copia local del archivo.") from error
    if len(content) != material.bytes:
        raise HTTPException(409, "La copia local del archivo está incompleta o cambió de tamaño.")
    return Response(
        content,
        media_type="application/octet-stream",
        headers={
            "Cache-Control": "no-store",
            "Content-Disposition": "attachment; filename*=UTF-8''" + quote(material.nombre, safe=""),
            "X-Content-Type-Options": "nosniff",
        },
    )
