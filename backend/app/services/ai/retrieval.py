"""Page-bound chunks, model/digest-specific vectors and scoped hybrid retrieval."""

import hashlib
import re
from uuid import NAMESPACE_URL, uuid5

import numpy as np
from sqlalchemy import delete, select, text
from sqlalchemy.orm import Session

from app.models import Chunk, Document, DocumentPage, Job
from app.services.ai.ollama import AIError, local_entry, model_entry


def page_chunks(value, size=2400, overlap=400):
    value = value.replace("\r\n", "\n").strip()
    for start in range(0, len(value), size - overlap):
        part = value[start : start + size].strip()
        if part:
            yield part
        if start + size >= len(value):
            break


def sync_chunks(db, doc_id):
    """Keep unchanged chunk IDs and vectors through PDF reindex; replace changed text."""
    desired = set()
    for page in db.scalars(select(DocumentPage).where(DocumentPage.document_id == doc_id)):
        for ordinal, part in enumerate(page_chunks(page.text)):
            digest = hashlib.sha256(part.encode()).hexdigest()
            id = str(uuid5(NAMESPACE_URL, f"{doc_id}:{page.page_number}:{ordinal}:{digest}"))
            desired.add(id)
            if db.get(Chunk, id) is None:
                db.add(
                    Chunk(
                        id=id,
                        document_id=doc_id,
                        page_start=page.page_number,
                        page_end=page.page_number,
                        text=part,
                        text_hash=digest,
                        tokens_estimate=(len(part) + 3) // 4,
                    )
                )
                db.execute(
                    text("INSERT INTO chunk_search(chunk_id,text) VALUES(:id,:text)"),
                    {"id": id, "text": part},
                )
    for old in db.scalars(select(Chunk).where(Chunk.document_id == doc_id)):
        if old.id not in desired:
            db.execute(text("DELETE FROM chunk_search WHERE chunk_id=:id"), {"id": old.id})
            db.delete(old)
    db.flush()


def enqueue_index(db, doc_id):
    for job in db.scalars(
        select(Job).where(Job.kind == "rag_index", Job.status.in_(["queued", "running"]))
    ):
        if job.input_json.get("document_id") == doc_id:
            return job
    job = Job(kind="rag_index", input_json={"document_id": doc_id})
    db.add(job)
    db.flush()
    return job


def scope_query(scope_type="all", scope_id=None):
    query = select(Chunk).join(Document, Document.id == Chunk.document_id)
    if scope_type == "document":
        query = query.where(Document.id == scope_id)
    if scope_type == "subject":
        query = query.where(Document.subject_id == scope_id)
    return query


def lexical(db, query, scope_type="all", scope_id=None):
    terms = list(dict.fromkeys(re.findall(r"\w+", query.casefold())))[:30]
    if not terms:
        return []
    match = " OR ".join('"' + word + '"' for word in terms)
    sql = (
        "SELECT c.id FROM chunk_search JOIN chunks c ON c.id=chunk_search.chunk_id "
        "JOIN documents d ON d.id=c.document_id WHERE chunk_search MATCH :q"
    )
    values = {"q": match}
    if scope_type == "document":
        sql += " AND d.id=:scope"
        values["scope"] = scope_id
    elif scope_type == "subject":
        sql += " AND d.subject_id=:scope"
        values["scope"] = scope_id
    sql += " ORDER BY bm25(chunk_search), c.id LIMIT 32"
    return list(db.scalars(text(sql), values))


def reference(db, chunk):
    doc = db.get(Document, chunk.document_id)
    return {
        "chunk_id": chunk.id,
        "document_id": doc.id,
        "filename": doc.filename_original,
        "page": chunk.page_start,
        "page_end": chunk.page_end,
        "excerpt": chunk.text[:400],
        "source_deleted": False,
    }


async def index_documents(app, doc_ids, ai, identity, job_id=None):
    """Small batches, durable checkpoints, never compare different model revisions."""
    with Session(app.state.engine) as db:
        ids = list(
            db.scalars(
                select(Chunk.id)
                .where(
                    Chunk.document_id.in_(doc_ids),
                    (Chunk.embedding_model.is_(None))
                    | (Chunk.embedding_model != identity)
                    | (Chunk.embedding_blob.is_(None)),
                )
                .order_by(Chunk.document_id, Chunk.page_start)
            )
        )
    dimension = None
    for offset in range(0, len(ids), 8):
        with Session(app.state.engine) as db:
            batch = [db.get(Chunk, id) for id in ids[offset : offset + 8]]
            batch = [chunk for chunk in batch if chunk is not None]
            payloads = [chunk.text for chunk in batch]
        if not batch:
            continue
        vectors = await ai.embed(payloads)
        if len(vectors) != len(batch):
            raise AIError("Embedding-модель вернула неверное количество векторов.")
        with Session(app.state.engine) as db:
            for chunk, vector in zip(batch, vectors, strict=True):
                array = np.asarray(vector, dtype=np.float32)
                if (
                    array.ndim != 1
                    or not 1 <= len(array) <= 8192
                    or not np.isfinite(array).all()
                    or np.linalg.norm(array) == 0
                    or (dimension and len(array) != dimension)
                ):
                    raise AIError(
                        "Несовместимая размерность embedding-векторов. Повторите индексацию."
                    )
                dimension = len(array)
                current = db.get(Chunk, chunk.id)
                if current:
                    current.embedding_blob = array.astype("<f4").tobytes()
                    current.embedding_model = identity
            if job_id and (job := db.get(Job, job_id)):
                job.progress = min(65, int(65 * (offset + len(batch)) / max(len(ids), 1)))
            db.commit()


def embedding_identity(health, model):
    entry = model_entry(health["models"], model)
    if not local_entry(entry) or not entry.get("digest"):
        raise AIError(
            "Локальная embedding-модель не установлена. Выполните ollama pull и повторите."
        )
    return f"{entry['name']}@{entry['digest']}"


async def retrieve(app, ai, question, scope_type, scope_id, identity):
    with Session(app.state.engine) as db:
        chunks = list(db.scalars(scope_query(scope_type, scope_id)))
        word_ids = lexical(db, question, scope_type, scope_id)
    if not chunks:
        return []
    embedded = await ai.embed([question[:4000]])
    q = np.asarray(embedded[0], dtype=np.float32)
    scored = []
    for chunk in chunks:
        if chunk.embedding_model != identity or not chunk.embedding_blob:
            continue
        v = np.frombuffer(chunk.embedding_blob, dtype="<f4")
        if v.shape != q.shape:
            raise AIError("Размерность индекса не совпала с моделью. Запустите переиндексацию.")
        score = float(np.dot(q, v) / (np.linalg.norm(q) * np.linalg.norm(v)))
        if np.isfinite(score) and score >= 0.50:
            scored.append((chunk.id, score))
    vector_hits = sorted(scored, key=lambda pair: (-pair[1], pair[0]))[:32]
    ranks = {}
    for rank, id in enumerate(word_ids):
        ranks[id] = ranks.get(id, 0) + 1 / (60 + rank + 1)
    score_ranks = {}
    for position, (id, score) in enumerate(vector_hits):
        # Equal scores share rank; arbitrary UUID order must not beat exact FTS hits.
        rank = score_ranks.setdefault(round(score, 6), position)
        ranks[id] = ranks.get(id, 0) + 1 / (60 + rank + 1)
    by_id = {chunk.id: chunk for chunk in chunks}
    selected, budget = [], 12000
    for id in sorted(ranks, key=lambda id: (-ranks[id], id)):
        chunk = by_id[id]
        if len(chunk.text) <= budget:
            selected.append(chunk)
            budget -= len(chunk.text)
        if len(selected) == 8:
            break
    return selected


def forget_document(db, doc_id):
    for id in db.scalars(select(Chunk.id).where(Chunk.document_id == doc_id)):
        db.execute(text("DELETE FROM chunk_search WHERE chunk_id=:id"), {"id": id})
    db.execute(delete(Chunk).where(Chunk.document_id == doc_id))
