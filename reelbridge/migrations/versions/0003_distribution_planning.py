"""Persist publishing dates and distinct platform channel accounts for existing tasks."""

import secrets

from alembic import op
import sqlalchemy as sa

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade():
    channels = op.create_table(
        "channel_accounts",
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("org", sa.String(64), sa.ForeignKey("organizations.id"), nullable=False),
        sa.Column("created", sa.Integer, nullable=False),
        sa.Column("platform", sa.String(32), nullable=False),
        sa.Column("account", sa.String(120), nullable=False),
        sa.UniqueConstraint("org", "platform", "account", name="uq_channel_identity"),
    )
    op.create_index("ix_channel_accounts_org", "channel_accounts", ["org"])
    op.add_column("publications", sa.Column("scheduled_at", sa.BigInteger))
    op.execute("ALTER TABLE publications ADD COLUMN channel_id VARCHAR(64) REFERENCES channel_accounts(id)")
    db = op.get_bind()
    posts = sa.table(
        "publications", *(sa.column(k) for k in ("org", "platform", "account", "created", "channel_id"))
    )
    identities = [posts.c.org, posts.c.platform, posts.c.account]
    rows = db.execute(sa.select(*identities, sa.func.min(posts.c.created)).group_by(*identities)).all()
    for org, platform, account, created in rows:
        cid = secrets.token_hex(12)
        db.execute(
            channels.insert().values(id=cid, org=org, platform=platform, account=account, created=created)
        )
        db.execute(
            posts.update()
            .where(posts.c.org == org, posts.c.platform == platform, posts.c.account == account)
            .values(channel_id=cid)
        )


def downgrade():
    op.drop_column("publications", "channel_id")
    op.drop_column("publications", "scheduled_at")
    op.drop_table("channel_accounts")
