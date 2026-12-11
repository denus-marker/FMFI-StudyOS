import { t as tr, locale } from '../i18n';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { JobStatus, type AISettings } from './ai';
import type { Doc } from './library';
import { api } from '../lib/api/client';
import { useLoad } from '../lib/useLoad';
import { ErrorMessage, Loading } from '../components/Feedback';

export const kinds: Record<string, string> = {
  single_choice: tr('Один вариант'),
  multiple_choice: tr('Несколько вариантов'),
  short_answer: tr('Краткий ответ'),
  open_answer: tr('Развёрнутый ответ'),
};
export const date = (value: string) =>
  new Date(value).toLocaleString(locale, {
    timeZone: 'Europe/Bratislava',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
export function Source({ id, page }: { id: string | null; page: number | null }) {
  return id && page ? (
    <Link className="source-link" to={'/documents/' + id + '?page=' + page}>
      {tr('Открыть страницу')} {page} ↗
    </Link>
  ) : page ? (
    <span className="muted">{tr('Источник удалён')}</span>
  ) : null;
}
export function Generator({
  cards = false,
  done,
  subject,
}: {
  cards?: boolean;
  subject?: string;
  done: () => void;
}) {
  const [search] = useSearchParams();
  const scope = subject ?? search.get('subject');
  const docs = useLoad(
    () => api<Doc[]>('/documents' + (scope ? '?subject_id=' + encodeURIComponent(scope) : '')),
    [scope],
  );
  const prefs = useLoad(() => api<AISettings>('/ai/settings'));
  const [selected, setSelected] = useState(search.get('document') || '');
  const [page, setPage] = useState(Number(search.get('page')) || 1);
  const [end, setEnd] = useState(page);
  const [job, setJob] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const ready = docs.data?.filter((d) => ['ready', 'partial'].includes(d.status)) || [];
  const doc = ready.find((d) => d.id === selected) || ready[0];
  if (docs.loading || prefs.loading) return <Loading />;
  if (docs.error) return <ErrorMessage message={docs.error} retry={docs.reload} />;
  if (!doc)
    return (
      <p className="panel">
        {tr('Для генерации')} <Link to="/library">{tr('добавьте PDF')}</Link> {tr('с текстом.')}
      </p>
    );
  return (
    <section className="panel practice">
      <h2>{cards ? tr('Карточки из PDF') : tr('Новый тест')}</h2>
      <form
        className="form"
        onSubmit={async (e) => {
          e.preventDefault();
          const data = Object.fromEntries(new FormData(e.currentTarget));
          setError('');
          setBusy(true);
          setJob('');
          try {
            const result = await api<{ job_id: string }>(
              cards ? '/flashcards/generate' : '/quizzes/generate',
              {
                method: 'POST',
                body: JSON.stringify({
                  ...data,
                  count: Number(data.count),
                  document_id: doc.id,
                  page_from: page,
                  page_to: end,
                }),
              },
            );
            setJob(result.job_id);
          } catch (e) {
            setError((e as Error).message);
            setBusy(false);
          }
        }}
      >
        <label>
          {tr('Лекция')}
          <select
            value={doc.id}
            onChange={(e) => {
              setSelected(e.target.value);
              setPage(1);
              setEnd(1);
            }}
          >
            {ready.map((d) => (
              <option key={d.id} value={d.id}>
                {d.filename_original} · {d.pages_count} {tr('стр.')}
              </option>
            ))}
          </select>
        </label>
        <div className="practice-grid">
          <label>
            {tr('Со страницы')}
            <input
              type="number"
              required
              min={1}
              max={doc.pages_count}
              value={page || ''}
              onChange={(e) => {
                const n = Number(e.target.value);
                setPage(n);
                setEnd(Math.min(n + 29, Math.max(end, n)));
              }}
            />
          </label>
          <label>
            {tr('По страницу')}
            <input
              type="number"
              required
              min={page}
              max={Math.min(doc.pages_count, page + 29)}
              value={end || ''}
              onChange={(e) => setEnd(Number(e.target.value))}
            />
          </label>
          <label>
            {tr('Количество')}
            <select name="count">
              {[5, 10, 15].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
          <label>
            {tr('Язык')}
            <select name="language" defaultValue={prefs.data?.language || 'sk'}>
              {['sk', 'uk', 'en', 'ru'].map((l) => (
                <option key={l} value={l}>
                  {l.toUpperCase()}
                </option>
              ))}
            </select>
          </label>
          {!cards && (
            <>
              <label>
                {tr('Тип вопросов')}
                <select name="kind">
                  {Object.entries(kinds).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {tr('Сложность')}
                <select name="difficulty" defaultValue="medium">
                  <option value="easy">{tr('Легко')}</option>
                  <option value="medium">{tr('Средне')}</option>
                  <option value="hard">{tr('Сложно')}</option>
                </select>
              </label>
            </>
          )}
        </div>
        <div className="practice-row">
          <button className="btn primary" disabled={busy}>
            {tr('Создать из PDF')}
          </button>
          <small className="muted">
            {tr('Локальная модель · до 30 страниц за раз. Длинные страницы сокращаются.')}
          </small>
        </div>
      </form>
      {error && <ErrorMessage message={error} />}
      {job && (
        <JobStatus
          key={job}
          id={job}
          onRetry={(id) => {
            setBusy(true);
            setJob(id);
          }}
          onComplete={() => {
            setBusy(false);
            setJob('');
            done();
          }}
          onSettled={() => setBusy(false)}
        />
      )}
    </section>
  );
}
