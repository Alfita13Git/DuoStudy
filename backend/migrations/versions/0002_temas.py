"""M03: temas vinculados a una asignatura existente."""

from alembic import op
import sqlalchemy as sa

revision = "0002_temas"
down_revision = "0001_perfil_asignaturas"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "temas",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("asignatura_id", sa.Integer(), sa.ForeignKey("asignaturas.id"), nullable=False),
        sa.Column("nombre", sa.Text(), nullable=False),
        sa.CheckConstraint("length(trim(nombre)) > 0", name="ck_temas_nombre"),
    )
    op.create_index("ix_temas_asignatura_id", "temas", ["asignatura_id"])


def downgrade() -> None:
    op.drop_index("ix_temas_asignatura_id", table_name="temas")
    op.drop_table("temas")
