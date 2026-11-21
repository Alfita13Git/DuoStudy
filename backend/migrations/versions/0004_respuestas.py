"""M06: borrador recuperable y respuesta confirmada por ejercicio."""

from alembic import op
import sqlalchemy as sa

revision = "0004_respuestas"
down_revision = "0003_ejercicios"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "respuestas_ejercicio",
        sa.Column(
            "ejercicio_id", sa.Integer(), sa.ForeignKey("ejercicios.id"),
            primary_key=True, autoincrement=False,
        ),
        sa.Column("borrador", sa.Text()),
        sa.Column("confirmada", sa.Text()),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.CheckConstraint("revision > 0", name="ck_respuestas_ejercicio_revision"),
    )


def downgrade() -> None:
    op.drop_table("respuestas_ejercicio")
