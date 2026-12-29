"""Verified mailbox ownership, single-use challenges and contact requests."""

from alembic import op
import sqlalchemy as sa

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "verified_mailboxes",
        sa.Column(
            "user_id", sa.String(64), sa.ForeignKey("users.id"), primary_key=True
        ),
        sa.Column("email", sa.String(100), nullable=False, unique=True),
    )
    op.create_table(
        "email_challenges",
        sa.Column("digest", sa.String(64), primary_key=True),
        sa.Column("email", sa.String(100), nullable=False),
        sa.Column("purpose", sa.String(12), nullable=False),
        sa.Column("user_id", sa.String(64), sa.ForeignKey("users.id")),
        sa.Column("created", sa.Integer(), nullable=False),
        sa.Column("expires", sa.Integer(), nullable=False),
    )
    op.create_index("ix_email_challenges_email", "email_challenges", ["email"])
    op.create_table(
        "inquiries",
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("created", sa.Integer(), nullable=False),
        sa.Column("kind", sa.String(12), nullable=False),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("email", sa.String(100), nullable=False),
        sa.Column("message", sa.Text(), nullable=False),
    )


def downgrade():
    op.drop_table("inquiries")
    op.drop_table("email_challenges")
    op.drop_table("verified_mailboxes")
