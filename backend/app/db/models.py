from typing import Literal

from sqlalchemy import Boolean, CheckConstraint, ForeignKey, Integer, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

LOCAL_USER_ID = 1
MAX_SAFE_INTEGER = 2**53 - 1
MAX_MATERIAL_BYTES = 10 * 1024 * 1024
DominioEvaluado = Literal["lo_domino", "aun_no_lo_domino"]


class Base(DeclarativeBase):
    pass


class Usuario(Base):
    __tablename__ = "usuarios"
    __table_args__ = (CheckConstraint("id = 1", name="ck_usuarios_perfil_unico"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=False)
    nombre: Mapped[str] = mapped_column(Text, nullable=False)


class Asignatura(Base):
    __tablename__ = "asignaturas"
    __table_args__ = (
        CheckConstraint("length(trim(nombre)) > 0", name="ck_asignaturas_nombre"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    usuario_id: Mapped[int] = mapped_column(ForeignKey("usuarios.id"), nullable=False)
    nombre: Mapped[str] = mapped_column(Text, nullable=False)


class Tema(Base):
    __tablename__ = "temas"
    __table_args__ = (
        CheckConstraint("length(trim(nombre)) > 0", name="ck_temas_nombre"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    asignatura_id: Mapped[int] = mapped_column(
        ForeignKey("asignaturas.id"), nullable=False, index=True
    )
    nombre: Mapped[str] = mapped_column(Text, nullable=False)


class Ejercicio(Base):
    __tablename__ = "ejercicios"
    __table_args__ = (
        CheckConstraint("length(trim(titulo)) > 0", name="ck_ejercicios_titulo"),
        CheckConstraint("length(trim(enunciado)) > 0", name="ck_ejercicios_enunciado"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    tema_id: Mapped[int] = mapped_column(ForeignKey("temas.id"), nullable=False, index=True)
    titulo: Mapped[str] = mapped_column(Text, nullable=False)
    enunciado: Mapped[str] = mapped_column(Text, nullable=False)


class RespuestaEjercicio(Base):
    __tablename__ = "respuestas_ejercicio"
    __table_args__ = (
        CheckConstraint("revision > 0", name="ck_respuestas_ejercicio_revision"),
    )

    ejercicio_id: Mapped[int] = mapped_column(
        ForeignKey("ejercicios.id"), primary_key=True, autoincrement=False
    )
    borrador: Mapped[str | None] = mapped_column(Text)
    confirmada: Mapped[str | None] = mapped_column(Text)
    revision: Mapped[int] = mapped_column(Integer, nullable=False)


class SesionEjercicio(Base):
    __tablename__ = "sesiones_ejercicio"
    __table_args__ = (
        CheckConstraint(
            f"acumulado_ms BETWEEN 0 AND {MAX_SAFE_INTEGER}",
            name="ck_sesiones_ejercicio_acumulado",
        ),
        CheckConstraint(
            f"revision BETWEEN 1 AND {MAX_SAFE_INTEGER}",
            name="ck_sesiones_ejercicio_revision",
        ),
    )

    ejercicio_id: Mapped[int] = mapped_column(
        ForeignKey("ejercicios.id"), primary_key=True, autoincrement=False
    )
    acumulado_ms: Mapped[int] = mapped_column(Integer, nullable=False)
    revision: Mapped[int] = mapped_column(Integer, nullable=False)


class ProgresoEjercicio(Base):
    __tablename__ = "progreso_ejercicio"
    __table_args__ = (
        CheckConstraint("completado IN (0, 1)", name="ck_progreso_ejercicio_completado"),
        CheckConstraint(
            "autoevaluacion IN ('lo_domino', 'aun_no_lo_domino')",
            name="ck_progreso_ejercicio_autoevaluacion",
        ),
    )

    ejercicio_id: Mapped[int] = mapped_column(
        ForeignKey("ejercicios.id"), primary_key=True, autoincrement=False
    )
    completado: Mapped[bool] = mapped_column(Boolean, nullable=False)
    autoevaluacion: Mapped[DominioEvaluado | None] = mapped_column(Text)


class MaterialEjercicio(Base):
    __tablename__ = "material_ejercicio"
    __table_args__ = (
        CheckConstraint(
            "length(clave) = 32 AND clave NOT GLOB '*[^0-9a-f]*'",
            name="ck_material_ejercicio_clave",
        ),
        CheckConstraint("length(trim(nombre)) > 0", name="ck_material_ejercicio_nombre"),
        CheckConstraint("length(trim(referencia)) > 0", name="ck_material_ejercicio_referencia"),
        CheckConstraint(
            f"typeof(bytes) = 'integer' AND bytes BETWEEN 1 AND {MAX_MATERIAL_BYTES}", name="ck_material_ejercicio_bytes"
        ),
    )

    ejercicio_id: Mapped[int] = mapped_column(
        ForeignKey("ejercicios.id"), primary_key=True, autoincrement=False
    )
    clave: Mapped[str] = mapped_column(Text, nullable=False, unique=True)
    nombre: Mapped[str] = mapped_column(Text, nullable=False)
    referencia: Mapped[str] = mapped_column(Text, nullable=False)
    bytes: Mapped[int] = mapped_column(Integer, nullable=False)
