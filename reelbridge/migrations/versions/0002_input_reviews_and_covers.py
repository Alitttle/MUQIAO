"""Store review feedback on each input and an optional cover on each publication."""
from alembic import op
import sqlalchemy as sa

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade():
    for table in ("subtitle_versions", "dubbing_takes"):
        op.add_column(table, sa.Column("reviewer", sa.String(120)))
        op.add_column(table, sa.Column("return_reason", sa.Text()))
    # Both supported databases accept an inline reference on a nullable new column.
    op.execute("ALTER TABLE publications ADD COLUMN cover VARCHAR(64) REFERENCES assets(id)")


def downgrade():
    op.drop_column("publications", "cover")
    for table in ("dubbing_takes", "subtitle_versions"):
        op.drop_column(table, "return_reason")
        op.drop_column(table, "reviewer")
