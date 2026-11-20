from collections.abc import Iterator
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path, Request, status
from pydantic import BaseModel, ConfigDict, StringConstraints, field_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import LOCAL_USER_ID, Asignatura, Tema

router = APIRouter(prefix="/asignaturas", tags=["asignaturas"])


class CrearAsignatura(BaseModel):
    model_config = ConfigDict(extra="forbid")
    nombre: Annotated[str, StringConstraints(strict=True, strip_whitespace=True, min_length=1)]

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


def get_session(request: Request) -> Iterator[Session]:
    with Session(request.app.state.engine) as session:
        yield session


DatabaseSession = Annotated[Session, Depends(get_session)]
SubjectId = Annotated[int, Path(ge=1, le=2**63 - 1)]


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
def consultar_asignatura(asignatura_id: SubjectId, session: DatabaseSession) -> Asignatura:
    return require_subject(session, asignatura_id)


@router.get("/{asignatura_id}/temas", response_model=list[TemaPublico])
def listar_temas(asignatura_id: SubjectId, session: DatabaseSession) -> list[Tema]:
    require_subject(session, asignatura_id)
    return list(session.scalars(
        select(Tema).where(Tema.asignatura_id == asignatura_id).order_by(Tema.id)
    ))


@router.post("/{asignatura_id}/temas", response_model=TemaPublico, status_code=201)
def crear_tema(asignatura_id: SubjectId, body: CrearTema, session: DatabaseSession) -> TemaPublico:
    with session.begin():
        require_subject(session, asignatura_id)
        tema = Tema(asignatura_id=asignatura_id, nombre=body.nombre)
        session.add(tema)
        session.flush()
        response = TemaPublico.model_validate(tema)
    return response
