"""Offline StudyOS archives. Only load archives you trust. Checksums detect corruption."""

import hashlib
import json
import re
import shutil
import sqlite3
import stat
from contextlib import closing
from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import uuid4
from zipfile import ZIP_DEFLATED, ZipFile

from app.core.errors import fail
from app.db.session import init_storage
from app.schemas.ai import AISettingsUpdate

DB_NAME = "studyos.sqlite3"
PDF = re.compile(r"files/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.pdf")
LIMIT = 2 * 1024**3
TABLES = ("subjects", "documents", "notes", "tasks", "flashcards", "reviews", "quizzes", "attempts")


def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def check(test):
    if not test:
        raise ValueError("Invalid archive")


def ensure_idle(db):
    if db.execute("select 1 from jobs where status in ('queued','running') limit 1").fetchone():
        fail(409, "busy", "Дождитесь окончания обработки документов и AI-заданий.")


def pdfs(db):
    result = {}
    for name, sha in db.execute("select stored_filename,sha256 from documents"):
        key = f"files/{name}"
        check(PDF.fullmatch(key) and key not in result)
        result[key] = sha
    return result


def snapshot(settings, target):
    root = settings.resolved_data_dir
    with TemporaryDirectory(dir=root) as folder:
        temp = Path(folder)
        db_path = temp / DB_NAME
        with (
            closing(sqlite3.connect(settings.database_path)) as live,
            closing(sqlite3.connect(db_path)) as db,
        ):
            ensure_idle(live)
            live.backup(db)
            sums = pdfs(db)
            check(db.execute("pragma integrity_check").fetchall() == [("ok",)])
            check(not db.execute("pragma foreign_key_check").fetchone())
        sums[DB_NAME] = digest(db_path)
        check(len(sums) <= 10001)
        with ZipFile(temp / "export.zip", "w", compression=ZIP_DEFLATED) as z:
            size = 0
            for key, sha in sums.items():
                source = db_path if key == DB_NAME else root / key
                check(not source.is_symlink() and digest(source) == sha)
                size += source.stat().st_size
                check(size <= LIMIT)
                z.write(source, key)
            z.writestr("manifest.json", json.dumps({"format": 1, "sha256": sums}))
        check((temp / "export.zip").stat().st_size <= LIMIT)
        (temp / "export.zip").replace(target)


def unpack(upload, stage):
    upload.seek(0, 2)
    check(upload.tell() <= LIMIT)
    upload.seek(0)
    fingerprint = hashlib.file_digest(upload, "sha256").hexdigest()
    upload.seek(0)
    with ZipFile(upload) as z:
        files = z.infolist()
        names = set(z.namelist())
        check(len(names) == len(files) <= 10002 and {"manifest.json", DB_NAME} <= names)
        check(sum(m.file_size for m in files) <= LIMIT + 2**21)
        for m in files:
            check(not stat.S_ISLNK(m.external_attr >> 16) and not m.flag_bits & 1)
            check(m.filename == m.orig_filename)
            check(m.filename in ("manifest.json", DB_NAME) or PDF.fullmatch(m.filename))
            if m.filename == "manifest.json":
                check(m.file_size <= 2**21)
            elif m.filename != DB_NAME:
                check(m.file_size <= 100 * 1024**2)
        manifest = json.loads(z.read("manifest.json"))
        check(isinstance(manifest, dict) and manifest.get("format") == 1)
        sums = manifest.get("sha256")
        check(isinstance(sums, dict) and set(sums) == names - {"manifest.json"})
        (stage / "files").mkdir()
        for key, sha in sums.items():
            dest = stage / key
            with z.open(key) as src, dest.open("xb") as target:
                shutil.copyfileobj(src, target, 1024**2)
            check(digest(dest) == sha)
    return fingerprint, sums


def inspect_db(db, live, sums):
    db.execute("pragma trusted_schema=off")
    db.execute("pragma query_only=on")
    schema = "select type,name,sql from sqlite_master where name not like 'sqlite_%' order by name"
    check(db.execute(schema).fetchall() == live.execute(schema).fetchall())
    version = "select version_num from alembic_version"
    check(db.execute(version).fetchall() == live.execute(version).fetchall())
    check(db.execute("pragma integrity_check").fetchall() == [("ok",)])
    check(not db.execute("pragma foreign_key_check").fetchone())
    ensure_idle(db)
    check(pdfs(db) == {k: v for k, v in sums.items() if k != DB_NAME})
    for key, value in db.execute("select key,value_json from settings"):
        parsed = json.loads(value)
        if key == "ai":
            AISettingsUpdate.model_validate(parsed)
        elif key == "focus":
            check(isinstance(parsed, dict) and isinstance(parsed.get("seconds"), int))
            check(isinstance(parsed.get("recent"), list) and len(parsed["recent"]) <= 30)
            for entry in parsed["recent"]:
                check(isinstance(entry, dict) and isinstance(entry.get("id"), str))
                check(isinstance(entry.get("seconds"), int) and isinstance(entry.get("ended"), str))
        elif key == "onboarding":
            check(isinstance(parsed, dict) and isinstance(parsed.get("completed"), bool))
        else:
            raise ValueError("Unknown configuration")
    return {t: db.execute(f"select count(*) from {t}").fetchone()[0] for t in TABLES}


def replace(app, stage, source, live):
    """Stage PDFs before SQLite's atomic backup transaction. Old files survive until commit."""
    settings = app.state.settings
    root = settings.resolved_data_dir
    rescue = root / "backups" / f"before-{uuid4()}.zip"
    snapshot(settings, rescue)
    old = pdfs(live)
    incoming = pdfs(source)
    for name, sha in incoming.items():
        dest = root / name
        if dest.exists():
            check(not dest.is_symlink() and digest(dest) == sha)
        else:
            (stage / name).replace(dest)
    app.state.engine.dispose()
    source.backup(live)
    for name in old.keys() - incoming.keys():
        # Startup also garbage collects orphan PDFs in case of interruption.
        try:
            (root / name).unlink(missing_ok=True)
        except OSError:
            pass
    return {"restored": True, "backup": rescue.name}


def restore(app, upload, confirm):
    settings = app.state.settings
    with TemporaryDirectory(dir=settings.resolved_data_dir) as folder:
        stage = Path(folder)
        fingerprint, sums = unpack(upload, stage)
        with (
            closing(sqlite3.connect(stage / DB_NAME)) as db,
            closing(sqlite3.connect(settings.database_path)) as live,
        ):
            counts = inspect_db(db, live, sums)
            if not confirm:
                app.state.archive_preview = fingerprint
                return dict(counts=counts, token=fingerprint)
            if confirm != fingerprint or confirm != getattr(app.state, "archive_preview", None):
                fail(409, "preview", "Сначала проверьте выбранный архив.")
            result = replace(app, stage, db, live)
            app.state.archive_preview = None
            return result


def reset(app):
    settings = app.state.settings
    with TemporaryDirectory(dir=settings.resolved_data_dir) as folder:
        stage = Path(folder)
        init_storage(settings.model_copy(update={"data_dir": stage})).dispose()
        with (
            closing(sqlite3.connect(stage / DB_NAME)) as db,
            closing(sqlite3.connect(settings.database_path)) as live,
        ):
            return replace(app, stage, db, live)
