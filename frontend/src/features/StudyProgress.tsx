import { t as tr } from '../i18n';
import { Link } from 'react-router-dom';
import { api } from '../lib/api/client';
import { useLoad } from '../lib/useLoad';
import { date, Source } from './Practice';
import { ErrorMessage } from '../components/Feedback';
type Stats = {
  documents: number;
  pages: number;
  answered: number;
  studied: number;
  reviews: number;
  due: number;
  scores: { id: string; title: string; score: number; date: string }[];
  weak: { label: string; document_id: string | null; page: number | null; attempt_id?: string }[];
};
export function StudyProgress({ tick, detailed = false }: { tick: unknown; detailed?: boolean }) {
  const { data: s, error, reload } = useLoad(() => api<Stats>('/stats/study'), [tick]);
  if (error) return <ErrorMessage message={error} retry={reload} />;
  if (!s) return null;
  return (
    <section className="panel practice">
      <div className="section-heading">
        <h2>{detailed ? tr('Прогресс') : <Link to="/insights">{tr('Прогресс')} ↗</Link>}</h2>
        <Link to="/flashcards" className={'btn ' + (s.due ? 'primary' : '')}>
          {tr('К повторению ·')} {s.due}
        </Link>
      </div>
      <div className="practice-grid">
        <Link to="/library">
          PDF · {s.documents}
          <br />
          <small>
            {tr('Изучено страниц ·')} {s.studied} / {s.pages}
          </small>
        </Link>
        <Link to="/flashcards">
          {tr('Повторений ·')} {s.reviews}
        </Link>
        <Link to="/quizzes">
          {tr('Последний тест ·')} {s.scores.length ? s.scores[0].score + '%' : '—'}
        </Link>
      </div>
      {detailed && (
        <p>
          {tr('Вопросов с ответом')} · {s.answered}{' '}
          {s.pages > 0 && (
            <>
              {' '}
              · {tr('Изучено')} {Math.round((s.studied / s.pages) * 100)}%
            </>
          )}
        </p>
      )}
      {!!s.pages && (
        <progress aria-label={tr('Изученные страницы')} max={s.pages} value={s.studied} />
      )}
      {!!s.scores.length && (
        <details open={detailed}>
          <summary>{tr('Последние результаты')}</summary>
          {s.scores.map((r) => (
            <div className="study-item" key={r.id}>
              <Link to={'/quizzes?attempt=' + r.id}>
                {r.title} · {r.score}%
              </Link>
              <small>{date(r.date)}</small>
            </div>
          ))}
        </details>
      )}
      {!!s.weak.length && (
        <details open={detailed}>
          <summary>{tr('Темы для повторения')}</summary>
          {s.weak.map((w, i) => (
            <div className="study-item" key={i}>
              <Link to={w.attempt_id ? '/quizzes?attempt=' + w.attempt_id : '/flashcards'}>
                {w.label}
              </Link>
              <Source id={w.document_id} page={w.page} />
            </div>
          ))}
        </details>
      )}
    </section>
  );
}
