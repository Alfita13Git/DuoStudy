from collections.abc import Iterator
from typing import Annotated

from fastapi import APIRouter, Depends, Request, status
from pydantic import BaseModel, ConfigDict, StringConstraints, field_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import LOCAL_USER_ID, Asignatura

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


def get_session(request: Request) -> Iterator[Session]:
    with Session(request.app.state.engine) as session:
        yield session


DatabaseSession = Annotated[Session, Depends(get_session)]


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
