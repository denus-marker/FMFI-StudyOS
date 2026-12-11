import { t as tr } from '../i18n';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../lib/api/client';
import { useMinuteTick } from '../lib/useMinuteTick';
import { useLoad } from '../lib/useLoad';
import { Generator, Source, date } from '../features/Practice';
import type { Doc } from '../features/library';
import type { Subject } from '../lib/api/types';
import { ErrorMessage, Loading } from '../components/Feedback';

type Card = {
  id: string;
  subject_id: string;
  front: string;
  back: string;
  document_id: string | null;
  page: number | null;
  tags: string[];
  quote: string | null;
  next_due_at: string;
};
type Review = { rating: string; due_at: string; created_at: string };
function History({ id }: { id: string }) {
  const history = useLoad(() => api<Review[]>('/flashcards/' + id + '/reviews'), [id]);
  return (
    <div>
      {history.error ||
        (!history.data?.length
          ? tr('Пока нет повторений')
          : history.data.map((r) => (
              <p key={r.created_at}>
                {date(r.created_at)} · {r.rating}
              </p>
            )))}
    </div>
  );
}
function Editor({
  card,
  subjects,
  save,
  cancel,
  busy,
}: {
  card: Partial<Card>;
  subjects: Subject[];
  save: (data: object) => void;
  cancel: () => void;
  busy: boolean;
}) {
  const [subject, setSubject] = useState(card.subject_id || subjects[0]?.id);
  const docs = useLoad(() => api<Doc[]>('/documents?subject_id=' + subject), [subject]);
  const [doc, setDoc] = useState(card.document_id || '');
  return (
    <form
      className="panel form"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        save({
          subject_id: subject,
          front: f.get('front'),
          back: f.get('back'),
          document_id: doc || null,
          page: doc ? Number(f.get('page')) : null,
          tags: String(f.get('tags'))
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean),
        });
      }}
    >
      <h2>{card.id ? tr('Изменить карточку') : tr('Новая карточка')}</h2>
      <div className="practice-grid">
        <label>
          {tr('Предмет')}
          <select
            required
            value={subject}
            onChange={(e) => {
              setSubject(e.target.value);
              setDoc('');
            }}
          >
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          {tr('Источник')}
          <select value={doc} onChange={(e) => setDoc(e.target.value)}>
            <option value="">{tr('Без источника')}</option>
            {docs.data?.map((d) => (
              <option value={d.id} key={d.id}>
                {d.filename_original}
              </option>
            ))}
          </select>
        </label>
        {doc && (
          <label>
            {tr('Страница')}
            <input
              name="page"
              type="number"
              defaultValue={card.page || 1}
              min={1}
              max={docs.data?.find((d) => d.id === doc)?.pages_count}
              required
            />
          </label>
        )}
      </div>
      <label>
        {tr('Вопрос')}
        <textarea name="front" rows={2} defaultValue={card.front} maxLength={2000} required />
      </label>
      <label>
        {tr('Ответ')}
        <textarea name="back" rows={3} defaultValue={card.back} maxLength={2000} required />
      </label>
      <label>
        {tr('Метки через запятую')}
        <input name="tags" defaultValue={card.tags?.join(', ')} />
      </label>
      <div className="practice-row">
        <button className="btn primary" disabled={busy}>
          {tr('Сохранить карточку')}
        </button>
        <button type="button" className="btn" onClick={cancel}>
          {tr('Отмена')}
        </button>
      </div>
    </form>
  );
}

export function Cards() {
  const tick = useMinuteTick();
  const [params] = useSearchParams();
  const [subject, filter] = useState(params.get('subject') || '');
  const [edit, setEdit] = useState<Partial<Card> | null>(null);
  const [shown, show] = useState('');
  const [history, setHistory] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const subjects = useLoad(() => api<Subject[]>('/subjects'));
  const deck = useLoad(
    () => api<Card[]>('/flashcards' + (subject ? '?subject_id=' + subject : '')),
    [subject, tick],
  );
  const queue = useLoad(
    () => api<Card[]>('/flashcards/due' + (subject ? '?subject_id=' + subject : '')),
    [subject, tick],
  );
  const c = queue.data?.[0];
  function reload() {
    deck.reload();
    queue.reload();
    show('');
    setHistory('');
  }
  async function change(path: string, method: string, body?: object) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const r = await api<Review>('/flashcards' + path, { method, body: JSON.stringify(body) });
      if (r?.due_at) setMessage(tr('Следующее повторение · ') + date(r.due_at));
      setEdit(null);
      reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="practice">
      <div className="eyebrow">{tr('ИНТЕРВАЛЬНОЕ ПОВТОРЕНИЕ')}</div>
      <div className="section-heading">
        <h1>{tr('Карточки')}</h1>
        <button
          className="btn primary"
          disabled={!subjects.data?.length}
          onClick={() => {
            setEdit({ subject_id: subject });
            window.scrollTo(0, 0);
          }}
        >
          {tr('Новая карточка')}
        </button>
      </div>
      {(error || deck.error || queue.error || subjects.error) && (
        <ErrorMessage message={error || deck.error || queue.error || subjects.error} />
      )}
      {subjects.data?.length === 0 && (
        <p className="panel">
          <Link to="/courses">{tr('Создайте предмет')}</Link>
          {tr(', чтобы добавить карточки.')}
        </p>
      )}
      {edit && subjects.data && (
        <Editor
          key={edit.id || 'new'}
          subjects={subjects.data}
          busy={busy}
          card={edit}
          cancel={() => setEdit(null)}
          save={(body) => change(edit.id ? '/' + edit.id : '', edit.id ? 'PUT' : 'POST', body)}
        />
      )}
      <div className="toolbar">
        <select
          aria-label={tr('Фильтр по предмету')}
          value={subject}
          onChange={(e) => filter(e.target.value)}
        >
          <option value="">{tr('Все предметы')}</option>
          {subjects.data?.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <span>
          {tr('К повторению ·')} {queue.data?.length || 0}
        </span>
      </div>
      {message && (
        <p role="status" className="notice">
          {message}
        </p>
      )}
      {queue.loading && !queue.data ? (
        <Loading />
      ) : c ? (
        <section className="panel recall">
          <div className="eyebrow">{subjects.data?.find((s) => s.id === c.subject_id)?.name}</div>
          <h2>{c.front}</h2>
          {shown === c.id ? (
            <>
              <p>{c.back}</p>
              {c.quote && <blockquote>{c.quote}</blockquote>}
              <Source id={c.document_id} page={c.page} />
              <div className="practice-row">
                {['Again', 'Hard', 'Good', 'Easy'].map((rating) => (
                  <button
                    key={rating}
                    className={'btn ' + (rating === 'Good' ? 'primary' : '')}
                    disabled={busy || queue.loading}
                    onClick={() => change('/' + c.id + '/reviews', 'POST', { rating })}
                  >
                    {rating}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <button className="btn primary" onClick={() => show(c.id)}>
              {tr('Показать ответ')}
            </button>
          )}
        </section>
      ) : (
        <p className="panel">{tr('Сейчас нет карточек к повторению.')}</p>
      )}
      <Generator
        subject={subject}
        cards
        done={() => {
          reload();
          setMessage(tr('Карточки добавлены.'));
        }}
      />
      <section className="panel">
        <h2>
          {tr('Все карточки ·')} {deck.data?.length || 0}
        </h2>
        {deck.data?.map((item) => (
          <div className="study-item" key={item.id}>
            <div>
              <strong>{item.front}</strong>
              <p>{item.tags.join(' · ')}</p>
              <small className="muted">{date(item.next_due_at)}</small>
              <br />
              <Source id={item.document_id} page={item.page} />
            </div>
            <div className="practice-row">
              <button
                className="btn"
                onClick={() => setHistory(history === item.id ? '' : item.id)}
              >
                {tr('История')}
              </button>
              <button
                className="btn"
                onClick={() => {
                  setEdit(item);
                  window.scrollTo(0, 0);
                }}
              >
                {tr('Изменить')}
              </button>
              <button
                className="btn danger"
                onClick={() =>
                  confirm(tr('Удалить карточку вместе с историей?')) &&
                  change('/' + item.id + '?confirm=true', 'DELETE')
                }
              >
                {tr('Удалить')}
              </button>
            </div>
            {history === item.id && <History id={item.id} />}
          </div>
        ))}
      </section>
    </div>
  );
}
