from alembic import context
from app.core.config import Settings
from app.db.base import Base
from app.db.session import make_engine
from app.models import *  # noqa: F403

target_metadata = Base.metadata


def run(connection):
    context.configure(connection=connection, target_metadata=target_metadata, render_as_batch=True)
    with context.begin_transaction():
        context.run_migrations()


if context.is_offline_mode():
    raise RuntimeError("Offline SQL generation is not supported; use alembic upgrade head.")
elif (connection := context.config.attributes.get("connection")) is not None:
    run(connection)
else:
    engine = make_engine(Settings())
    with engine.connect() as connection:
        run(connection)
    engine.dispose()
