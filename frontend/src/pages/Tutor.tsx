import { t as tr } from '../i18n';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../lib/api/client';
import type { Subject } from '../lib/api/types';
import type { Doc } from '../features/library';
import { useLoad } from '../lib/useLoad';
import { ErrorMessage, Loading } from '../components/Feedback';
import {
  AIAvailability,
  Answer,
  ExplanationResult,
  JobStatus,
  PreferenceFields,
  type AISettings,
  type Citation,
  type Explanation,
  type Job,
  type Preferences,
} from '../features/ai';

type Thread = { id: string; title: string; scope_type: string; scope_id: string | null };
type Message = { id: string; role: string; content: string; citations_json: Citation[] };

export function Tutor() {
  const [params, setParams] = useSearchParams();
  const threadId = params.get('thread') || '';
  const [subjectId, setSubjectId] = useState('');
  const [documentId, setDocumentId] = useState(params.get('document') || '');
  const [question, setQuestion] = useState('');
  const [prefs, setPrefs] = useState<Preferences>({ language: 'sk', level: 'simple' });
  const [jobId, setJobId] = useState('');
  const [generating, setGenerating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [results, setResults] = useState<Citation[]>([]);
  const [searched, setSearched] = useState(false);
  const threads = useLoad(() => api<Thread[]>('/chats'));
  const sources = useLoad(async () => {
    const [active, archived, documents] = await Promise.all([
      api<Subject[]>('/subjects'),
      api<Subject[]>('/subjects?archived=true'),
      api<Doc[]>('/documents'),
    ]);
    return { subjects: [...active, ...archived], documents };
  });
  const messages = useLoad(
    () => (threadId ? api<Message[]>(`/chats/${threadId}/messages`) : Promise.resolve([])),
    [threadId],
  );
  const explanations = useLoad(() => api<Explanation[]>('/explanations'));
  const thread = threads.data?.find((item) => item.id === threadId);
  const scope = thread
    ? { scope_type: thread.scope_type, scope_id: thread.scope_id }
    : documentId
      ? { scope_type: 'document', scope_id: documentId }
      : subjectId
        ? { scope_type: 'subject', scope_id: subjectId }
        : { scope_type: 'all', scope_id: null };
  useEffect(() => {
    let active = true;
    api<AISettings>('/ai/settings')
      .then((value) => {
        if (active) setPrefs({ language: value.language, level: value.level });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    let active = true;
    setJobId('');
    setGenerating(false);
    setError('');
    setResults([]);
    setSearched(false);
    if (threadId)
      api<Job[]>(`/chats/${threadId}/jobs`)
        .then((jobs) => {
          if (!active || !jobs[0]) return;
          if (jobs[0].status !== 'complete') setJobId(jobs[0].id);
          setGenerating(['queued', 'running'].includes(jobs[0].status));
        })
        .catch((e) => {
          if (active) setError(e.message);
        });
    return () => {
      active = false;
    };
  }, [threadId]);
  async function send() {
    if (!question.trim() || busy || generating) return;
    setBusy(true);
    setError('');
    try {
      let id = threadId;
      if (!id) {
        const created = await api<Thread>('/chats', {
          method: 'POST',
          body: JSON.stringify(scope),
        });
        id = created.id;
        setParams({ thread: id });
        threads.reload();
      }
      const result = await api<{ job_id: string }>(`/chats/${id}/messages`, {
        method: 'POST',
        body: JSON.stringify({ content: question, ...prefs }),
      });
      setQuestion('');
      setJobId(result.job_id);
      setGenerating(true);
      messages.reload();
      threads.reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function search() {
    setBusy(true);
    setError('');
    const query = new URLSearchParams({ q: question, scope_type: scope.scope_type });
    if (scope.scope_id) query.set('scope_id', scope.scope_id);
    try {
      setResults(await api<Citation[]>(`/search?${query}`));
      setSearched(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const selectedDoc = sources.data?.documents.find(
    (doc) => doc.id === (thread?.scope_type === 'document' ? thread.scope_id : documentId),
  );
  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow">{tr('УЧИМСЯ С ПОНИМАНИЕМ')}</div>
          <h1>AI Tutor</h1>
          <p className="page-subtitle">{tr('Вопросы по лекциям с проверяемыми источниками.')}</p>
        </div>
        <button
          className="btn"
          onClick={() => {
            setParams({});
            setQuestion('');
          }}
        >
          {tr('Новый диалог')}
        </button>
      </div>
      <AIAvailability />
      <section className="panel">
        <div className="toolbar tutor-scope">
          <label>
            {tr('Предмет Tutor')}
            <select
              aria-label={tr('Предмет Tutor')}
              disabled={!!threadId}
              value={
                thread
                  ? thread.scope_type === 'subject'
                    ? thread.scope_id || ''
                    : selectedDoc?.subject_id || ''
                  : subjectId
              }
              onChange={(e) => {
                setSubjectId(e.target.value);
                setDocumentId('');
                setResults([]);
                setSearched(false);
              }}
            >
              <option value="">{tr('Все предметы')}</option>
              {sources.data?.subjects.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                  {item.archived_at ? tr(' (архив)') : ''}
                </option>
              ))}
            </select>
          </label>
          <label>
            {tr('Лекция Tutor')}
            <select
              aria-label={tr('Лекция Tutor')}
              disabled={!!threadId}
              value={
                thread
                  ? thread.scope_type === 'document'
                    ? thread.scope_id || ''
                    : ''
                  : documentId
              }
              onChange={(e) => {
                setDocumentId(e.target.value);
                setResults([]);
                setSearched(false);
              }}
            >
              <option value="">{tr('Все лекции выбранной области')}</option>
              {sources.data?.documents
                .filter((doc) => !subjectId || doc.subject_id === subjectId)
                .map((doc) => (
                  <option key={doc.id} value={doc.id}>
                    {doc.filename_original}
                  </option>
                ))}
            </select>
          </label>
        </div>
        {threadId && (
          <p className="muted">
            {tr(
              'Область диалога сохранена. Для смены предмета или лекции нажми «Новый диалог»; прежняя история останется.',
            )}
          </p>
        )}
        {sources.loading && <Loading />}
        {sources.error && <ErrorMessage message={sources.error} retry={sources.reload} />}
        {selectedDoc && <IndexControl key={selectedDoc.id} documentId={selectedDoc.id} />}
        <PreferenceFields value={prefs} onChange={setPrefs} />
        <label className="chat-history">
          {tr('История диалогов')}
          <select
            aria-label={tr('История диалогов')}
            value={threadId}
            onChange={(e) => setParams(e.target.value ? { thread: e.target.value } : {})}
          >
            <option value="">{tr('Новый диалог')}</option>
            {threads.data?.map((item) => (
              <option key={item.id} value={item.id}>
                {item.title}
              </option>
            ))}
          </select>
        </label>
        {threads.error && <ErrorMessage message={threads.error} retry={threads.reload} />}
        <section className="chat-messages" aria-label={tr('Диалог Tutor')} aria-live="polite">
          {messages.loading ? (
            <Loading />
          ) : messages.error ? (
            <ErrorMessage message={messages.error} retry={messages.reload} />
          ) : (
            messages.data?.map((message) => (
              <article className={`chat-message ${message.role}`} key={message.id}>
                <h3>{message.role === 'user' ? tr('Ты') : 'Tutor'}</h3>
                <Answer content={message.content} citations={message.citations_json} />
              </article>
            ))
          )}
          {!threadId && (
            <p className="muted">
              {tr('Выбери учебные материалы и задай вопрос. Без Ollama доступен поиск по словам.')}
            </p>
          )}
        </section>
        {error && <ErrorMessage message={error} />}
        {jobId && (
          <JobStatus
            key={jobId}
            id={jobId}
            onRetry={(id) => {
              setJobId(id);
              setGenerating(true);
            }}
            onComplete={() => {
              setGenerating(false);
              messages.reload();
              threads.reload();
            }}
            onSettled={() => setGenerating(false)}
          />
        )}
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <label>
            {tr('Вопрос по лекции')}
            <textarea
              value={question}
              maxLength={4000}
              rows={3}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder={tr('Например: что такое STP и зачем он нужен?')}
            />
          </label>
          <div className="toolbar">
            <button className="btn primary" disabled={busy || generating || !question.trim()}>
              {tr('Спросить Tutor')}
            </button>
            <button
              type="button"
              className="btn"
              disabled={busy || !question.trim()}
              onClick={() => void search()}
            >
              {tr('Поиск по словам')}
            </button>
          </div>
        </form>
        {searched && (
          <section aria-label={tr('Результаты поиска по словам')}>
            <h3>
              {tr('Найдено:')} {results.length}
            </h3>
            {results.map((ref) => (
              <Answer key={ref.chunk_id} content={ref.excerpt} citations={[ref]} />
            ))}
          </section>
        )}
      </section>
      <details className="panel">
        <summary>{tr('История объяснений слайдов')}</summary>
        {explanations.loading ? (
          <Loading />
        ) : explanations.error ? (
          <ErrorMessage message={explanations.error} retry={explanations.reload} />
        ) : explanations.data?.length ? (
          explanations.data.map((item) => <ExplanationResult key={item.id} value={item} />)
        ) : (
          <p className="muted">{tr('Открой PDF и нажми Explain.')}</p>
        )}
      </details>
    </>
  );
}

function IndexControl({ documentId }: { documentId: string }) {
  const status = useLoad(
    () =>
      api<{ chunks: number; embedded: number; job: Job | null }>(`/documents/${documentId}/index`),
    [documentId],
  );
  const [jobId, setJobId] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setJobId(status.data?.job?.id || '');
  }, [status.data]);
  async function index(force = false) {
    if (force && !confirm(tr('Пересоздать embeddings этой лекции? Это может занять время.')))
      return;
    setBusy(true);
    setError('');
    try {
      const result = await api<{ job_id: string }>(
        `/documents/${documentId}/index${force ? '?force=true' : ''}`,
        {
          method: 'POST',
        },
      );
      setJobId(result.job_id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="index-control">
      <p className="muted">
        {tr('Индекс лекции:')} {status.data?.embedded ?? '…'} / {status.data?.chunks ?? '…'}{' '}
        {tr('фрагментов с embeddings. Неизменившиеся фрагменты используются повторно.')}
      </p>
      <button className="btn" disabled={busy} onClick={() => void index()}>
        {tr('Индексировать лекцию')}
      </button>
      <button className="btn subtle" disabled={busy} onClick={() => void index(true)}>
        {tr('Пересоздать embeddings')}
      </button>
      {(error || status.error) && (
        <ErrorMessage message={error || status.error} retry={status.reload} />
      )}
      {jobId && <JobStatus id={jobId} onRetry={setJobId} onComplete={status.reload} />}
    </div>
  );
}
