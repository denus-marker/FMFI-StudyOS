import { t as tr } from '../i18n';
import { useState, type FormEvent } from 'react';
import { CalendarDays, Check, Circle, Clock3, Pencil, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api/client';
import type { Priority, Subject, Task, TaskStatus } from '../lib/api/types';
import {
  deadlineLabel,
  formatDate,
  localTimeKind,
  localToUtc,
  occurrenceFor,
  utcToLocal,
  type Disambiguation,
} from '../lib/dates';
import { useLoad } from '../lib/useLoad';
import { Modal } from '../components/Modal';
import { ErrorMessage, Loading } from '../components/Feedback';

export const priorities: Record<Priority, string> = {
  high: tr('Высокий'),
  medium: tr('Средний'),
  low: tr('Низкий'),
};
export const statuses: Record<TaskStatus, string> = {
  todo: tr('К выполнению'),
  in_progress: tr('В работе'),
  done: tr('Завершено'),
};

export function TaskForm({
  task,
  subjectId,
  onClose,
  onSaved,
}: {
  task?: Task;
  subjectId?: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [title, setTitle] = useState(task?.title || '');
  const [description, setDescription] = useState(task?.description || '');
  const [subject, setSubject] = useState(task?.subject_id || subjectId || '');
  const [due, setDue] = useState(utcToLocal(task?.due_at || null));
  const [occurrence, setOccurrence] = useState<Disambiguation>(occurrenceFor(task?.due_at || null));
  const [priority, setPriority] = useState<Priority>(task?.priority || 'medium');
  const [status, setStatus] = useState<TaskStatus>(task?.status || 'todo');
  const [estimate, setEstimate] = useState(task?.estimate_minutes?.toString() || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const subjects = useLoad(async () => {
    const [active, archived] = await Promise.all([
      api<Subject[]>('/subjects'),
      api<Subject[]>('/subjects?archived=true'),
    ]);
    return [...active, ...archived];
  });
  const timeKind = localTimeKind(due);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (!title.trim()) {
      setError(tr('Введите название задачи.'));
      return;
    }
    let dueAt: string | null;
    try {
      dueAt =
        due === utcToLocal(task?.due_at || null) &&
        occurrence === occurrenceFor(task?.due_at || null)
          ? task?.due_at || null
          : localToUtc(due, occurrence);
    } catch {
      setError(
        timeKind === 'ambiguous'
          ? tr('Укажите первое или второе вхождение времени при переводе часов.')
          : tr('Это время не существует при переводе часов. Выберите другое.'),
      );
      return;
    }
    setBusy(true);
    try {
      await api(task ? `/tasks/${task.id}` : '/tasks', {
        method: task ? 'PATCH' : 'POST',
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim() || null,
          subject_id: subject || null,
          due_at: dueAt,
          priority,
          status,
          estimate_minutes: estimate ? Number(estimate) : null,
        }),
      });
      onSaved();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <Modal
      title={task ? tr('Редактировать задачу') : tr('Новая задача')}
      onClose={onClose}
      busy={busy}
    >
      {subjects.loading ? (
        <Loading />
      ) : subjects.error ? (
        <ErrorMessage message={subjects.error} retry={subjects.reload} />
      ) : (
        <form className="form" onSubmit={submit}>
          <fieldset disabled={busy}>
            <label>
              {tr('Название')}
              <input
                required
                autoFocus
                maxLength={200}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={tr('Что нужно сделать?')}
              />
            </label>
            <label>
              {tr('Предмет')} <span className="optional">{tr('необязательно')}</span>
              <select value={subject} onChange={(e) => setSubject(e.target.value)}>
                <option value="">{tr('Без предмета')}</option>
                {subjects.data?.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                    {s.archived_at ? tr(' (архив)') : ''}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {tr('Описание')} <span className="optional">{tr('необязательно')}</span>
              <textarea
                rows={3}
                maxLength={10000}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </label>
            <label>
              {tr('Дедлайн')}{' '}
              <span className="optional">{tr('Europe/Bratislava · необязательно')}</span>
              <input
                type="datetime-local"
                min="2000-01-01T00:00"
                max="2100-12-31T23:59"
                value={due}
                onChange={(e) => {
                  setDue(e.target.value);
                  setOccurrence('reject');
                }}
              />
            </label>
            {timeKind === 'ambiguous' && (
              <label>
                {tr('Время повторяется при переводе часов')}
                <select
                  value={occurrence}
                  onChange={(e) => setOccurrence(e.target.value as Disambiguation)}
                >
                  <option value="reject">{tr('Выберите вхождение')}</option>
                  <option value="earlier">{tr('Первое (летнее время, UTC+02)')}</option>
                  <option value="later">{tr('Второе (зимнее время, UTC+01)')}</option>
                </select>
              </label>
            )}
            {timeKind === 'nonexistent' && (
              <p className="field-error">
                {tr('Этого местного времени не существует. Выберите время после перевода часов.')}
              </p>
            )}
            <div className="form-row">
              <label>
                {tr('Приоритет')}
                <select value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
                  {Object.entries(priorities).map(([key, name]) => (
                    <option key={key} value={key}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {tr('Статус')}
                <select value={status} onChange={(e) => setStatus(e.target.value as TaskStatus)}>
                  {Object.entries(statuses).map(([key, name]) => (
                    <option key={key} value={key}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label>
              {tr('Оценка времени, мин.')} <span className="optional">{tr('введите вручную')}</span>
              <input
                type="number"
                min={1}
                max={100000}
                step={1}
                value={estimate}
                onChange={(e) => setEstimate(e.target.value)}
                placeholder={tr('Например, 45')}
              />
            </label>
          </fieldset>
          {error && <ErrorMessage message={error} />}
          <div className="modal-footer">
            <button className="btn" type="button" disabled={busy} onClick={onClose}>
              {tr('Отмена')}
            </button>
            <button className="btn primary" disabled={busy || timeKind === 'nonexistent'}>
              {busy ? tr('Сохраняем…') : task ? tr('Сохранить') : tr('Создать задачу')}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}

export function DeleteTask({
  task,
  onClose,
  onSaved,
}: {
  task: Task;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function remove() {
    setBusy(true);
    try {
      await api(`/tasks/${task.id}?confirm=true`, { method: 'DELETE' });
      onSaved();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <Modal title={tr('Удалить задачу?')} busy={busy} onClose={onClose}>
      <p>
        «{task.title}
        {tr('» будет удалена. Это действие нельзя отменить.')}
      </p>
      {error && <ErrorMessage message={error} />}
      <div className="modal-footer">
        <button className="btn" disabled={busy} onClick={onClose}>
          {tr('Отмена')}
        </button>
        <button className="btn danger" disabled={busy} onClick={remove}>
          {busy ? tr('Удаляем…') : tr('Удалить задачу')}
        </button>
      </div>
    </Modal>
  );
}

export function TaskList({
  tasks,
  onEdit,
  onDelete,
  onChanged,
  compact = false,
}: {
  tasks: Task[];
  onEdit: (task: Task) => void;
  onDelete: (task: Task) => void;
  onChanged: () => void;
  compact?: boolean;
}) {
  const [pending, setPending] = useState<string[]>([]);
  const [error, setError] = useState('');
  async function toggle(task: Task) {
    setPending((v) => [...v, task.id]);
    setError('');
    try {
      await api(`/tasks/${task.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: task.status === 'done' ? 'todo' : 'done' }),
      });
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPending((v) => v.filter((id) => id !== task.id));
    }
  }
  return (
    <>
      {error && <ErrorMessage message={error} />}
      <ul className={`task-list ${compact ? 'compact' : ''}`}>
        {tasks.map((task) => {
          const overdue =
            task.due_at && new Date(task.due_at) < new Date() && task.status !== 'done';
          return (
            <li className={`task-row ${task.status === 'done' ? 'completed' : ''}`} key={task.id}>
              <button
                className="task-check"
                aria-label={`${task.status === 'done' ? tr('Вернуть в работу') : tr('Выполнить')}: ${task.title}`}
                disabled={pending.includes(task.id)}
                onClick={() => void toggle(task)}
              >
                {task.status === 'done' ? <Check size={16} /> : <Circle size={20} />}
              </button>
              <div className="task-main">
                <button className="task-title" onClick={() => onEdit(task)}>
                  {task.title}
                </button>
                <div className="task-meta">
                  {task.subject_id ? (
                    <Link className="subject-tag" to={`/courses/${task.subject_id}`}>
                      <span style={{ background: task.subject_color || '#6f895e' }} />
                      {task.subject_name}
                    </Link>
                  ) : (
                    <span>{tr('Без предмета')}</span>
                  )}
                  {task.estimate_minutes && (
                    <span>
                      <Clock3 size={11} />
                      {task.estimate_minutes} {tr('мин.')}
                    </span>
                  )}
                  {task.status === 'in_progress' && (
                    <span className="working-tag">{tr('В работе')}</span>
                  )}
                </div>
                {!compact && task.description && (
                  <p className="task-description">{task.description}</p>
                )}
              </div>
              <div className="task-due">
                <span className={`due-label ${overdue ? 'overdue' : ''}`}>
                  <CalendarDays size={12} />
                  {deadlineLabel(task.due_at, task.status === 'done')}
                </span>
                {task.due_at && <time dateTime={task.due_at}>{formatDate(task.due_at)}</time>}
              </div>
              {!compact && (
                <span className={`priority priority-${task.priority}`}>
                  {priorities[task.priority]}
                </span>
              )}
              <div className="row-actions">
                <button
                  className="icon-btn"
                  aria-label={tr('Редактировать задачу {}', task.title)}
                  title={tr('Редактировать')}
                  onClick={() => onEdit(task)}
                >
                  <Pencil size={14} />
                </button>
                <button
                  className="icon-btn"
                  aria-label={tr('Удалить задачу {}', task.title)}
                  title={tr('Удалить')}
                  onClick={() => onDelete(task)}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}
