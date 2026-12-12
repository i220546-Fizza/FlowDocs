from pathlib import Path

from alembic.config import Config

from alembic import command

CONFIG = Path(__file__).resolve().parents[1] / "alembic.ini"


def test_migrations_upgrade_downgrade_upgrade():
    config = Config(str(CONFIG))
    command.upgrade(config, "head")
    command.downgrade(config, "base")
    command.upgrade(config, "head")
    command.check(config)  # fails if models and migrations have drifted apart
