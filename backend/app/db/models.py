from sqlalchemy import CheckConstraint, ForeignKey, Integer, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

LOCAL_USER_ID = 1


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
