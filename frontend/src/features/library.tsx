import ReactMarkdown from 'react-markdown';
import { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { Upload } from 'lucide-react';
import { api } from '../lib/api/client';
import type { Subject } from '../lib/api/types';
import { ErrorMessage, Loading } from '../components/Feedback';
export type Doc = {
  id: string;
  subject_id: string;
  filename_original: string;
  pages_count: number;
  status: string;
  error_message: string | null;
  job_id: string | null;
};
export function Library({ subjectId, subjects }: { subjectId?: string; subjects?: Subject[] }) {
  const [docs, setDocs] = useState<Doc[]>([]);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const refresh = useRef<() => Promise<void>>(async () => {});
  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const result = await api<Doc[]>(
          subjectId ? `/documents?subject_id=${subjectId}` : '/documents',
        );
        if (active) {
          setDocs(result);
          setLoadError('');
        }
      } catch (e) {
        if (active) setLoadError((e as Error).message);
      } finally {
        if (active) setLoading(false);
      }
    }
    refresh.current = load;
    setLoading(true);
    setError('');
    void load();
    const timer = setInterval(() => void load(), 2000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [subjectId]);
  async function upload(file: File) {
    if (busy) return;
    if (!subjectId) {
      setError('Выберите предмет перед загрузкой PDF.');
      return;
    }
    if (file.size > 100 * 1024 * 1024) {
      setError('Максимальный размер PDF — 100 МБ.');
      return;
    }
    setBusy(true);
    setError('');
    const data = new FormData();
    data.append('subject_id', subjectId);
    data.append('file', file);
    try {
      const result = await api<{ duplicate: boolean }>('/documents', {
        method: 'POST',
        body: data,
      });
      if (result.duplicate) setError('Этот PDF уже есть в предмете. Откройте существующую лекцию.');
      await refresh.current();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function remove(doc: Doc) {
    if (
      !confirm(
        `Удалить «${doc.filename_original}» и оригинальный файл? Заметки сохранятся с пометкой «источник удалён».`,
      )
    )
      return;
    try {
      await api(`/documents/${doc.id}?confirm=true`, { method: 'DELETE' });
      await refresh.current();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <section
      className="panel"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        const f = e.dataTransfer.files[0];
        if (f) void upload(f);
      }}
    >
      <div className="section-heading">
        <h2>Лекции PDF</h2>
        <button
          type="button"
          className="btn primary"
          disabled={busy || !subjectId}
          onClick={() => input.current?.click()}
        >
          <Upload size={17} />
          {busy ? 'Загружаем…' : 'Загрузить PDF'}
        </button>
        <input
          ref={input}
          aria-label="Загрузить PDF"
          type="file"
          accept="application/pdf,.pdf"
          disabled={busy || !subjectId}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void upload(f);
            e.target.value = '';
          }}
          hidden
        />
      </div>
      {!subjectId && (
        <p className="notice">
          Для загрузки PDF выбери предмет в списке выше. Сейчас показаны все лекции.
        </p>
      )}
      <p className="muted">Перетащи PDF сюда или выбери файл. До 100 МБ и 1000 страниц.</p>
      {error && <ErrorMessage message={error} />}
      {loadError && <ErrorMessage message={loadError} retry={() => void refresh.current()} />}
      {loading ? (
        <Loading />
      ) : (
        <>
          <ul className="task-list">
            {docs.map((doc) => (
              <li className="task-row" key={doc.id}>
                <div className="task-main">
                  <Link to={`/documents/${doc.id}?page=1`}>{doc.filename_original}</Link>
                  {subjects && (
                    <p className="muted">
                      <Link to={`/courses/${doc.subject_id}`}>
                        {subjects.find((subject) => subject.id === doc.subject_id)?.name ||
                          'Открыть предмет'}
                      </Link>
                    </p>
                  )}
                  <p className="muted">
                    {doc.pages_count} стр. ·{' '}
                    {(
                      {
                        queued: 'В очереди',
                        extracting: 'Извлекаем текст',
                        ready: 'Готово',
                        partial: 'Требует проверки',
                        failed: 'Ошибка',
                      } as Record<string, string>
                    )[doc.status] || doc.status}
                  </p>
                  {doc.error_message && <p className="muted">{doc.error_message}</p>}
                </div>
                <button
                  className="btn"
                  onClick={() => void remove(doc)}
                  aria-label={`Удалить лекцию ${doc.filename_original}`}
                >
                  Удалить
                </button>
              </li>
            ))}
          </ul>
          {!docs.length && !loadError && (
            <p className="muted">
              {subjectId ? 'В этом предмете пока нет лекций.' : 'В библиотеке пока нет лекций.'}
            </p>
          )}
        </>
      )}
    </section>
  );
}

export function SubjectNotes({ subjectId }: { subjectId: string }) {
  const [notes, setNotes] = useState<
    {
      id: string;
      title: string;
      body_md: string;
      document_id: string | null;
      page_number: number | null;
      source_deleted: boolean;
    }[]
  >([]);
  const [q, setQ] = useState('');
  const [error, setError] = useState('');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [selected, setSelected] = useState('');
  const [dirty, setDirty] = useState(false);
  const saving = useRef(false);
  async function load() {
    try {
      setNotes(await api(`/notes?subject_id=${subjectId}&q=${encodeURIComponent(q)}`));
    } catch (e) {
      setError((e as Error).message);
    }
  }
  useEffect(() => {
    void load();
  }, [subjectId, q]);
  useEffect(() => {
    if (!dirty || !selected) return;
    const timer = setTimeout(() => void save(), 1000);
    return () => clearTimeout(timer);
  }, [title, body, dirty, selected]);
  async function save() {
    if (saving.current || !title.trim()) return;
    saving.current = true;
    try {
      const old = notes.find((n) => n.id === selected);
      const saved = await api<{ id: string }>(selected ? `/notes/${selected}` : '/notes', {
        method: selected ? 'PATCH' : 'POST',
        body: JSON.stringify({
          subject_id: subjectId,
          document_id: old?.document_id || null,
          page_number: old?.document_id ? old.page_number : null,
          title,
          body_md: body,
        }),
      });
      setSelected(saved.id);
      setDirty(false);
      void load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      saving.current = false;
    }
  }
  return (
    <section className="panel">
      <h2>Заметки предмета</h2>
      <button
        className="btn"
        onClick={() => {
          if (dirty && !confirm('Отбросить изменения?')) return;
          setSelected('');
          setTitle('');
          setBody('');
          setDirty(false);
        }}
      >
        Новая заметка предмета
      </button>
      {error && <ErrorMessage message={error} />}
      <input aria-label="Найти заметку предмета" value={q} onChange={(e) => setQ(e.target.value)} />
      {notes.map((n) => (
        <article key={n.id}>
          <h3>{n.title}</h3>
          {n.source_deleted ? (
            <p className="notice">Источник удалён</p>
          ) : (
            n.document_id && (
              <Link to={`/documents/${n.document_id}?page=${n.page_number || 1}`}>
                Открыть источник · стр. {n.page_number || 1}
              </Link>
            )
          )}
          <div className="note-preview">
            <ReactMarkdown skipHtml disallowedElements={['img']}>
              {n.body_md}
            </ReactMarkdown>
          </div>
          <button
            className="btn"
            onClick={() => {
              setDirty(false);
              setSelected(n.id);
              setTitle(n.title);
              setBody(n.body_md);
            }}
          >
            Изменить заметку {n.title}
          </button>
          <button
            className="btn"
            onClick={async () => {
              if (!confirm('Удалить заметку?')) return;
              try {
                await api(`/notes/${n.id}?confirm=true`, { method: 'DELETE' });
                void load();
              } catch (e) {
                setError((e as Error).message);
              }
            }}
          >
            Удалить заметку {n.title}
          </button>
        </article>
      ))}
      <div className="form">
        <label>
          Название заметки предмета
          <input
            maxLength={200}
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              setDirty(true);
            }}
          />
        </label>
        <label>
          Текст заметки предмета
          <textarea
            rows={3}
            value={body}
            onChange={(e) => {
              setBody(e.target.value);
              setDirty(true);
            }}
          />
        </label>
        <button className="btn" disabled={!title.trim()} onClick={() => void save()}>
          Сохранить заметку предмета
        </button>
      </div>
    </section>
  );
}
