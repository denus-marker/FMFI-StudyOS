import { t as tr } from '../i18n';
import { useState } from 'react';
import { CalendarDays, Plus, Search } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../lib/api/client';
import type { Subject, Task } from '../lib/api/types';
import { useLoad } from '../lib/useLoad';
import { ErrorMessage, Loading } from '../components/Feedback';
import { DeleteTask, TaskForm, TaskList } from '../features/tasks';
import { useMinuteTick } from '../lib/useMinuteTick';

const views = [
  ['active', tr('Активные')],
  ['today', tr('Сегодня')],
  ['week', tr('7 дней')],
  ['overdue', tr('Просрочены')],
  ['completed', tr('Завершены')],
  ['all', tr('Все')],
];

export function Planner() {
  const tick = useMinuteTick();
  const [params, setParams] = useSearchParams();
  const requestedView = params.get('view') || 'active';
  const view = views.some(([id]) => id === requestedView) ? requestedView : 'active';
  const setView = (value: string) => setParams({ view: value });
  const [sort, setSort] = useState('due');
  const [subject, setSubject] = useState('');
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<Task | 'new' | null>(null);
  const [deleting, setDeleting] = useState<Task | null>(null);
  const list = useLoad(
    () =>
      api<Task[]>(
        `/tasks?${new URLSearchParams({ view, sort, q: query, ...(subject ? { subject_id: subject } : {}) })}`,
      ),
    [view, sort, subject, query, tick],
  );
  const subjects = useLoad(async () => [
    ...(await api<Subject[]>('/subjects')),
    ...(await api<Subject[]>('/subjects?archived=true')),
  ]);
  function saved() {
    setEditing(null);
    setDeleting(null);
    list.reload();
  }
  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow">{tr('ШАГ ЗА ШАГОМ')}</div>
          <h1>{tr('Планировщик')}</h1>
          <p className="page-subtitle">{tr('Освободи голову. Запиши то, что нужно сделать.')}</p>
        </div>
        <button className="btn primary" onClick={() => setEditing('new')}>
          <Plus size={17} />
          {tr('Новая задача')}
        </button>
      </div>
      <div className="planner-tabs" aria-label={tr('Период задач')}>
        {views.map(([id, title]) => (
          <button
            key={id}
            className={view === id ? 'selected' : ''}
            aria-pressed={view === id}
            onClick={() => setView(id)}
          >
            {title}
          </button>
        ))}
      </div>
      <div className="toolbar">
        <div className="search">
          <Search size={16} />
          <input
            aria-label={tr('Поиск задач')}
            placeholder={tr('Найти задачу…')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <select
          aria-label={tr('Фильтр по предмету')}
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
        >
          <option value="">{tr('Все предметы')}</option>
          {subjects.data?.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
              {s.archived_at ? tr(' (архив)') : ''}
            </option>
          ))}
        </select>
        <select
          aria-label={tr('Сортировка задач')}
          value={sort}
          onChange={(e) => setSort(e.target.value)}
        >
          <option value="due">{tr('По дедлайну')}</option>
          <option value="priority">{tr('По приоритету')}</option>
          <option value="newest">{tr('Сначала новые')}</option>
        </select>
      </div>
      {subjects.error && <ErrorMessage message={subjects.error} retry={subjects.reload} />}
      {list.loading ? (
        <Loading />
      ) : list.error ? (
        <ErrorMessage message={list.error} retry={list.reload} />
      ) : list.data?.length ? (
        <section className="panel task-panel">
          <div className="list-caption">
            {list.data.length} {tr('задач · время в Europe/Bratislava')}
          </div>
          <TaskList
            tasks={list.data}
            onEdit={setEditing}
            onDelete={setDeleting}
            onChanged={list.reload}
          />
        </section>
      ) : (
        <div className="empty-state">
          <CalendarDays size={34} />
          <h2>{tr('В этом списке пока нет задач')}</h2>
          <p>
            {view === 'completed'
              ? tr('Выполненные задачи появятся здесь.')
              : tr('Добавь задачу или измени фильтры.')}
          </p>
          <button className="btn" onClick={() => setEditing('new')}>
            <Plus size={16} />
            {tr('Создать задачу')}
          </button>
        </div>
      )}
      {editing && (
        <TaskForm
          task={editing === 'new' ? undefined : editing}
          subjectId={subject}
          onClose={() => setEditing(null)}
          onSaved={saved}
        />
      )}
      {deleting && <DeleteTask task={deleting} onClose={() => setDeleting(null)} onSaved={saved} />}
    </>
  );
}
