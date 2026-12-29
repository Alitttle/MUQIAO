from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.config import Config
from alembic.migration import MigrationContext
from alembic.operations import Operations
from alembic.script import ScriptDirectory
from sqlalchemy import MetaData, create_engine, inspect

from .db import Base, ROOT, engine


def legacy_version(config, context):
    """Recognize the exact schema of an unstamped workspace before applying later migrations."""
    reference = create_engine("sqlite://")
    try:
        with reference.begin() as connection:
            history = ScriptDirectory.from_config(config)
            for revision in reversed(list(history.walk_revisions())):
                with Operations.context(MigrationContext.configure(connection)):
                    revision.module.upgrade()
                schema = MetaData()
                schema.reflect(bind=connection)
                if not compare_metadata(context, schema):
                    return revision.revision
        raise RuntimeError("发现无迁移记录且结构不匹配的数据库，请核对 REEL_DATABASE_URL 和备份。")
    finally:
        reference.dispose()


def upgrade():
    config = Config(str(ROOT / "alembic.ini"))
    with engine.connect() as connection:
        tables = set(inspect(connection).get_table_names())
        if tables and "alembic_version" not in tables:
            context = MigrationContext.configure(connection)
            if not compare_metadata(context, Base.metadata):
                version = "head"
            else:
                version = legacy_version(config, context)
            command.stamp(config, version)
    command.upgrade(config, "head")
