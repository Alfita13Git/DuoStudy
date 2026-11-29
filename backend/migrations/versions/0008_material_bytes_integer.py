"""Enforce integral sizes for new M09 material metadata on every SQLite base."""

from alembic import op

revision = "0008_material_bytes_integer"
down_revision = "0007_material_ejercicio"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Guard writes without rewriting the table or modifying any legacy rows.
    for action, trigger in (
        ("INSERT", "material_bytes_integer_insert"),
        ("UPDATE OF bytes", "material_bytes_integer_update"),
    ):
        op.execute(
            f"""
            CREATE TRIGGER {trigger} BEFORE {action} ON material_ejercicio
            WHEN typeof(NEW.bytes) <> 'integer'
            BEGIN
                SELECT RAISE(ABORT, 'ck_material_ejercicio_bytes');
            END
            """
        )


def downgrade() -> None:
    op.execute("DROP TRIGGER material_bytes_integer_update")
    op.execute("DROP TRIGGER material_bytes_integer_insert")
