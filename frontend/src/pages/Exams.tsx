import { t as tr } from '../i18n';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../lib/api/client';
import { useLoad } from '../lib/useLoad';
import { ErrorMessage, Loading } from '../components/Feedback';
import { Generator, Source, date, kinds } from '../features/Practice';

type Quiz = {
  id: string;
  title: string;
  kind: string;
  subject_id: string;
  document_id: string | null;
  count: number;
  language: string;
  difficulty: string;
};
type Question = { index: number; question: string; kind: string; options: string[] };
type Answer = string | number[];
type Result = Question & {
  id: string;
  score: number;
  ai_score: number | null;
  manual: boolean;
  answer: Answer;
  correct: number[];
  feedback: string;
  rubric: string;
  sample_sk: string;
  concept: string;
  quote: string;
  page: number;
  missing: string[];
};
type Attempt = Quiz & {
  quiz_id: string;
  submitted_at: string | null;
  score: number | null;
  questions: Question[];
  results: Result[];
};
export function Exams() {
  const [params, setParams] = useSearchParams();
  const key = params.get('attempt');
  const scope = params.get('subject');
  const visible = (item: Quiz) => !scope || item.subject_id === scope;
  const sets = useLoad(() => api<Quiz[]>('/quizzes'), [key]);
  const attempts = useLoad(() => api<Attempt[]>('/attempts'), [key]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const current = attempts.data?.find((a) => a.id === key);
  async function action(path: string, data: unknown = {}, method = 'POST') {
    setBusy(true);
    setError('');
    try {
      const a = await api<Attempt>(path, { method, body: JSON.stringify(data) });
      setParams({ attempt: a.id });
      attempts.reload();
      window.scrollTo(0, 0);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const start = (id: string, data = {}) => action('/quizzes/' + id + '/attempts', data);
  return (
    <div className="practice">
      <div className="eyebrow">{tr('ПРОВЕРКА ЗНАНИЙ')}</div>
      <div className="section-heading">
        <h1>{tr('Экзамены')}</h1>
        {(key || scope) && (
          <button
            className="btn"
            onClick={() => {
              setParams({});
              setError('');
            }}
          >
            {tr('Все тесты')}
          </button>
        )}
      </div>
      {(error || attempts.error || sets.error) && (
        <ErrorMessage message={error || attempts.error || sets.error} />
      )}
      {!key ? (
        <>
          <Generator done={sets.reload} />
          <section className="panel">
            <h2>{tr('Мои тесты')}</h2>
            {sets.data?.filter(visible).length === 0 && (
              <p className="muted">{tr('Здесь появятся тесты по лекциям.')}</p>
            )}
            {sets.data?.filter(visible).map((q) => (
              <div className="study-item" key={q.id}>
                <div>
                  <strong>{q.title}</strong>
                  <p className="muted">
                    {kinds[q.kind]} · {q.count} ·{' '}
                    {q.difficulty === 'easy'
                      ? tr('Легко')
                      : q.difficulty === 'medium'
                        ? tr('Средне')
                        : tr('Сложно')}{' '}
                    · {q.language.toUpperCase()}
                  </p>
                </div>
                <button disabled={busy} className="btn" onClick={() => start(q.id)}>
                  {tr('Начать')}
                </button>
              </div>
            ))}
          </section>
          <section className="panel">
            <h2>{tr('История попыток')}</h2>
            {!attempts.data?.filter(visible).length && (
              <p className="muted">{tr('Результаты сохраняются на этом устройстве.')}</p>
            )}
            {attempts.data?.filter(visible).map((a) => (
              <div className="study-item" key={a.id}>
                <div>
                  {a.title} · {kinds[a.kind]}
                  <p className="muted">
                    {a.submitted_at ? date(a.submitted_at) : tr('Не завершено')}
                  </p>
                </div>
                <button className="btn" onClick={() => setParams({ attempt: a.id })}>
                  {a.submitted_at ? a.score + tr('% · Разбор') : tr('Открыть')}
                </button>
              </div>
            ))}
          </section>
        </>
      ) : !current ? (
        attempts.loading ? (
          <Loading />
        ) : (
          <p>{tr('Попытка не найдена.')}</p>
        )
      ) : !current.submitted_at ? (
        <Paper
          key={current.id}
          a={current}
          busy={busy}
          submit={(answers) => action('/attempts/' + current.id + '/submit', { answers })}
        />
      ) : (
        <>
          <section className="panel">
            <div className="eyebrow">
              {current.title} · {date(current.submitted_at)}
            </div>
            <h2>
              {tr('Результат ·')} {current.score}%
            </h2>
            <div className="practice-row">
              <button className="btn" disabled={busy} onClick={() => start(current.quiz_id)}>
                {tr('Повторить тест')}
              </button>
              {current.score !== 100 && (
                <button
                  className="btn primary"
                  disabled={busy}
                  onClick={() => start(current.quiz_id, { retry: current.id })}
                >
                  {tr('Повторить ошибки')}
                </button>
              )}
            </div>
          </section>
          {current.results.map((r, i) => (
            <section key={r.id} className="panel">
              <div className="eyebrow">
                {i + 1} · {r.concept} · {r.score}%
              </div>
              <h2>{r.question}</h2>
              <p>
                {tr('Ваш ответ ·')}{' '}
                {typeof r.answer === 'string'
                  ? r.answer
                  : r.answer.map((n) => r.options[n]).join(', ')}
              </p>
              {!!r.correct.length && (
                <p>
                  {tr('Верно ·')} {r.correct.map((n) => r.options[n]).join(', ')}
                </p>
              )}
              <p>{r.feedback}</p>
              {!!r.missing.length && (
                <p>
                  {tr('Повторить ·')} {r.missing.join(', ')}
                </p>
              )}
              <p lang="sk">
                <b>Vzorová odpoveď</b> · {r.sample_sk}
              </p>
              <blockquote>{r.quote}</blockquote>
              <Source id={current.document_id} page={r.page} />
              {r.ai_score !== null && (
                <>
                  <p>
                    {tr('Критерии ·')} {r.rubric}
                  </p>
                  <form
                    className="practice-row"
                    onSubmit={(e) => {
                      e.preventDefault();
                      action(
                        '/attempt-answers/' + r.id + '/grade',
                        {
                          attempt_id: current.id,
                          score: Number(new FormData(e.currentTarget).get('score')),
                        },
                        'PATCH',
                      );
                    }}
                  >
                    <label>
                      {tr('Совет AI ·')} {r.ai_score}% {r.manual ? tr(' · Оценка изменена') : ''}{' '}
                      <input
                        name="score"
                        type="number"
                        required
                        min={0}
                        max={100}
                        defaultValue={r.score}
                      />
                    </label>
                    <button className="btn" disabled={busy}>
                      {tr('Изменить оценку')}
                    </button>
                  </form>
                </>
              )}
              {r.score < 100 && (
                <button
                  className="btn subtle"
                  disabled={busy}
                  onClick={() => start(current.quiz_id, { indices: [r.index] })}
                >
                  {tr('Повторить этот вопрос')}
                </button>
              )}
            </section>
          ))}
        </>
      )}
    </div>
  );
}

function Paper({ a, busy, submit }: { a: Attempt; busy: boolean; submit: (v: Answer[]) => void }) {
  const [answers, set] = useState<Answer[]>(() =>
    a.questions.map((q) => (q.options.length ? [] : '')),
  );
  const count = answers.filter((v) => (typeof v === 'string' ? v.trim() : v.length)).length;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit(answers);
      }}
    >
      <div className="section-heading">
        <h2>{a.title}</h2>
        <span>
          {count} / {answers.length}
        </span>
      </div>
      {a.questions.map((q, i) => {
        const v = answers[i];
        const change = (x: Answer) => set(answers.map((y, j) => (j === i ? x : y)));
        return (
          <section className="panel" key={q.index}>
            <fieldset>
              <legend>
                <b>
                  {i + 1}. {q.question}
                </b>
              </legend>
              {typeof v === 'string' ? (
                <textarea
                  aria-label={tr('Ответ ') + (i + 1)}
                  required
                  maxLength={4000}
                  rows={4}
                  value={v}
                  onChange={(e) => change(e.target.value)}
                />
              ) : (
                q.options.map((o, j) => (
                  <label className="study-option" key={j}>
                    <input
                      type={q.kind === 'single_choice' ? 'radio' : 'checkbox'}
                      name={'q' + i}
                      checked={v.includes(j)}
                      onChange={() =>
                        change(
                          q.kind === 'single_choice'
                            ? [j]
                            : v.includes(j)
                              ? v.filter((x) => x !== j)
                              : [...v, j],
                        )
                      }
                    />
                    {o}
                  </label>
                ))
              )}
            </fieldset>
          </section>
        );
      })}
      <button className="btn primary" disabled={busy || count !== answers.length}>
        {busy ? tr('Проверяем…') : tr('Проверить ответы')}
      </button>
    </form>
  );
}
