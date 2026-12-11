from pathlib import Path

from alembic.config import Config
from fastapi import Request
from sqlalchemy import URL, create_engine, event
from sqlalchemy.orm import Session

from alembic import command
from app.core.config import ROOT, Settings


def make_engine(settings: Settings):
    settings.resolved_data_dir.mkdir(parents=True, exist_ok=True)
    engine = create_engine(
        URL.create("sqlite", database=str(settings.database_path)),
        connect_args={"check_same_thread": False, "timeout": 15},
    )

    @event.listens_for(engine, "connect")
    def configure_sqlite(connection, _):
        connection.create_function(
            "casefold", 1, lambda value: (value or "").casefold(), deterministic=True
        )
        connection.execute("PRAGMA foreign_keys=ON")
        connection.execute("PRAGMA journal_mode=WAL")
        connection.execute("PRAGMA busy_timeout=15000")

    return engine


def migrate(engine, revision="head"):
    config = Config(str(ROOT / "backend/alembic.ini"))
    config.set_main_option("script_location", str(ROOT / "backend/alembic"))
    with engine.begin() as connection:
        config.attributes["connection"] = connection
        command.upgrade(config, revision)


def get_db(request: Request):
    with Session(request.app.state.engine) as session:
        yield session


def init_storage(settings: Settings):
    engine = make_engine(settings)
    migrate(engine)
    for name in ("files", "backups"):
        Path(settings.resolved_data_dir / name).mkdir(exist_ok=True)
    return engine
