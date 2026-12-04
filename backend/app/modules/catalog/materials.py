import base64
import logging
import os
import re
import stat
from hashlib import sha256
from secrets import compare_digest, token_hex
from contextlib import ExitStack, contextmanager
from pathlib import Path, PureWindowsPath
from tempfile import NamedTemporaryFile
from typing import BinaryIO, Iterator
from urllib.parse import quote

from fastapi import HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, ValidationError
from sqlalchemy import Engine, select
from starlette.concurrency import run_in_threadpool

from app.db.models import MAX_MATERIAL_BYTES, MaterialEjercicio

MAX_ENCODED_BYTES = 4 * ((MAX_MATERIAL_BYTES + 2) // 3)
MAX_BODY_BYTES = MAX_ENCODED_BYTES + 128 * 1024
MAX_ENCODED_FILENAME = 4096
BODY_TOO_LARGE = "La solicitud del adjunto es demasiado grande. Acorta la referencia e inténtalo de nuevo."
TOO_LARGE = "El archivo supera el límite de 10 MiB."
STORAGE_ERROR = "No hemos podido guardar el material. Vuelve a intentarlo."
READ_ERROR = "No hemos podido leer la copia local del archivo."
logger = logging.getLogger(__name__)


def posix_material_session(path: Path) -> str:
    def read_session() -> str:
        fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
        with os.fdopen(fd, "rb") as source:
            info = os.fstat(source.fileno())
            if not stat.S_ISREG(info.st_mode) or info.st_uid != os.geteuid() or info.st_mode & 0o077:
                raise OSError("La credencial de materiales no es privada.")
            secret = source.read(33)
            if len(secret) != 32:
                raise OSError("La credencial de materiales guardada no es válida.")
            return secret.hex()

    try:
        return read_session()
    except FileNotFoundError:
        pass

    # Publish only a complete secret, and let concurrent startups keep the first one.
    with NamedTemporaryFile(dir=path.parent) as pending:
        if os.fstat(pending.fileno()).st_mode & 0o077:
            raise OSError("El destino no restringe el acceso a la credencial.")
        write_bytes(pending, os.urandom(32))
        try:
            os.link(pending.name, path)
        except FileExistsError:
            pass
        return read_session()


@contextmanager
def windows_material_session_lock(scope: str) -> Iterator[None]:
    import ctypes
    from ctypes import wintypes

    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.CreateMutexW.argtypes = [wintypes.LPVOID, wintypes.BOOL, wintypes.LPCWSTR]
    kernel.CreateMutexW.restype = wintypes.HANDLE
    kernel.WaitForSingleObject.argtypes = [wintypes.HANDLE, wintypes.DWORD]
    kernel.WaitForSingleObject.restype = wintypes.DWORD
    kernel.ReleaseMutex.argtypes = [wintypes.HANDLE]
    kernel.CloseHandle.argtypes = [wintypes.HANDLE]

    mutex = kernel.CreateMutexW(None, False, "Local\\DuoStudy-material-session-" + scope)
    if not mutex:
        raise ctypes.WinError(ctypes.get_last_error())
    try:
        result = kernel.WaitForSingleObject(mutex, 5000)
        if result == 0x102:  # WAIT_TIMEOUT
            raise TimeoutError("No se pudo obtener el bloqueo de la sesión de materiales.")
        if result not in (0, 0x80):  # WAIT_OBJECT_0 or WAIT_ABANDONED
            raise ctypes.WinError(ctypes.get_last_error())
        try:
            yield
        finally:
            kernel.ReleaseMutex(mutex)
    finally:
        kernel.CloseHandle(mutex)


def interactive_material_session(scope: str) -> str:
    if os.name != "nt":
        directory = Path.home() / ".duostudy-material-sessions"
        directory.mkdir(mode=0o700, exist_ok=True)
        info = directory.lstat()
        if not stat.S_ISDIR(info.st_mode) or info.st_uid != os.geteuid() or info.st_mode & 0o077:
            raise OSError("El directorio de credenciales de materiales no es privado.")
        return posix_material_session(directory / scope)

    with windows_material_session_lock(scope):
        return windows_material_session(scope)


def windows_material_session(scope: str) -> str:
    import ctypes
    from ctypes import wintypes

    class Credential(ctypes.Structure):
        _fields_ = [
            ("flags", wintypes.DWORD),
            ("type", wintypes.DWORD),
            ("target", wintypes.LPWSTR),
            ("comment", wintypes.LPWSTR),
            ("last_written", wintypes.FILETIME),
            ("blob_size", wintypes.DWORD),
            ("blob", wintypes.LPVOID),
            ("persist", wintypes.DWORD),
            ("attribute_count", wintypes.DWORD),
            ("attributes", wintypes.LPVOID),
            ("alias", wintypes.LPWSTR),
            ("username", wintypes.LPWSTR),
        ]

    credential_pointer = ctypes.POINTER(Credential)
    vault = ctypes.WinDLL("advapi32", use_last_error=True)
    vault.CredReadW.argtypes = [
        wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD, ctypes.POINTER(credential_pointer),
    ]
    vault.CredWriteW.argtypes = [credential_pointer, wintypes.DWORD]
    vault.CredFree.argtypes = [wintypes.LPVOID]
    vault.CredFree.restype = None

    target = "DuoStudy/material-session/" + scope
    generic_credential = 1
    stored = credential_pointer()
    if vault.CredReadW(target, generic_credential, 0, ctypes.byref(stored)):
        try:
            if stored.contents.blob_size != 32:
                raise OSError("La credencial de materiales guardada no es válida.")
            return ctypes.string_at(stored.contents.blob, 32).hex()
        finally:
            vault.CredFree(stored)
    error = ctypes.get_last_error()
    if error != 1168:  # ERROR_NOT_FOUND
        raise ctypes.WinError(error)

    secret = os.urandom(32)
    blob = ctypes.create_string_buffer(secret)
    credential = Credential(
        type=generic_credential, target=target, blob_size=len(secret),
        blob=ctypes.cast(blob, wintypes.LPVOID),
        persist=1,  # CRED_PERSIST_SESSION: survives process restarts until Windows sign-out.
    )
    if not vault.CredWriteW(ctypes.byref(credential), 0):
        raise ctypes.WinError(ctypes.get_last_error())
    return secret.hex()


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
        or len(quote(name, safe="")) > MAX_ENCODED_FILENAME
    ):
        raise HTTPException(422, "El nombre del archivo no es válido.")
    # The form also trims U+FEFF at the edges of the reference.
    reference = upload.referencia.strip()
    if re.fullmatch(r"[\s\ufeff]*", reference) or "\x00" in reference:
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


def read_verified_material(path: Path, key: str, size: int) -> bytes:
    if key[12] != "8":
        raise HTTPException(409, "La copia local está pendiente de verificación.")
    if type(size) is not int or not 1 <= size <= MAX_MATERIAL_BYTES:
        raise HTTPException(409, "El tamaño registrado del archivo no es válido.")
    try:
        if path.is_symlink() or not path.is_file():
            raise FileNotFoundError
        with path.open("rb") as source:
            content = source.read(size + 1)
    except FileNotFoundError as error:
        raise HTTPException(404, "La copia local del archivo no está disponible.") from error
    except OSError as error:
        raise HTTPException(500, READ_ERROR) from error
    if len(content) != size:
        raise HTTPException(409, "La copia local del archivo está incompleta o cambió de tamaño.")
    if not compare_digest(key[7:], material_fingerprint(key[:7], content)):
        raise HTTPException(409, "La copia local del archivo ha cambiado.")
    return content


def recover_legacy_materials(engine: Engine, root: Path, legacy_roots: tuple[Path | None, ...]) -> None:
    sources = []
    for source in legacy_roots:
        if source is None or source == root:
            continue
        try:
            if source.is_dir():
                sources.append(source)
        except OSError:
            logger.warning("No se pudo consultar un directorio de materiales anteriores.", exc_info=True)
    if not sources:
        return
    with engine.connect() as connection:
        records = connection.execute(select(MaterialEjercicio.clave, MaterialEjercicio.bytes)).all()

    for key, size in records:
        destination = root / key
        try:
            if destination.exists() or destination.is_symlink():
                continue
        except OSError:
            logger.warning("No se pudo consultar el destino de un adjunto anterior.", exc_info=True)
            continue
        for source in sources:
            try:
                content = read_verified_material(source / key, key, size)
                break
            except HTTPException as error:
                if error.status_code == 500:
                    logger.warning("No se pudo leer un adjunto anterior para recuperarlo.", exc_info=True)
        else:
            continue
        try:
            with ExitStack() as cleanup:
                temporary_key = ".recovery-" + token_hex(16)
                store_material(root, temporary_key, content, cleanup)
                # Publish the complete private copy without replacing a concurrent recovery.
                temporary = root / temporary_key
                if os.name == "nt":
                    temporary.rename(destination)  # Windows rename fails if the target exists.
                else:
                    os.link(temporary, destination)
        except FileExistsError:
            continue
        except OSError:
            logger.warning("No se pudo recuperar un adjunto en el almacén compartido.", exc_info=True)


def download_material(
    root: Path | None, material: MaterialEjercicio, legacy_root: Path | None = None,
) -> Response:
    if root is None:
        raise HTTPException(500, READ_ERROR)
    path = root / material.clave
    try:
        if legacy_root is not None and not path.exists() and not path.is_symlink():
            path = legacy_root / material.clave
    except OSError as error:
        raise HTTPException(500, READ_ERROR) from error
    content = read_verified_material(path, material.clave, material.bytes)
    encoded_name = quote(material.nombre, safe="")
    disposition = "attachment"
    if len(encoded_name) <= MAX_ENCODED_FILENAME:
        disposition += "; filename*=UTF-8''" + encoded_name
    return Response(
        content,
        media_type="application/octet-stream",
        headers={
            "Cache-Control": "no-store",
            "Cross-Origin-Resource-Policy": "same-origin",
            "Content-Disposition": disposition,
            "X-Content-Type-Options": "nosniff",
        },
    )
