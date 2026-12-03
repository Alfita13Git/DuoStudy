from collections.abc import Iterator
from contextlib import ExitStack
from typing import Annotated, Literal
from secrets import compare_digest

from fastapi import APIRouter, Depends, HTTPException, Path, Request, Response, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import AfterValidator, BaseModel, ConfigDict, Field, StringConstraints, field_validator
from sqlalchemy import literal, select, update
from sqlalchemy.dialects.sqlite import insert
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session, load_only

from app.db.models import (
    LOCAL_USER_ID, MAX_SAFE_INTEGER, Asignatura, DominioEvaluado, Ejercicio,
    MaterialEjercicio, ProgresoEjercicio, RespuestaEjercicio, SesionEjercicio, Tema,
)
from app.modules.catalog.materials import (
    STORAGE_ERROR, MaterialCarga, MaterialPublico, download_material, read_material_upload,
    material_key, store_material,
)

router = APIRouter(prefix="/asignaturas", tags=["asignaturas"])
TOPIC_PATH = "/{asignatura_id}/temas/{tema_id}"
EXERCISES_PATH = TOPIC_PATH + "/ejercicios"
EXERCISE_PATH = EXERCISES_PATH + "/{ejercicio_id}"
ANSWER_PATH = EXERCISE_PATH + "/respuesta"
TIMER_PATH = EXERCISE_PATH + "/cronometro"
PROGRESS_PATH = EXERCISE_PATH + "/progreso"
MATERIAL_PATH = EXERCISE_PATH + "/material"
RequiredName = Annotated[str, StringConstraints(strict=True, strip_whitespace=True, min_length=1)]


def require_valid_text(value: str) -> str:
    if "\x00" in value:
        raise ValueError("El texto no puede contener el carácter nulo.")
    try:
        value.encode("utf-8")
    except UnicodeEncodeError as error:
        raise ValueError("El texto debe contener Unicode válido.") from error
    return value


ExerciseText = Annotated[str, StringConstraints(strict=True), AfterValidator(require_valid_text)]


class CrearAsignatura(BaseModel):
    model_config = ConfigDict(extra="forbid")
    nombre: RequiredName

    @field_validator("nombre")
    @classmethod
    def reject_null_character(cls, value: str) -> str:
        if "\x00" in value:
            raise ValueError("El nombre no puede contener el carácter nulo.")
        return value


class AsignaturaPublica(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    nombre: str


class CrearTema(CrearAsignatura):
    pass


class TemaPublico(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    asignatura_id: int
    nombre: str


class CrearEjercicio(BaseModel):
    model_config = ConfigDict(extra="forbid")
    titulo: Annotated[RequiredName, AfterValidator(require_valid_text)]
    enunciado: ExerciseText

    @field_validator("enunciado")
    @classmethod
    def require_statement_text(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("El enunciado debe contener texto.")
        return value


class EjercicioResumen(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    tema_id: int
    titulo: str


class EjercicioPublico(EjercicioResumen):
    enunciado: str


class EscribirRespuesta(BaseModel):
    model_config = ConfigDict(extra="forbid")
    texto: ExerciseText
    revision: Annotated[int, Field(strict=True, ge=0, le=2**63 - 2)]


class EstadoRespuesta(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    borrador: str | None
    confirmada: str | None
    revision: int


NonNegativeSafeInteger = Annotated[int, Field(strict=True, ge=0, le=MAX_SAFE_INTEGER)]


class EstadoCronometro(BaseModel):
    model_config = ConfigDict(extra="forbid", from_attributes=True)
    acumulado_ms: NonNegativeSafeInteger
    revision: NonNegativeSafeInteger


class EscribirAutoevaluacion(BaseModel):
    model_config = ConfigDict(extra="forbid")
    dominio: DominioEvaluado


class EstadoProgreso(BaseModel):
    completado: bool
    dominio: DominioEvaluado | None
    procedencia: Literal["autoevaluacion"] | None


def get_session(request: Request) -> Iterator[Session]:
    with Session(request.app.state.engine) as session:
        yield session


DatabaseSession = Annotated[Session, Depends(get_session)]
CatalogId = Annotated[int, Path(ge=1, le=2**63 - 1)]


@router.post("", response_model=AsignaturaPublica, status_code=status.HTTP_201_CREATED)
def crear_asignatura(body: CrearAsignatura, session: DatabaseSession) -> AsignaturaPublica:
    with session.begin():
        asignatura = Asignatura(usuario_id=LOCAL_USER_ID, nombre=body.nombre)
        session.add(asignatura)
        session.flush()
        response = AsignaturaPublica.model_validate(asignatura)
    # The transaction has committed before the successful response is returned.
    return response


@router.get("", response_model=list[AsignaturaPublica])
def listar_asignaturas(session: DatabaseSession) -> list[Asignatura]:
    return list(
        session.scalars(
            select(Asignatura)
            .where(Asignatura.usuario_id == LOCAL_USER_ID)
            .order_by(Asignatura.id)
        )
    )


def require_subject(session: Session, asignatura_id: int) -> Asignatura:
    subject = session.scalar(
        select(Asignatura).where(
            Asignatura.id == asignatura_id, Asignatura.usuario_id == LOCAL_USER_ID
        )
    )
    if subject is None:
        raise HTTPException(status_code=404, detail="La asignatura no existe.")
    return subject


@router.get("/{asignatura_id}", response_model=AsignaturaPublica)
def consultar_asignatura(asignatura_id: CatalogId, session: DatabaseSession) -> Asignatura:
    return require_subject(session, asignatura_id)


@router.get("/{asignatura_id}/temas", response_model=list[TemaPublico])
def listar_temas(asignatura_id: CatalogId, session: DatabaseSession) -> list[Tema]:
    require_subject(session, asignatura_id)
    return list(session.scalars(
        select(Tema).where(Tema.asignatura_id == asignatura_id).order_by(Tema.id)
    ))


@router.post("/{asignatura_id}/temas", response_model=TemaPublico, status_code=201)
def crear_tema(asignatura_id: CatalogId, body: CrearTema, session: DatabaseSession) -> TemaPublico:
    with session.begin():
        require_subject(session, asignatura_id)
        tema = Tema(asignatura_id=asignatura_id, nombre=body.nombre)
        session.add(tema)
        session.flush()
        response = TemaPublico.model_validate(tema)
    return response


def require_topic(session: Session, asignatura_id: int, tema_id: int) -> Tema:
    require_subject(session, asignatura_id)
    tema = session.scalar(
        select(Tema).where(Tema.id == tema_id, Tema.asignatura_id == asignatura_id)
    )
    if tema is None:
        raise HTTPException(status_code=404, detail="El tema no existe en esta asignatura.")
    return tema


@router.get(TOPIC_PATH, response_model=TemaPublico)
def consultar_tema(asignatura_id: CatalogId, tema_id: CatalogId, session: DatabaseSession) -> Tema:
    return require_topic(session, asignatura_id, tema_id)


@router.get(EXERCISES_PATH, response_model=list[EjercicioResumen])
def listar_ejercicios(
    asignatura_id: CatalogId, tema_id: CatalogId, session: DatabaseSession
) -> list[Ejercicio]:
    require_topic(session, asignatura_id, tema_id)
    return list(session.scalars(
        select(Ejercicio)
        .options(load_only(Ejercicio.id, Ejercicio.tema_id, Ejercicio.titulo))
        .where(Ejercicio.tema_id == tema_id)
        .order_by(Ejercicio.id)
    ))


@router.post(EXERCISES_PATH, response_model=EjercicioPublico, status_code=status.HTTP_201_CREATED)
def crear_ejercicio(
    asignatura_id: CatalogId, tema_id: CatalogId, body: CrearEjercicio, session: DatabaseSession
) -> EjercicioPublico:
    with session.begin():
        require_topic(session, asignatura_id, tema_id)
        ejercicio = Ejercicio(tema_id=tema_id, titulo=body.titulo, enunciado=body.enunciado)
        session.add(ejercicio)
        session.flush()
        response = EjercicioPublico.model_validate(ejercicio)
    return response


def require_exercise(
    session: Session, asignatura_id: int, tema_id: int, ejercicio_id: int
) -> Ejercicio:
    require_topic(session, asignatura_id, tema_id)
    ejercicio = session.scalar(
        select(Ejercicio).where(Ejercicio.id == ejercicio_id, Ejercicio.tema_id == tema_id)
    )
    if ejercicio is None:
        raise HTTPException(status_code=404, detail="El ejercicio no existe en este tema.")
    return ejercicio


@router.get(EXERCISE_PATH, response_model=EjercicioPublico)
def consultar_ejercicio(
    asignatura_id: CatalogId, tema_id: CatalogId, ejercicio_id: CatalogId, session: DatabaseSession
) -> Ejercicio:
    return require_exercise(session, asignatura_id, tema_id, ejercicio_id)


@router.get(ANSWER_PATH, response_model=EstadoRespuesta)
def consultar_respuesta(
    asignatura_id: CatalogId, tema_id: CatalogId, ejercicio_id: CatalogId,
    response: Response, session: DatabaseSession,
) -> EstadoRespuesta:
    require_exercise(session, asignatura_id, tema_id, ejercicio_id)
    response.headers["Cache-Control"] = "no-store"
    respuesta = session.get(RespuestaEjercicio, ejercicio_id)
    if respuesta is None:
        return EstadoRespuesta(borrador=None, confirmada=None, revision=0)
    return EstadoRespuesta.model_validate(respuesta)


def owned_exercise_ids(asignatura_id: int, tema_id: int, ejercicio_id: int):
    return (
        select(Ejercicio.id)
        .join(Tema, Tema.id == Ejercicio.tema_id)
        .join(Asignatura, Asignatura.id == Tema.asignatura_id)
        .where(
            Ejercicio.id == ejercicio_id, Tema.id == tema_id,
            Asignatura.id == asignatura_id, Asignatura.usuario_id == LOCAL_USER_ID,
        )
    )


def material_error(description: str) -> dict:
    return {
        "description": description,
        "content": {"application/json": {"schema": {
            "type": "object", "required": ["detail"], "properties": {"detail": {"type": "string"}},
        }}},
    }


def require_material_session(
    request: Request,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(HTTPBearer(auto_error=False))],
) -> None:
    token = request.app.state.material_session
    authorized = credentials is not None and token is not None and compare_digest(
        credentials.credentials.encode("utf-8"), token.encode("ascii"),
    )
    if not authorized:
        raise HTTPException(
            401, "Abre DuoStudy con una sesión local autorizada para acceder al material.",
            headers={"WWW-Authenticate": "Bearer", "Cache-Control": "no-store"},
        )


@router.get(MATERIAL_PATH, response_model=MaterialPublico | None, dependencies=[Depends(require_material_session)], responses={
    401: material_error("Se requiere una sesión local autorizada"),
    404: material_error("Ejercicio no encontrado"),
    409: material_error("Metadatos de material inválidos"),
})
def consultar_material(
    asignatura_id: CatalogId, tema_id: CatalogId, ejercicio_id: CatalogId,
    response: Response, session: DatabaseSession,
) -> MaterialEjercicio | None:
    require_exercise(session, asignatura_id, tema_id, ejercicio_id)
    response.headers["Cache-Control"] = "no-store"
    material = session.get(MaterialEjercicio, ejercicio_id)
    if material is not None and type(material.bytes) is not int:
        raise HTTPException(409, "El tamaño registrado del archivo no es válido.")
    return material


MATERIAL_VALIDATION_RESPONSE = {
    "description": "Error de validación de la ruta o de la carga",
    "content": {"application/json": {"schema": {
        "type": "object",
        "required": ["detail"],
        "properties": {"detail": {"oneOf": [
            {"type": "string"},
            {"type": "array", "items": {
                "type": "object",
                "required": ["type", "loc", "msg"],
                "properties": {
                    "type": {"type": "string"},
                    "loc": {"type": "array", "items": {"type": ["string", "integer"]}},
                    "msg": {"type": "string"},
                },
            }},
        ]}},
    }}},
}


@router.post(
    MATERIAL_PATH,
    dependencies=[Depends(require_material_session)],
    responses={
        401: material_error("Se requiere una sesión local autorizada"),
        404: material_error("Ejercicio no encontrado"),
        409: material_error("El ejercicio ya tiene un adjunto"),
        413: material_error("Archivo o solicitud demasiado grande"),
        415: material_error("Tipo de contenido no admitido"),
        422: MATERIAL_VALIDATION_RESPONSE,
        500: material_error("Error al guardar el material"),
    },
    status_code=201,
    response_model=MaterialPublico,
    openapi_extra={"requestBody": {
        "required": True, "content": {"application/json": {"schema": MaterialCarga.model_json_schema()}},
    }},
)
def adjuntar_material(
    asignatura_id: CatalogId, tema_id: CatalogId, ejercicio_id: CatalogId,
    request: Request, session: DatabaseSession,
    upload: Annotated[tuple[str, str, bytes], Depends(read_material_upload)],
) -> MaterialPublico:
    name, reference, content = upload
    material = MaterialPublico(nombre=name, referencia=reference, bytes=len(content))
    key = material_key(content)
    eligible = owned_exercise_ids(asignatura_id, tema_id, ejercicio_id)
    statement = (
        insert(MaterialEjercicio)
        .from_select(
            ["ejercicio_id", "clave", "nombre", "referencia", "bytes"],
            eligible.with_only_columns(
                Ejercicio.id, literal(key), literal(name), literal(reference), literal(material.bytes),
            ),
        )
        .on_conflict_do_nothing(index_elements=[MaterialEjercicio.ejercicio_id])
        .returning(MaterialEjercicio.ejercicio_id)
    )

    try:
        with ExitStack() as cleanup:
            # End the read transaction before writing to disk.
            require_exercise(session, asignatura_id, tema_id, ejercicio_id)
            if session.get(MaterialEjercicio, ejercicio_id) is not None:
                raise HTTPException(409, "El ejercicio ya tiene un adjunto.")
            session.rollback()
            root = request.app.state.materials_path
            if root is None:
                raise HTTPException(500, STORAGE_ERROR)
            store_material(root, key, content, cleanup)
            with session.begin():
                if session.scalar(statement) is None:
                    require_exercise(session, asignatura_id, tema_id, ejercicio_id)
                    raise HTTPException(409, "El ejercicio ya tiene un adjunto.")
            cleanup.pop_all()
    except (OSError, SQLAlchemyError) as error:
        raise HTTPException(500, STORAGE_ERROR) from error
    return material


@router.get(
    MATERIAL_PATH + "/archivo",
    response_class=Response,
    dependencies=[Depends(require_material_session)],
    responses={
        200: {"content": {"application/octet-stream": {"schema": {
            "type": "string", "format": "binary",
        }}}},
        401: material_error("Se requiere una sesión local autorizada"),
        404: material_error("Ejercicio, adjunto o copia local no disponible"),
        409: material_error("La copia local no supera la verificación"),
        500: material_error("Error al leer la copia local"),
    },
)
def descargar_material(
    asignatura_id: CatalogId, tema_id: CatalogId, ejercicio_id: CatalogId,
    request: Request, session: DatabaseSession,
) -> Response:
    require_exercise(session, asignatura_id, tema_id, ejercicio_id)
    material = session.get(MaterialEjercicio, ejercicio_id)
    if material is None:
        raise HTTPException(404, "El ejercicio no tiene material adjunto.")
    # Keep the loaded metadata while releasing SQLite before reading the file.
    session.expunge(material)
    session.rollback()
    return download_material(
        request.app.state.materials_path, material, request.app.state.legacy_materials_path,
    )


def escribir_respuesta(
    session: Session, asignatura_id: int, tema_id: int, ejercicio_id: int,
    revision: int, changes: dict[str, str | None],
) -> EstadoRespuesta:
    eligible = owned_exercise_ids(asignatura_id, tema_id, ejercicio_id)
    # The first statement checks ownership and revision inside the write.
    # A preceding read could prevent concurrent SQLite transactions from upgrading.
    if revision == 0:
        statement = (
            insert(RespuestaEjercicio)
            .from_select(
                ["ejercicio_id", "borrador", "confirmada", "revision"],
                eligible.with_only_columns(
                    Ejercicio.id, literal(changes.get("borrador")),
                    literal(changes.get("confirmada")), literal(1),
                ),
            )
            .on_conflict_do_nothing(index_elements=[RespuestaEjercicio.ejercicio_id])
        )
    else:
        statement = (
            update(RespuestaEjercicio)
            .where(
                RespuestaEjercicio.ejercicio_id == ejercicio_id,
                RespuestaEjercicio.revision == revision,
                eligible.exists(),
            )
            .values(**changes, revision=revision + 1)
        )
    with session.begin():
        changed = session.execute(statement.returning(
            RespuestaEjercicio.borrador, RespuestaEjercicio.confirmada, RespuestaEjercicio.revision,
        )).mappings().one_or_none()
        if changed is None:
            require_exercise(session, asignatura_id, tema_id, ejercicio_id)
            raise HTTPException(status_code=409, detail="La respuesta cambió. Consulta el estado más reciente.")
        saved = EstadoRespuesta.model_validate(changed)
    return saved


@router.put(ANSWER_PATH + "/borrador", response_model=EstadoRespuesta)
def guardar_borrador(
    asignatura_id: CatalogId, tema_id: CatalogId, ejercicio_id: CatalogId,
    body: EscribirRespuesta, session: DatabaseSession,
) -> EstadoRespuesta:
    return escribir_respuesta(
        session, asignatura_id, tema_id, ejercicio_id, body.revision, {"borrador": body.texto}
    )


@router.put(ANSWER_PATH + "/confirmada", response_model=EstadoRespuesta)
def confirmar_respuesta(
    asignatura_id: CatalogId, tema_id: CatalogId, ejercicio_id: CatalogId,
    body: EscribirRespuesta, session: DatabaseSession,
) -> EstadoRespuesta:
    return escribir_respuesta(
        session, asignatura_id, tema_id, ejercicio_id, body.revision,
        {"confirmada": body.texto, "borrador": None},
    )


@router.get(TIMER_PATH, response_model=EstadoCronometro)
def consultar_cronometro(
    asignatura_id: CatalogId, tema_id: CatalogId, ejercicio_id: CatalogId,
    response: Response, session: DatabaseSession,
) -> EstadoCronometro:
    require_exercise(session, asignatura_id, tema_id, ejercicio_id)
    response.headers["Cache-Control"] = "no-store"
    timer = session.get(SesionEjercicio, ejercicio_id)
    if timer is None:
        return EstadoCronometro(acumulado_ms=0, revision=0)
    return EstadoCronometro.model_validate(timer)


@router.put(TIMER_PATH, response_model=EstadoCronometro)
def guardar_cronometro(
    asignatura_id: CatalogId, tema_id: CatalogId, ejercicio_id: CatalogId,
    body: EstadoCronometro, session: DatabaseSession,
) -> EstadoCronometro:
    eligible = owned_exercise_ids(asignatura_id, tema_id, ejercicio_id)
    # Check ownership and revision within the first write, as for answers.
    if body.revision == 0:
        statement = (
            insert(SesionEjercicio)
            .from_select(
                ["ejercicio_id", "acumulado_ms", "revision"],
                eligible.with_only_columns(Ejercicio.id, literal(body.acumulado_ms), literal(1)),
            )
            .on_conflict_do_nothing(index_elements=[SesionEjercicio.ejercicio_id])
        )
    else:
        statement = (
            update(SesionEjercicio)
            .where(
                SesionEjercicio.ejercicio_id == ejercicio_id,
                SesionEjercicio.revision == body.revision,
                SesionEjercicio.revision < MAX_SAFE_INTEGER,
                SesionEjercicio.acumulado_ms <= body.acumulado_ms,
                eligible.exists(),
            )
            .values(acumulado_ms=body.acumulado_ms, revision=body.revision + 1)
        )
    with session.begin():
        changed = session.execute(statement.returning(
            SesionEjercicio.acumulado_ms, SesionEjercicio.revision,
        )).mappings().one_or_none()
        if changed is None:
            require_exercise(session, asignatura_id, tema_id, ejercicio_id)
            raise HTTPException(
                status_code=409,
                detail="El cronómetro no admite este cambio. Consulta el estado más reciente.",
            )
        saved = EstadoCronometro.model_validate(changed)
    return saved


def estado_progreso(completado: bool, dominio: DominioEvaluado | None) -> EstadoProgreso:
    return EstadoProgreso(
        completado=completado,
        dominio=dominio,
        procedencia="autoevaluacion" if dominio is not None else None,
    )


@router.get(PROGRESS_PATH, response_model=EstadoProgreso)
def consultar_progreso(
    asignatura_id: CatalogId, tema_id: CatalogId, ejercicio_id: CatalogId,
    response: Response, session: DatabaseSession,
) -> EstadoProgreso:
    require_exercise(session, asignatura_id, tema_id, ejercicio_id)
    response.headers["Cache-Control"] = "no-store"
    progreso = session.get(ProgresoEjercicio, ejercicio_id)
    if progreso is None:
        return estado_progreso(False, None)
    return estado_progreso(progreso.completado, progreso.autoevaluacion)


def escribir_progreso(
    session: Session, asignatura_id: int, tema_id: int, ejercicio_id: int,
    changes: dict[str, bool | DominioEvaluado],
) -> EstadoProgreso:
    eligible = owned_exercise_ids(asignatura_id, tema_id, ejercicio_id)
    statement = (
        insert(ProgresoEjercicio)
        .from_select(
            ["ejercicio_id", "completado", "autoevaluacion"],
            eligible.with_only_columns(
                Ejercicio.id,
                literal(changes.get("completado", False)),
                literal(changes.get("autoevaluacion")),
            ),
        )
        .on_conflict_do_update(index_elements=[ProgresoEjercicio.ejercicio_id], set_=changes)
    )
    with session.begin():
        changed = session.execute(statement.returning(
            ProgresoEjercicio.completado, ProgresoEjercicio.autoevaluacion,
        )).one_or_none()
        if changed is None:
            raise HTTPException(status_code=404, detail="El ejercicio no existe en este tema.")
        saved = estado_progreso(changed.completado, changed.autoevaluacion)
    return saved


async def require_no_body(request: Request) -> None:
    if await request.body():
        raise HTTPException(status_code=422, detail="Esta acción no admite un cuerpo.")


@router.put(
    PROGRESS_PATH + "/completado", response_model=EstadoProgreso,
    dependencies=[Depends(require_no_body)],
)
def completar_ejercicio(
    asignatura_id: CatalogId, tema_id: CatalogId, ejercicio_id: CatalogId, session: DatabaseSession,
) -> EstadoProgreso:
    return escribir_progreso(
        session, asignatura_id, tema_id, ejercicio_id, {"completado": True}
    )


@router.put(PROGRESS_PATH + "/autoevaluacion", response_model=EstadoProgreso)
def guardar_autoevaluacion(
    asignatura_id: CatalogId, tema_id: CatalogId, ejercicio_id: CatalogId,
    body: EscribirAutoevaluacion, session: DatabaseSession,
) -> EstadoProgreso:
    return escribir_progreso(
        session, asignatura_id, tema_id, ejercicio_id, {"autoevaluacion": body.dominio}
    )
