"""M04: ejercicios de texto vinculados a un tema existente."""

from alembic import op
import sqlalchemy as sa

revision = "0003_ejercicios"
down_revision = "0002_temas"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "ejercicios",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("tema_id", sa.Integer(), sa.ForeignKey("temas.id"), nullable=False),
        sa.Column("titulo", sa.Text(), nullable=False),
        sa.Column("enunciado", sa.Text(), nullable=False),
        sa.CheckConstraint("length(trim(titulo)) > 0", name="ck_ejercicios_titulo"),
        sa.CheckConstraint("length(trim(enunciado)) > 0", name="ck_ejercicios_enunciado"),
    )
    op.create_index("ix_ejercicios_tema_id", "ejercicios", ["tema_id"])


def downgrade() -> None:
    op.drop_index("ix_ejercicios_tema_id", table_name="ejercicios")
    op.drop_table("ejercicios")
