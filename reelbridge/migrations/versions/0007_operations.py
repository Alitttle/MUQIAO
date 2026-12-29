"""Separate platform operator identity, service controls and audit history."""

import sqlalchemy as sa
from alembic import op

revision = "0007"
down_revision = "0006"
branch_labels = depends_on = None


def upgrade():
    for table in ("organizations", "users"):
        op.add_column(
            table,
            sa.Column("active", sa.Boolean(), nullable=False, server_default=sa.true()),
        )
    op.create_table(
        "ops_operators",
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("created", sa.Integer(), nullable=False),
        sa.Column("login", sa.String(100), unique=True, nullable=False),
        sa.Column("password", sa.String(250), nullable=False),
        sa.Column("failed", sa.Integer(), nullable=False),
        sa.Column("retry_after", sa.Integer(), nullable=False),
    )
    op.create_table(
        "ops_sessions",
        sa.Column("digest", sa.String(64), primary_key=True),
        sa.Column(
            "operator", sa.String(64), sa.ForeignKey("ops_operators.id"), nullable=False
        ),
        sa.Column("expires", sa.Integer(), nullable=False),
    )
    switches = op.create_table(
        "ops_switches",
        sa.Column("key", sa.String(80), primary_key=True),
        sa.Column("enabled", sa.Boolean(), nullable=False),
    )
    keys = [
        "provider:asr",
        "provider:translate",
        "provider:tts",
        "platform:TikTok",
        "platform:YouTube",
        "platform:Facebook",
        "platform:Instagram",
        "platform:LinkedIn",
    ]
    op.bulk_insert(switches, [{"key": key, "enabled": True} for key in keys])
    config = op.create_table(
        "ops_config",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("hourly_usd", sa.Numeric(10, 4), nullable=False),
        sa.Column("session_hours", sa.Integer(), nullable=False),
    )
    op.bulk_insert(config, [{"id": 1, "hourly_usd": 0, "session_hours": 8}])
    op.create_table(
        "ops_audit",
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("created", sa.Integer(), nullable=False),
        sa.Column("operator", sa.String(100), nullable=False),
        sa.Column("action", sa.String(100), nullable=False),
        sa.Column("target", sa.String(120), nullable=False),
        sa.Column("reason", sa.Text(), nullable=False),
    )


def downgrade():
    for table in (
        "ops_audit",
        "ops_config",
        "ops_switches",
        "ops_sessions",
        "ops_operators",
    ):
        op.drop_table(table)
    for table in ("users", "organizations"):
        op.drop_column(table, "active")
