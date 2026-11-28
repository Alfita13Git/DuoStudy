"""M09: metadatos del adjunto local de cada ejercicio."""

from alembic import op
import sqlalchemy as sa

revision = "0007_material_ejercicio"
down_revision = "0006_progreso_ejercicio"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "material_ejercicio",
        sa.Column(
            "ejercicio_id", sa.Integer(), sa.ForeignKey("ejercicios.id"),
            primary_key=True, autoincrement=False,
        ),
        sa.Column("clave", sa.Text(), nullable=False, unique=True),
        sa.Column("nombre", sa.Text(), nullable=False),
        sa.Column("referencia", sa.Text(), nullable=False),
        sa.Column("bytes", sa.Integer(), nullable=False),
        sa.CheckConstraint(
            "length(clave) = 32 AND clave NOT GLOB '*[^0-9a-f]*'",
            name="ck_material_ejercicio_clave",
        ),
        sa.CheckConstraint("length(trim(nombre)) > 0", name="ck_material_ejercicio_nombre"),
        sa.CheckConstraint("length(trim(referencia)) > 0", name="ck_material_ejercicio_referencia"),
        sa.CheckConstraint("typeof(bytes) = 'integer' AND bytes BETWEEN 1 AND 10485760", name="ck_material_ejercicio_bytes"),
    )


def downgrade() -> None:
    op.drop_table("material_ejercicio")
