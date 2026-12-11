import { t as tr } from '../i18n';
import ReactMarkdown from 'react-markdown';
import { useState, useEffect, useRef } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { api } from '../lib/api/client';
import { ErrorMessage } from '../components/Feedback';
import type { Doc } from '../features/library';
import { ExplainPanel } from '../features/ai';
pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
type Page = {
  page_number: number;
  text: string;
  quality_status: string;
  ocr_status: string;
  has_images: boolean;
  studied_at: string | null;
};
type Note = {
  id: string;
  title: string;
  body_md: string;
  document_id: string | null;
  page_number: number | null;
  source_deleted: boolean;
};
export function Reader() {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const [doc, setDoc] = useState<Doc>();
  const [pages, setPages] = useState<Page[]>([]);
  const [pdf, setPdf] = useState<pdfjs.PDFDocumentProxy>();
  const [error, setError] = useState('');
  const [zoom, setZoom] = useState(1);
  const [query, setQuery] = useState('');
  const [rendered, setRendered] = useState(false);
  const [tab, setTab] = useState<'explain' | 'notes'>('explain');
  const canvas = useRef<HTMLCanvasElement>(null);
  const saving = useRef(false);
  const raw = Number(params.get('page') || 1);
  const number = Number.isInteger(raw) && raw >= 1 && raw <= (doc?.pages_count || 1000) ? raw : 1;
  const [notes, setNotes] = useState<Note[]>([]);
  const [selected, setSelected] = useState<string>('');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [dirty, setDirty] = useState(false);
  const [saved, setSaved] = useState('');
  const [noteQuery, setNoteQuery] = useState('');
  const current = pages.find((p) => p.page_number === number);
  async function refresh() {
    try {
      const [d, p] = await Promise.all([
        api<Doc>(`/documents/${id}`),
        api<Page[]>(`/documents/${id}/pages`),
      ]);
      setDoc(d);
      setPages(p);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function loadNotes() {
    try {
      setNotes(await api<Note[]>(`/notes?document_id=${id}`));
    } catch (e) {
      setError((e as Error).message);
    }
  }
  useEffect(() => {
    void refresh();
    void loadNotes();
    const t = setInterval(() => void refresh(), 2000);
    return () => clearInterval(t);
  }, [id]);
  useEffect(() => {
    const task = pdfjs.getDocument({ url: `/api/v1/documents/${id}/file` });
    let active = true;
    task.promise
      .then((value) => {
        if (active) setPdf(value);
      })
      .catch((e) => {
        if (active) setError(tr('Не удалось открыть PDF: {}', e.message));
      });
    return () => {
      active = false;
      void task.destroy();
    };
  }, [id]);
  useEffect(() => {
    if (!pdf) return;
    let active = true;
    let render: pdfjs.RenderTask | undefined;
    setRendered(false);
    pdf
      .getPage(number)
      .then((page) => {
        if (!active || !canvas.current) return;
        const viewport = page.getViewport({ scale: zoom });
        const target = canvas.current;
        target.width = viewport.width;
        target.height = viewport.height;
        render = page.render({ canvas: target, viewport });
        return render.promise;
      })
      .then(() => {
        if (active) setRendered(true);
      })
      .catch((e) => {
        if (active && e.name !== 'RenderingCancelledException') setError(e.message);
      });
    return () => {
      active = false;
      render?.cancel();
    };
  }, [pdf, number, zoom]);
  async function saveNote() {
    if (!doc || !title.trim() || saving.current) return;
    saving.current = true;
    setSaved(tr('Сохраняем…'));
    try {
      const n = await api<Note>(selected ? `/notes/${selected}` : '/notes', {
        method: selected ? 'PATCH' : 'POST',
        body: JSON.stringify({
          subject_id: doc.subject_id,
          document_id: id,
          page_number: number,
          title: title.trim(),
          body_md: body,
        }),
      });
      setSelected(n.id);
      setDirty(false);
      setSaved(tr('Сохранено'));
      void loadNotes();
    } catch (e) {
      setSaved(tr('Не сохранено'));
      setError((e as Error).message);
    } finally {
      saving.current = false;
    }
  }
  // Existing notes autosave; a new note is created explicitly to avoid duplicate drafts.
  useEffect(() => {
    if (!dirty || !selected) return;
    const timer = setTimeout(() => void saveNote(), 1000);
    return () => clearTimeout(timer);
  }, [title, body, dirty, selected]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  function go(page: number) {
    if (dirty && !confirm(tr('Есть несохранённая заметка. Перейти на другую страницу?'))) return;
    setParams({ page: String(page) });
    setSelected('');
    setTitle('');
    setBody('');
    setDirty(false);
  }
  async function retry() {
    try {
      await api(`/documents/${id}/reindex`, { method: 'POST' });
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <>
      <Link to={doc ? `/courses/${doc.subject_id}` : '/courses'}>{tr('← К предмету')}</Link>
      <h1>{doc?.filename_original || tr('Лекция')}</h1>
      {doc && (
        <div className="practice-row">
          <Link className="btn" to={`/quizzes?document=${doc.id}&page=${number}`}>
            {tr('Тест по лекции')}
          </Link>
          <Link className="btn" to={`/flashcards?document=${doc.id}&page=${number}`}>
            {tr('Карточки по лекции')}
          </Link>
          <Link className="btn" to={`/tutor?document=${doc.id}`}>
            {tr('Спросить о лекции · AI Tutor')}
          </Link>
        </div>
      )}
      {error && (
        <ErrorMessage
          message={error}
          retry={() => {
            setError('');
            void refresh();
          }}
        />
      )}
      <div className="toolbar">
        <button className="btn" disabled={number <= 1} onClick={() => go(number - 1)}>
          {tr('Назад')}
        </button>
        <label>
          {tr('Страница')}{' '}
          <input
            aria-label={tr('Номер страницы')}
            type="number"
            min={1}
            max={doc?.pages_count || 1}
            value={number}
            onChange={(e) => {
              const n = Number(e.target.value);
              if (n >= 1 && n <= (doc?.pages_count || 1)) go(n);
            }}
            style={{ width: 80 }}
          />
        </label>
        <span>
          {tr('из')} {doc?.pages_count || '…'}
        </span>
        <button
          className="btn"
          disabled={number >= (doc?.pages_count || 1)}
          onClick={() => go(number + 1)}
        >
          {tr('Вперёд')}
        </button>
        <select
          aria-label={tr('Масштаб')}
          value={zoom}
          onChange={(e) => setZoom(Number(e.target.value))}
        >
          {[0.5, 0.75, 1, 1.25, 1.5, 2].map((z) => (
            <option key={z} value={z}>
              {z * 100}%
            </option>
          ))}
        </select>
        <button
          className="btn"
          disabled={doc?.status === 'queued' || doc?.status === 'extracting'}
          onClick={() => void retry()}
        >
          {tr('Повторить индексирование')}
        </button>
      </div>
      <div className="reader-grid">
        <section className="panel pdf-canvas" aria-label={tr('PDF страница {}', number)}>
          {!rendered && <p role="status">{tr('Открываем страницу…')}</p>}
          <canvas
            ref={canvas}
            aria-label={tr('Оригинал страницы {}', number)}
            data-rendered={rendered}
          />
        </section>
        <aside>
          <div className="segmented reader-tabs" role="tablist" aria-label={tr('Режим чтения')}>
            <button
              role="tab"
              aria-selected={tab === 'explain'}
              className={tab === 'explain' ? 'selected' : ''}
              onClick={() => setTab('explain')}
            >
              {tr('Объяснение')}
            </button>
            <button
              role="tab"
              aria-selected={tab === 'notes'}
              className={tab === 'notes' ? 'selected' : ''}
              onClick={() => setTab('notes')}
            >
              {tr('Текст и заметки')}
            </button>
          </div>
          {doc && (
            <div hidden={tab !== 'explain'}>
              <ExplainPanel
                key={doc.id}
                documentId={doc.id}
                page={number}
                pagesCount={doc.pages_count}
              />
            </div>
          )}
          <section className="panel" hidden={tab !== 'notes'}>
            <h2>{tr('Текст и поиск')}</h2>
            <input
              aria-label={tr('Поиск в PDF')}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={tr('Найти в лекции…')}
            />
            {query && (
              <ul>
                {pages
                  .filter((p) => p.text.toLocaleLowerCase().includes(query.toLocaleLowerCase()))
                  .map((p) => (
                    <li key={p.page_number}>
                      <button className="btn" onClick={() => go(p.page_number)}>
                        {tr('Страница')} {p.page_number}
                      </button>
                    </li>
                  ))}
              </ul>
            )}
            {doc?.error_message && <p className="notice">{doc.error_message}</p>}
            {current?.has_images && (
              <p className="notice">
                {tr(
                  'Страница может содержать схему или изображение. Извлечённый текст не описывает схему полностью.',
                )}
              </p>
            )}
            {current && (
              <>
                <p className="muted">
                  {tr('Качество:')} {current.quality_status} · OCR: {current.ocr_status}
                </p>
                <label>
                  <input
                    type="checkbox"
                    checked={!!current.studied_at}
                    onChange={async (e) => {
                      const studied = e.target.checked;
                      setPages((values) =>
                        values.map((p) =>
                          p.page_number === number
                            ? { ...p, studied_at: studied ? new Date().toISOString() : null }
                            : p,
                        ),
                      );
                      try {
                        await api(`/documents/${id}/pages/${number}`, {
                          method: 'PATCH',
                          body: JSON.stringify({ studied }),
                        });
                        void refresh();
                      } catch (err) {
                        setError((err as Error).message);
                      }
                    }}
                  />{' '}
                  {tr('Изучено')}
                </label>
                <details>
                  <summary>{tr('Извлечённый текст')}</summary>
                  <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                    {current.text ||
                      tr(
                        'Читаемый текст не найден. Установите Tesseract и повторите индексирование.',
                      )}
                  </pre>
                </details>
              </>
            )}
            <h2>{tr('Заметки')}</h2>
            <input
              aria-label={tr('Поиск заметок')}
              value={noteQuery}
              onChange={(e) => setNoteQuery(e.target.value)}
            />
            <ul>
              {notes
                .filter((n) =>
                  (n.title + ' ' + n.body_md).toLowerCase().includes(noteQuery.toLowerCase()),
                )
                .map((n) => (
                  <li key={n.id}>
                    <button
                      className="btn"
                      onClick={() => {
                        if (dirty && !confirm(tr('Отбросить несохранённые изменения?'))) return;
                        if (n.page_number) setParams({ page: String(n.page_number) });
                        setSelected(n.id);
                        setTitle(n.title);
                        setBody(n.body_md);
                        setDirty(false);
                      }}
                    >
                      {n.title} {tr('· стр.')} {n.page_number}
                    </button>
                  </li>
                ))}
            </ul>
            <button
              className="btn"
              onClick={() => {
                if (dirty && !confirm(tr('Отбросить изменения?'))) return;
                setSelected('');
                setTitle('');
                setBody('');
                setDirty(false);
              }}
            >
              {tr('Новая заметка')}
            </button>
            <div className="form">
              <label>
                {tr('Заголовок заметки')}
                <input
                  value={title}
                  maxLength={200}
                  onChange={(e) => {
                    setTitle(e.target.value);
                    setDirty(true);
                  }}
                />
              </label>
              <label>
                Markdown
                <textarea
                  aria-label="Markdown"
                  rows={6}
                  maxLength={100000}
                  value={body}
                  onChange={(e) => {
                    setBody(e.target.value);
                    setDirty(true);
                  }}
                />
              </label>
              <button
                className="btn primary"
                disabled={!title.trim()}
                onClick={() => void saveNote()}
              >
                {tr('Сохранить заметку')}
              </button>
              <span role="status">{saved}</span>
              {selected && (
                <button
                  className="btn danger"
                  onClick={async () => {
                    if (!confirm(tr('Удалить заметку?'))) return;
                    try {
                      await api(`/notes/${selected}?confirm=true`, { method: 'DELETE' });
                      setSelected('');
                      setTitle('');
                      setBody('');
                      setDirty(false);
                      void loadNotes();
                    } catch (e) {
                      setError((e as Error).message);
                    }
                  }}
                >
                  {tr('Удалить заметку')}
                </button>
              )}
            </div>
            <p className="muted">{tr('Предпросмотр Markdown:')}</p>
            <div className="note-preview">
              <ReactMarkdown skipHtml disallowedElements={['img']}>
                {body}
              </ReactMarkdown>
            </div>
          </section>
        </aside>
      </div>
    </>
  );
}
