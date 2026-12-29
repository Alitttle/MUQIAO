"""Timestamped review comments and quality issues on immutable media versions."""

from alembic import op
import sqlalchemy as sa

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "review_notes",
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("created", sa.Integer(), nullable=False),
        sa.Column("org", sa.String(64), sa.ForeignKey("organizations.id"), nullable=False),
        sa.Column("media", sa.String(64), sa.ForeignKey("media_versions.id"), nullable=False),
        sa.Column("at_ms", sa.Integer(), nullable=False),
        sa.Column("category", sa.String(20), nullable=False),
        sa.Column("text", sa.Text(), nullable=False),
        sa.Column("author", sa.String(120), nullable=False),
        sa.Column("resolved_at", sa.Integer()),
        sa.Column("resolved_by", sa.String(120)),
    )
    op.create_index("ix_review_notes_org", "review_notes", ["org"])
    op.create_index("ix_review_notes_media", "review_notes", ["media"])


def downgrade():
    op.drop_table("review_notes")
