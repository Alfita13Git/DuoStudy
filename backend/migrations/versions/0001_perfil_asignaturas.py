"""M01: un perfil local y su catálogo de asignaturas."""

from alembic import op
import sqlalchemy as sa

revision = "0001_perfil_asignaturas"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    usuarios = op.create_table(
        "usuarios",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=False),
        sa.Column("nombre", sa.Text(), nullable=False),
        sa.CheckConstraint("id = 1", name="ck_usuarios_perfil_unico"),
    )
    op.bulk_insert(usuarios, [{"id": 1, "nombre": "Perfil local"}])
    op.create_table(
        "asignaturas",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("usuario_id", sa.Integer(), sa.ForeignKey("usuarios.id"), nullable=False),
        sa.Column("nombre", sa.Text(), nullable=False),
        sa.CheckConstraint("length(trim(nombre)) > 0", name="ck_asignaturas_nombre"),
    )


def downgrade() -> None:
    op.drop_table("asignaturas")
    op.drop_table("usuarios")
