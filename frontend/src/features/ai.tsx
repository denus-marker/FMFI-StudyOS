import { t as tr, locale } from '../i18n';
import { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../lib/api/client';
import { useLoad } from '../lib/useLoad';
import { ErrorMessage, Loading } from '../components/Feedback';

export type Citation = {
  chunk_id: string;
  document_id: string;
  filename: string;
  page: number;
  excerpt: string;
  quote?: string;
  source_deleted: boolean;
};
export type Preferences = { language: string; level: string };
export type AISettings = Preferences & { chat_model: string; embed_model: string };
export type AIHealth = {
  available: boolean;
  chat_ready: boolean;
  embed_ready: boolean;
  chat_model: string;
  embed_model: string;
  models: { name: string; remote_host?: string }[];
  message: string;
};
export type Job = {
  id: string;
  status: string;
  progress: number;
  error_message: string | null;
  result_json: {
    explanation_id?: string;
    warnings?: string[];
    received_characters?: number;
  } | null;
};
export type Explanation = {
  id: string;
  document_id: string | null;
  document_name: string;
  page_from: number;
  page_to: number;
  language: string;
  level: string;
  model: string;
  content: string;
  source_refs_json: Citation[];
  insufficient_evidence: boolean;
  created_at: string;
};
const terminal = new Set(['complete', 'failed', 'cancelled', 'interrupted']);

export function Answer({ content, citations }: { content: string; citations: Citation[] }) {
  return (
    <div className="ai-answer">
      <ReactMarkdown
        skipHtml
        disallowedElements={['img']}
        components={{ a: ({ children }) => <span>{children}</span> }}
      >
        {content}
      </ReactMarkdown>
      {citations.length > 0 && (
        <ul className="source-list" aria-label={tr('Источники')}>
          {citations.map((source) => (
            <li key={source.chunk_id}>
              {source.source_deleted ? (
                <span>
                  {source.filename} {tr('· стр.')} {source.page} {tr('— источник удалён')}
                </span>
              ) : (
                <Link to={`/documents/${source.document_id}?page=${source.page}`}>
                  {source.filename} {tr('· стр.')} {source.page}
                </Link>
              )}
              {source.quote && <blockquote>{source.quote}</blockquote>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function PreferenceFields({
  value,
  onChange,
}: {
  value: Preferences;
  onChange: (value: Preferences) => void;
}) {
  return (
    <div className="toolbar ai-preferences">
      <label>
        {tr('Язык объяснения')}
        <select
          value={value.language}
          aria-label={tr('Язык объяснения')}
          onChange={(e) => onChange({ ...value, language: e.target.value })}
        >
          <option value="sk">Slovenčina</option>
          <option value="uk">{tr('Українська')}</option>
          <option value="ru">{tr('Русский')}</option>
          <option value="en">English</option>
        </select>
      </label>
      <label>
        {tr('Уровень объяснения')}
        <select
          aria-label={tr('Уровень объяснения')}
          value={value.level}
          onChange={(e) => onChange({ ...value, level: e.target.value })}
        >
          <option value="simple">{tr('Простой')}</option>
          <option value="exam">{tr('Обычный · к экзамену')}</option>
          <option value="detailed">{tr('Подробный')}</option>
        </select>
      </label>
    </div>
  );
}

export function AIAvailability() {
  const health = useLoad(() => api<AIHealth>('/health/ai'));
  return (
    <div className="ai-availability">
      {health.loading ? (
        <span role="status">{tr('Проверяем Ollama…')}</span>
      ) : health.error ? (
        <ErrorMessage message={health.error} retry={health.reload} />
      ) : (
        <>
          <p className="muted">
            {health.data?.available
              ? tr('Ollama доступна · {}', health.data.chat_model)
              : tr('Ollama недоступна. PDF и поиск по словам работают.')}
            {health.data?.available &&
              (!health.data.chat_ready || !health.data.embed_ready) &&
              tr(' Нужные локальные модели не установлены.')}
          </p>
          {(!health.data?.chat_ready || !health.data?.embed_ready) && (
            <Link to="/settings">{tr('Настроить Ollama и модели')}</Link>
          )}
        </>
      )}
      <button className="btn subtle" onClick={health.reload}>
        {tr('Проверить Ollama')}
      </button>
    </div>
  );
}

export function JobStatus({
  id,
  onComplete,
  onRetry,
  onSettled,
}: {
  id: string;
  onComplete: (job: Job) => void;
  onRetry: (id: string) => void;
  onSettled?: () => void;
}) {
  const [job, setJob] = useState<Job>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const completed = useRef('');
  const settled = useRef('');
  const settleCallback = useRef(onSettled);
  settleCallback.current = onSettled;
  const callback = useRef(onComplete);
  callback.current = onComplete;
  useEffect(() => {
    if (job && terminal.has(job.status) && settled.current !== job.id) {
      settled.current = job.id;
      settleCallback.current?.();
    }
  }, [job]);
  useEffect(() => {
    let active = true;
    let done = false;
    setJob(undefined);
    setError('');
    const receive = (value: Job) => {
      if (!active) return;
      setJob(value);
      setError('');
      done = terminal.has(value.status);
      if (value.status === 'complete' && completed.current !== value.id) {
        completed.current = value.id;
        callback.current(value);
      }
    };
    async function poll() {
      if (done) return;
      try {
        receive(await api<Job>(`/jobs/${id}`));
      } catch (e) {
        if (active) setError((e as Error).message);
      }
    }
    void poll();
    const timer = setInterval(() => void poll(), 1000);
    const stream =
      typeof EventSource !== 'undefined' ? new EventSource(`/api/v1/jobs/${id}/events`) : undefined;
    const event = (e: MessageEvent) => {
      try {
        const value = JSON.parse(e.data) as Job;
        receive(value);
        if (terminal.has(value.status)) stream?.close();
      } catch {
        stream?.close();
      }
    };
    for (const name of ['progress', 'tokens', 'complete', 'error'])
      stream?.addEventListener(name, event as EventListener);
    if (stream) stream.onerror = () => stream.close(); // polling remains available
    return () => {
      active = false;
      clearInterval(timer);
      stream?.close();
    };
  }, [id]);
  async function action(kind: 'cancel' | 'retry') {
    setBusy(true);
    setError('');
    try {
      if (kind === 'cancel') setJob(await api<Job>(`/jobs/${id}/cancel`, { method: 'POST' }));
      else {
        const result = await api<{ job_id: string }>(`/jobs/${id}/retry`, { method: 'POST' });
        onRetry(result.job_id);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="ai-job" aria-label={tr('Состояние AI-задания')}>
      {error && <ErrorMessage message={error} />}
      {!job ? (
        <Loading />
      ) : (
        <>
          {job.status === 'running' && !!job.result_json?.received_characters && (
            <p className="muted">
              {tr('Получено')} {job.result_json.received_characters}{' '}
              {tr('символов. Ответ появится после проверки источников.')}
            </p>
          )}
          <p role="status">
            {{
              queued: tr('В очереди'),
              running: tr('AI готовит ответ'),
              complete: tr('Готово'),
              cancelled: tr('Отменено'),
              failed: tr('Ошибка AI'),
              interrupted: tr('Прервано перезапуском'),
            }[job.status] || job.status}{' '}
            · {job.progress}%
          </p>
          {job.error_message && <ErrorMessage message={job.error_message} />}
          {!terminal.has(job.status) && (
            <button className="btn" disabled={busy} onClick={() => void action('cancel')}>
              {tr('Отменить генерацию')}
            </button>
          )}
          {['failed', 'cancelled', 'interrupted'].includes(job.status) && (
            <button className="btn" disabled={busy} onClick={() => void action('retry')}>
              {tr('Повторить запрос')}
            </button>
          )}
        </>
      )}
    </div>
  );
}

export function ExplanationResult({ value }: { value: Explanation }) {
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  async function saveNote() {
    setBusy(true);
    setError('');
    try {
      await api(`/explanations/${value.id}/note`, { method: 'POST' });
      setSaved(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function followUp() {
    setBusy(true);
    setError('');
    try {
      const thread = await api<{ id: string }>('/chats', {
        method: 'POST',
        body: JSON.stringify({
          scope_type: 'document',
          scope_id: value.document_id,
          explanation_id: value.id,
          title: tr('Объяснение {}–{}', value.page_from, value.page_to),
        }),
      });
      navigate(`/tutor?thread=${thread.id}&explanation=${value.id}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <article className="explanation-result">
      <h3>
        {value.document_name} {tr('· стр.')} {value.page_from}–{value.page_to}
      </h3>
      <p className="muted">
        {value.language} · {value.level} · {value.model} ·{' '}
        {new Date(value.created_at).toLocaleString(locale, { timeZone: 'Europe/Bratislava' })}
      </p>
      <Answer content={value.content} citations={value.source_refs_json} />
      {error && <ErrorMessage message={error} />}
      <div className="toolbar">
        <button
          className="btn"
          disabled={busy || saved || !value.document_id}
          onClick={() => void saveNote()}
        >
          {saved ? tr('Заметка сохранена') : tr('Сохранить заметку')}
        </button>
        <button
          className="btn"
          disabled={busy || !value.document_id}
          onClick={() => void followUp()}
        >
          {tr('Спросить подробнее')}
        </button>
      </div>
    </article>
  );
}

export function ExplainPanel({
  documentId,
  page,
  pagesCount,
}: {
  documentId: string;
  page: number;
  pagesCount: number;
}) {
  const [prefs, setPrefs] = useState<Preferences>({ language: 'sk', level: 'simple' });
  const [from, setFrom] = useState(page);
  const [to, setTo] = useState(page);
  const [jobId, setJobId] = useState('');
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [warnings, setWarnings] = useState<string[]>([]);
  const history = useLoad(
    () => api<Explanation[]>(`/explanations?document_id=${documentId}`),
    [documentId],
  );
  useEffect(() => {
    setFrom(page);
    setTo(page);
  }, [page]);
  useEffect(() => {
    let active = true;
    api<AISettings>('/ai/settings')
      .then((v) => {
        if (active) setPrefs({ language: v.language, level: v.level });
      })
      .catch(() => {});
    api<Job[]>(`/explanation-jobs?document_id=${documentId}`)
      .then((jobs) => {
        if (active && jobs[0]) {
          if (jobs[0].status !== 'complete') setJobId(jobs[0].id);
          setGenerating(['queued', 'running'].includes(jobs[0].status));
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [documentId]);
  const valid =
    Number.isInteger(from) &&
    Number.isInteger(to) &&
    from >= 1 &&
    to >= from &&
    to - from < 10 &&
    to <= pagesCount;
  async function explain() {
    if (!valid || busy || generating) return;
    setBusy(true);
    setError('');
    setWarnings([]);
    try {
      const result = await api<{ job_id: string }>('/explanations', {
        method: 'POST',
        body: JSON.stringify({ document_id: documentId, page_from: from, page_to: to, ...prefs }),
      });
      setJobId(result.job_id);
      setGenerating(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel" aria-label={tr('Объяснение PDF')}>
      <h2>Explain Slide</h2>
      <AIAvailability />
      <PreferenceFields value={prefs} onChange={setPrefs} />
      <div className="toolbar">
        <label>
          {tr('С страницы')}
          <input
            type="number"
            min={1}
            max={pagesCount}
            value={from}
            onChange={(e) => setFrom(Number(e.target.value))}
          />
        </label>
        <label>
          {tr('По страницу')}
          <input
            type="number"
            min={from}
            max={Math.min(from + 9, pagesCount)}
            value={to}
            onChange={(e) => setTo(Number(e.target.value))}
          />
        </label>
        <button
          className="btn primary"
          disabled={busy || generating || !valid}
          onClick={() => void explain()}
        >
          {tr('Explain · Объяснить')}
        </button>
      </div>
      <p className="muted">
        {tr(
          'До 10 страниц. AI получает текст выбранных страниц; схемы, таблицы и формулы могут передаваться неполно. Аналогии и примеры — иллюстрации, не цитаты. Проверяйте оригинал.',
        )}
      </p>
      {!valid && <p role="alert">{tr('Выберите от 1 до 10 страниц в пределах PDF.')}</p>}
      {error && <ErrorMessage message={error} />}
      {jobId && (
        <JobStatus
          id={jobId}
          onRetry={(id) => {
            setJobId(id);
            setGenerating(true);
          }}
          onSettled={() => setGenerating(false)}
          onComplete={(job) => {
            history.reload();
            setWarnings(job.result_json?.warnings || []);
          }}
        />
      )}
      {warnings.map((warning) => (
        <p className="notice" key={warning}>
          {warning}
        </p>
      ))}
      <h3>{tr('История объяснений')}</h3>
      {history.loading ? (
        <Loading />
      ) : history.error ? (
        <ErrorMessage message={history.error} retry={history.reload} />
      ) : history.data?.length ? (
        history.data.map((item) => <ExplanationResult key={item.id} value={item} />)
      ) : (
        <p className="muted">{tr('Выбери страницу и нажми Explain.')}</p>
      )}
    </section>
  );
}
