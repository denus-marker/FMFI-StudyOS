import { StudyProgress } from '../features/StudyProgress';
import { useState } from 'react';
import { ArrowRight, BookOpen, CalendarDays, CheckCheck, Clock3, Plus, Sprout } from 'lucide-react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api/client';
import type { Overview, Task } from '../lib/api/types';
import { deadlineLabel, formatDate, TIMEZONE } from '../lib/dates';
import { useLoad } from '../lib/useLoad';
import { ErrorMessage, Loading } from '../components/Feedback';
import { DeleteTask, TaskForm, TaskList } from '../features/tasks';
import { useMinuteTick } from '../lib/useMinuteTick';

export function Dashboard() {
  const tick = useMinuteTick();
  const data = useLoad(() => api<Overview>('/stats/overview'), [tick]);
  const [task, setTask] = useState<Task | 'new' | null>(null);
  const [deleting, setDeleting] = useState<Task | null>(null);
  const date = new Intl.DateTimeFormat('ru-RU', {
    timeZone: TIMEZONE,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(new Date());
  if (data.loading && !data.data) return <Loading />;
  if (data.error) return <ErrorMessage message={data.error} retry={data.reload} />;
  if (!data.data) return null;
  const overview = data.data;
  const estimate = overview.today_plan.reduce((sum, t) => sum + (t.estimate_minutes || 0), 0);
  function saved() {
    setTask(null);
    setDeleting(null);
    data.reload();
  }
  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow">ТВОЙ УЧЕБНЫЙ ДЕНЬ</div>
          <h1>Всё начинается здесь.</h1>
          <p className="page-subtitle">Немного фокуса сегодня — больше уверенности завтра.</p>
        </div>
        <div className="today-date">
          <CalendarDays size={15} />
          <span>{date}</span>
        </div>
      </div>
      <div className="welcome-banner">
        <div>
          <span className="banner-label">В ТВОЁМ ТЕМПЕ</span>
          <h2>
            Большие цели.
            <br />
            Небольшие шаги.
          </h2>
          <p>
            Выбери одну задачу и начни с неё.
            <br />
            StudyOS поможет держать остальное в порядке.
          </p>
          <button className="btn primary" onClick={() => setTask('new')}>
            <Plus size={16} />
            Запланировать задачу
          </button>
        </div>
        <div className="banner-art" aria-hidden="true">
          <div className="art-circle">
            <Sprout size={70} strokeWidth={1.15} />
          </div>
          <div className="art-caption">Расти каждый день</div>
        </div>
      </div>
      <div className="stats-grid">
        {[
          {
            label: 'Активных предметов',
            value: overview.subjects_count,
            icon: BookOpen,
            to: '/courses',
          },
          {
            label: 'Незавершённых задач',
            value: overview.active_tasks_count,
            icon: Clock3,
            to: '/planner?view=active',
          },
          {
            label: 'Дедлайнов сегодня',
            value: overview.today_count,
            icon: CalendarDays,
            to: '/planner?view=today',
          },
          {
            label: 'Задач завершено',
            value: overview.completed_tasks_count,
            icon: CheckCheck,
            to: '/planner?view=completed',
          },
        ].map(({ label, value, icon: Icon, to }) => (
          <Link key={label} to={to} className="stat-card">
            <div>
              <span className="stat-label">{label}</span>
              <strong>{value}</strong>
            </div>
            <span className="stat-icon">
              <Icon size={20} />
            </span>
          </Link>
        ))}
      </div>
      <StudyProgress tick={tick} />
      <div className="dashboard-columns">
        <section className="panel task-panel">
          <div className="section-heading">
            <div>
              <h2>С чего начать сегодня</h2>
              <p className="muted">Сначала сроки, затем приоритет.</p>
            </div>
            <button
              className="icon-btn"
              aria-label="Добавить задачу"
              onClick={() => setTask('new')}
            >
              <Plus size={17} />
            </button>
          </div>
          {overview.overdue_count > 0 && (
            <div className="overdue-notice">Просроченных задач: {overview.overdue_count}</div>
          )}
          {overview.today_plan.length ? (
            <>
              <TaskList
                tasks={overview.today_plan}
                compact
                onEdit={setTask}
                onDelete={setDeleting}
                onChanged={data.reload}
              />
              {estimate > 0 && (
                <div className="plan-estimate">
                  <Clock3 size={13} />
                  {estimate} мин. по указанным тобой оценкам
                </div>
              )}
            </>
          ) : (
            <div className="empty-inline">
              <CheckCheck size={30} />
              <h3>Можно выдохнуть</h3>
              <p>Незавершённых задач нет. Добавь планы на следующий учебный день.</p>
              <button className="btn" onClick={() => setTask('new')}>
                Создать задачу
                <Plus size={14} />
              </button>
            </div>
          )}
          <Link className="text-link panel-link" to="/planner">
            Весь планировщик
            <ArrowRight size={14} />
          </Link>
        </section>
        <section className="panel deadlines-panel">
          <div className="section-heading">
            <div>
              <h2>Ближайшие дедлайны</h2>
              <p className="muted">Всего открытых: {overview.deadlines_count}</p>
            </div>
            <CalendarDays size={17} className="muted" />
          </div>
          {overview.upcoming_deadlines.length ? (
            <ul className="deadline-list">
              {overview.upcoming_deadlines.map((t) => (
                <li key={t.id}>
                  <span
                    className="deadline-dot"
                    style={{ background: t.subject_color || '#6f895e' }}
                  />
                  <div>
                    <button onClick={() => setTask(t)}>{t.title}</button>
                    <small>{t.subject_name || 'Без предмета'}</small>
                    <time dateTime={t.due_at!}>{formatDate(t.due_at!)}</time>
                  </div>
                  <span
                    className={`deadline-day ${new Date(t.due_at!) < new Date() ? 'overdue' : ''}`}
                  >
                    {deadlineLabel(t.due_at)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <div className="empty-inline small">
              <CalendarDays size={27} />
              <p>
                Дедлайнов пока нет.
                <br />
                Добавь срок к любой задаче.
              </p>
            </div>
          )}
        </section>
      </div>
      <section>
        <div className="section-heading">
          <div>
            <h2>Мои предметы</h2>
            <p className="muted">Последние добавленные в твоё пространство.</p>
          </div>
          <Link className="text-link" to="/courses">
            Все предметы
            <ArrowRight size={14} />
          </Link>
        </div>
        {overview.subjects.length ? (
          <div className="dashboard-subjects">
            {overview.subjects.map((s) => (
              <Link key={s.id} to={`/courses/${s.id}`} className="subject-tile">
                <span className="subject-icon" style={{ color: s.color || '#6f895e' }}>
                  <BookOpen size={22} />
                </span>
                <div>
                  <h3>{s.name}</h3>
                  <p>
                    {s.semester || 'Без семестра'} · {s.pending_tasks} задач
                  </p>
                </div>
                <ArrowRight size={16} />
              </Link>
            ))}
          </div>
        ) : (
          <Link to="/courses" className="add-subject-tile">
            <Plus size={22} />
            <span>Добавить первый предмет</span>
            <ArrowRight size={16} />
          </Link>
        )}
      </section>
      <section className="panel recent-activity" aria-labelledby="activity-title">
        <div className="section-heading">
          <div>
            <h2 id="activity-title">Последние изменения</h2>
            <p className="muted">Предметы и задачи, которые ты недавно обновлял.</p>
          </div>
        </div>
        {overview.recent_activity.length ? (
          <ul className="activity-list">
            {overview.recent_activity.map((item) => (
              <li key={`${item.kind}-${item.kind === 'subject' ? item.subject.id : item.task.id}`}>
                {item.kind === 'subject' ? (
                  <>
                    <BookOpen size={16} />
                    <div>
                      <Link to={`/courses/${item.subject.id}`}>{item.subject.name}</Link>
                      <small>Предмет</small>
                    </div>
                  </>
                ) : (
                  <>
                    <CheckCheck size={16} />
                    <div>
                      <button onClick={() => setTask(item.task)}>{item.task.title}</button>
                      <small>Задача</small>
                    </div>
                  </>
                )}
                <time dateTime={item.updated_at}>{formatDate(item.updated_at)}</time>
              </li>
            ))}
          </ul>
        ) : (
          <div className="empty-inline">
            Здесь появятся изменения после добавления предмета или задачи.
          </div>
        )}
      </section>
      {task && (
        <TaskForm
          task={task === 'new' ? undefined : task}
          onClose={() => setTask(null)}
          onSaved={saved}
        />
      )}
      {deleting && <DeleteTask task={deleting} onClose={() => setDeleting(null)} onSaved={saved} />}
    </>
  );
}
