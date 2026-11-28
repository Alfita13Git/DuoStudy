import base64
import logging
import os
from collections.abc import Callable
from hashlib import sha256
from secrets import compare_digest, token_hex
from contextlib import ExitStack, contextmanager
from pathlib import Path, PureWindowsPath
from typing import BinaryIO, Iterator
from urllib.parse import quote

from fastapi import HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, ValidationError
from starlette.concurrency import run_in_threadpool

from app.db.models import MAX_MATERIAL_BYTES, MaterialEjercicio

MAX_ENCODED_BYTES = 4 * ((MAX_MATERIAL_BYTES + 2) // 3)
MAX_BODY_BYTES = MAX_ENCODED_BYTES + 128 * 1024
BODY_TOO_LARGE = "La solicitud del adjunto es demasiado grande. Acorta la referencia e inténtalo de nuevo."
TOO_LARGE = "El archivo supera el límite de 10 MiB."
STORAGE_ERROR = "No hemos podido guardar el material. Vuelve a intentarlo."
logger = logging.getLogger(__name__)
MATERIAL_SESSION_PROOF = b"DuoStudy material session v1"


def windows_session_data(data: bytes, database: Path, *, protect: bool) -> bytes:
    import ctypes
    from ctypes import wintypes

    class Blob(ctypes.Structure):
        _fields_ = [("size", wintypes.DWORD), ("data", ctypes.c_void_p)]

    crypt = ctypes.WinDLL("crypt32", use_last_error=True)
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.LocalFree.argtypes = [ctypes.c_void_p]
    kernel.LocalFree.restype = ctypes.c_void_p
    operation = crypt.CryptProtectData if protect else crypt.CryptUnprotectData
    blob_pointer = ctypes.POINTER(Blob)
    operation.argtypes = [
        blob_pointer, ctypes.c_void_p, blob_pointer, ctypes.c_void_p,
        ctypes.c_void_p, wintypes.DWORD, blob_pointer,
    ]
    operation.restype = wintypes.BOOL
    payload = ctypes.create_string_buffer(data)
    scope = sha256(os.fsencode(os.path.normcase(database))).digest()
    entropy = ctypes.create_string_buffer(scope)
    source = Blob(len(data), ctypes.addressof(payload))
    context = Blob(len(scope), ctypes.addressof(entropy))
    result = Blob()
    # DPAPI uses the current Windows user by default. Never prompt during a request.
    if not operation(ctypes.byref(source), None, ctypes.byref(context), None, None, 1, ctypes.byref(result)):
        raise ctypes.WinError(ctypes.get_last_error())
    try:
        return ctypes.string_at(result.data, result.size)
    finally:
        kernel.LocalFree(result.data)


def interactive_material_session(database: Path) -> tuple[str, Callable[[str], bool] | None]:
    if os.name != "nt":
        return token_hex(32), None

    token = "w1." + windows_session_data(MATERIAL_SESSION_PROOF, database, protect=True).hex()

    def verify(candidate: str) -> bool:
        if not candidate.startswith("w1.") or len(candidate) > 4096:
            return False
        try:
            proof = windows_session_data(bytes.fromhex(candidate[3:]), database, protect=False)
        except (ValueError, OSError):
            return False
        return compare_digest(proof, MATERIAL_SESSION_PROOF)

    return token, verify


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
            raise HTTPException(413, BODY_TOO_LARGE)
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


@contextmanager
def windows_private_handle(path: Path):
    import ctypes
    from ctypes import wintypes

    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    security = ctypes.WinDLL("advapi32", use_last_error=True)
    handle_pointer = ctypes.POINTER(wintypes.HANDLE)
    dword_pointer = ctypes.POINTER(wintypes.DWORD)

    class SecurityAttributes(ctypes.Structure):
        _fields_ = [
            ("length", wintypes.DWORD),
            ("descriptor", wintypes.LPVOID),
            ("inherit_handle", wintypes.BOOL),
        ]

    kernel.GetCurrentProcess.restype = wintypes.HANDLE
    kernel.CloseHandle.argtypes = [wintypes.HANDLE]
    kernel.LocalFree.argtypes = [wintypes.HLOCAL]
    kernel.LocalFree.restype = wintypes.HLOCAL
    security.OpenProcessToken.argtypes = [wintypes.HANDLE, wintypes.DWORD, handle_pointer]
    security.GetTokenInformation.argtypes = [
        wintypes.HANDLE, ctypes.c_int, wintypes.LPVOID, wintypes.DWORD, dword_pointer,
    ]
    security.ConvertSidToStringSidW.argtypes = [
        wintypes.LPVOID, ctypes.POINTER(wintypes.LPWSTR),
    ]
    security.ConvertStringSecurityDescriptorToSecurityDescriptorW.argtypes = [
        wintypes.LPCWSTR, wintypes.DWORD, ctypes.POINTER(wintypes.LPVOID), dword_pointer,
    ]
    kernel.GetVolumeInformationW.argtypes = [
        wintypes.LPCWSTR, wintypes.LPWSTR, wintypes.DWORD, dword_pointer,
        dword_pointer, dword_pointer, wintypes.LPWSTR, wintypes.DWORD,
    ]
    kernel.GetVolumePathNameW.argtypes = [wintypes.LPCWSTR, wintypes.LPWSTR, wintypes.DWORD]
    kernel.CreateFileW.argtypes = [
        wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD,
        ctypes.POINTER(SecurityAttributes), wintypes.DWORD, wintypes.DWORD, wintypes.HANDLE,
    ]
    kernel.CreateFileW.restype = wintypes.HANDLE

    volume = ctypes.create_unicode_buffer(32768)
    flags = wintypes.DWORD()
    if not kernel.GetVolumePathNameW(str(path.parent), volume, len(volume)):
        raise ctypes.WinError(ctypes.get_last_error())
    if not kernel.GetVolumeInformationW(volume.value, None, 0, None, None, ctypes.byref(flags), None, 0):
        raise ctypes.WinError(ctypes.get_last_error())
    if not flags.value & 0x00000008:  # FILE_PERSISTENT_ACLS
        raise OSError("El destino no admite ACL persistentes.")

    with ExitStack() as release:
        token = wintypes.HANDLE()
        if not security.OpenProcessToken(kernel.GetCurrentProcess(), 0x0008, ctypes.byref(token)):
            raise ctypes.WinError(ctypes.get_last_error())
        release.callback(kernel.CloseHandle, token)
        size = wintypes.DWORD()
        security.GetTokenInformation(token, 1, None, 0, ctypes.byref(size))  # TokenUser
        user = ctypes.create_string_buffer(size.value)
        if not security.GetTokenInformation(token, 1, user, size, ctypes.byref(size)):
            raise ctypes.WinError(ctypes.get_last_error())
        user_sid = ctypes.cast(user, ctypes.POINTER(wintypes.LPVOID))[0]
        sid = wintypes.LPWSTR()
        if not security.ConvertSidToStringSidW(user_sid, ctypes.byref(sid)):
            raise ctypes.WinError(ctypes.get_last_error())
        release.callback(kernel.LocalFree, ctypes.cast(sid, wintypes.HLOCAL))
        descriptor = wintypes.LPVOID()
        # Protected DACL with a single explicit grant for the process user.
        sddl = f"O:{sid.value}D:P(A;;FA;;;{sid.value})"
        if not security.ConvertStringSecurityDescriptorToSecurityDescriptorW(
            sddl, 1, ctypes.byref(descriptor), None,
        ):
            raise ctypes.WinError(ctypes.get_last_error())
        release.callback(kernel.LocalFree, descriptor)
        attributes = SecurityAttributes(ctypes.sizeof(SecurityAttributes), descriptor, False)
        # GENERIC_WRITE, exclusive access, CREATE_NEW, FILE_ATTRIBUTE_NORMAL.
        handle = kernel.CreateFileW(str(path), 0x40000000, 0, ctypes.byref(attributes), 1, 0x80, None)
        if handle == wintypes.HANDLE(-1).value:
            raise ctypes.WinError(ctypes.get_last_error())
        yield handle, kernel.CloseHandle


def open_private_copy(path: Path, cleanup: ExitStack) -> BinaryIO:
    if os.name == "nt":
        import msvcrt

        with windows_private_handle(path) as (handle, close_handle):
            cleanup.callback(remove_incomplete_file, path)
            try:
                fd = msvcrt.open_osfhandle(handle, os.O_WRONLY | os.O_BINARY)
            except OSError:
                close_handle(handle)
                raise
    else:
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        cleanup.callback(remove_incomplete_file, path)
        if os.fstat(fd).st_mode & 0o077:
            os.close(fd)
            raise OSError("El destino no restringe el acceso a la copia.")
    return os.fdopen(fd, "wb")


def store_material(root: Path, key: str, content: bytes, cleanup: ExitStack) -> None:
    root.mkdir(parents=True, exist_ok=True)
    path = root / key
    with open_private_copy(path, cleanup) as destination:
        write_bytes(destination, content)


def material_key(content: bytes) -> str:
    # This nibble replaces the UUID version marker (4) used by older copies.
    nonce = token_hex(4)[:7]
    return nonce + material_fingerprint(nonce, content)


def material_fingerprint(nonce: str, content: bytes) -> str:
    digest = sha256(nonce.encode("ascii") + content).hexdigest()[:24]
    return digest[:5] + "8" + digest[5:]


def download_material(root: Path, material: MaterialEjercicio) -> Response:
    if material.clave[12] != "8":
        raise HTTPException(409, "La copia local está pendiente de verificación.")
    if type(material.bytes) is not int or not 1 <= material.bytes <= MAX_MATERIAL_BYTES:
        raise HTTPException(409, "El tamaño registrado del archivo no es válido.")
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
    if not compare_digest(material.clave[7:], material_fingerprint(material.clave[:7], content)):
        raise HTTPException(409, "La copia local del archivo ha cambiado.")
    return Response(
        content,
        media_type="application/octet-stream",
        headers={
            "Cache-Control": "no-store",
            "Cross-Origin-Resource-Policy": "same-origin",
            "Content-Disposition": "attachment; filename*=UTF-8''" + quote(material.nombre, safe=""),
            "X-Content-Type-Options": "nosniff",
        },
    )
