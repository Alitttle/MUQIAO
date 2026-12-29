"""Project responsibilities and immutable reference material series."""
import sqlalchemy as sa
from alembic import op

revision = "0006"
down_revision = "0005"
branch_labels = depends_on = None


def upgrade():
    for table in ("project_assignments", "project_library_versions"):
        common = [
            sa.Column("id", sa.String(64), primary_key=True),
            sa.Column("created", sa.Integer(), nullable=False),
            sa.Column("org", sa.String(64), sa.ForeignKey("organizations.id"), nullable=False),
            sa.Column("project", sa.String(64), sa.ForeignKey("projects.id"), nullable=False),
        ]
        if table == "project_assignments":
            columns = [sa.Column("member", sa.String(64), sa.ForeignKey("users.id"), nullable=False),
                       sa.Column("responsibility", sa.String(24), nullable=False),
                       sa.UniqueConstraint("project", "member")]
        else:
            columns = [sa.Column("asset", sa.String(64), sa.ForeignKey("assets.id"), nullable=False, unique=True),
                       sa.Column("series", sa.String(64), nullable=False), sa.Column("version", sa.Integer(), nullable=False),
                       sa.UniqueConstraint("series", "version")]
        op.create_table(table, *common, *columns)
        op.create_index("ix_" + table + "_org", table, ["org"])


def downgrade():
    op.drop_table("project_library_versions")
    op.drop_table("project_assignments")
