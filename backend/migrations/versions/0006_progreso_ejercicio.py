"""M08: completitud y autoevaluación independientes de cada ejercicio."""

from alembic import op
import sqlalchemy as sa

revision = "0006_progreso_ejercicio"
down_revision = "0005_sesiones_ejercicio"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "progreso_ejercicio",
        sa.Column(
            "ejercicio_id", sa.Integer(), sa.ForeignKey("ejercicios.id"),
            primary_key=True, autoincrement=False,
        ),
        sa.Column("completado", sa.Boolean(), nullable=False),
        sa.Column("autoevaluacion", sa.Text()),
        sa.CheckConstraint("completado IN (0, 1)", name="ck_progreso_ejercicio_completado"),
        sa.CheckConstraint(
            "autoevaluacion IN ('lo_domino', 'aun_no_lo_domino')",
            name="ck_progreso_ejercicio_autoevaluacion",
        ),
    )


def downgrade() -> None:
    op.drop_table("progreso_ejercicio")
