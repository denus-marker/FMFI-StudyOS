import { useEffect, useState } from 'react';
import { Timer } from 'lucide-react';
import { StudyProgress } from '../features/StudyProgress';
import { api } from '../lib/api/client';
import { useLoad } from '../lib/useLoad';
import { useMinuteTick } from '../lib/useMinuteTick';
import { ErrorMessage } from '../components/Feedback';
import { date } from '../features/Practice';
import { t } from '../i18n';

type Focus = { seconds: number; recent: { id: string; seconds: number; ended: string }[] };
function clock(seconds: number) {
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map((n) => String(n).padStart(2, '0'))
    .join(':');
}
export function FocusTimer() {
  const [active, start] = useState<{ id: string; time: number } | null>(null);
  const [elapsed, tick] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!active) return;
    const interval = setInterval(
      () => tick(Math.floor((performance.now() - active.time) / 1000)),
      500,
    );
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener('beforeunload', warn);
    return () => {
      clearInterval(interval);
      window.removeEventListener('beforeunload', warn);
    };
  }, [active]);
  async function toggle() {
    if (!active) {
      tick(0);
      start({ id: crypto.randomUUID(), time: performance.now() });
      return;
    }
    setError('');
    setBusy(true);
    try {
      await api('/stats/focus', {
        method: 'POST',
        body: JSON.stringify({ id: active.id, seconds: elapsed }),
      });
      start(null);
      window.dispatchEvent(new Event('session-saved'));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="focus-control">
      <button className="btn full" onClick={toggle} disabled={busy || (!!active && !elapsed)}>
        <Timer size={16} /> {active ? t('Стоп') + ' · ' + clock(elapsed) : t('Начать таймер')}
      </button>
      {error && <ErrorMessage message={error} />}
    </div>
  );
}
export function Insights() {
  const tick = useMinuteTick();
  const { data, error, reload } = useLoad(() => api<Focus>('/stats/focus'));
  useEffect(() => {
    window.addEventListener('session-saved', reload);
    return () => window.removeEventListener('session-saved', reload);
  }, [reload]);
  return (
    <div className="practice">
      <h1>{t('Статистика')}</h1>
      <StudyProgress tick={tick} detailed />
      {error && <ErrorMessage message={error} retry={reload} />}
      {data && (
        <section className="panel">
          <div className="section-heading">
            <h2>{t('Время занятий')}</h2>
            <strong>{clock(data.seconds)}</strong>
          </div>
          <p className="muted">{t('Учитываются только завершённые сеансы таймера в меню.')}</p>
          {data.recent.map((r) => (
            <div key={r.id} className="study-item">
              <span>{date(r.ended)}</span>
              <b>{clock(r.seconds)}</b>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
