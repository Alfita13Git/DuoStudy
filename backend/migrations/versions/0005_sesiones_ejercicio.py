"""M07: acumulado del cronómetro de la sesión de cada ejercicio."""

from alembic import op
import sqlalchemy as sa

revision = "0005_sesiones_ejercicio"
down_revision = "0004_respuestas"
branch_labels = None
depends_on = None

MAX_SAFE_INTEGER = 2**53 - 1


def upgrade() -> None:
    op.create_table(
        "sesiones_ejercicio",
        sa.Column(
            "ejercicio_id", sa.Integer(), sa.ForeignKey("ejercicios.id"),
            primary_key=True, autoincrement=False,
        ),
        sa.Column("acumulado_ms", sa.Integer(), nullable=False),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.CheckConstraint(
            f"acumulado_ms BETWEEN 0 AND {MAX_SAFE_INTEGER}",
            name="ck_sesiones_ejercicio_acumulado",
        ),
        sa.CheckConstraint(
            f"revision BETWEEN 1 AND {MAX_SAFE_INTEGER}",
            name="ck_sesiones_ejercicio_revision",
        ),
    )


def downgrade() -> None:
    op.drop_table("sesiones_ejercicio")
