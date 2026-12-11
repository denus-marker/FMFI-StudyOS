import { t as tr } from '../i18n';
import { Library, SubjectNotes } from '../features/library';
import { useState } from 'react';
import { Archive, ArrowLeft, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../lib/api/client';
import type { Subject, Task } from '../lib/api/types';
import { useLoad } from '../lib/useLoad';
import { ErrorMessage, Loading } from '../components/Feedback';
import { DeleteSubject, SubjectForm } from '../features/subjects';
import { DeleteTask, TaskForm, TaskList } from '../features/tasks';

export function Course() {
  const { id } = useParams();
  const navigate = useNavigate();
  const data = useLoad(async () => {
    const [subject, tasks] = await Promise.all([
      api<Subject>(`/subjects/${id}`),
      api<Task[]>(`/tasks?subject_id=${id}`),
    ]);
    return { subject, tasks };
  }, [id]);
  const [edit, setEdit] = useState(false);
  const [remove, setRemove] = useState(false);
  const [task, setTask] = useState<Task | 'new' | null>(null);
  const [deleteTask, setDeleteTask] = useState<Task | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  if (data.loading) return <Loading />;
  if (data.error || !data.data)
    return (
      <>
        <Link to="/courses" className="back-link">
          <ArrowLeft size={16} />
          {tr('К предметам')}
        </Link>
        <ErrorMessage message={data.error || tr('Предмет не найден.')} retry={data.reload} />
      </>
    );
  const { subject, tasks } = data.data;
  async function archive() {
    setBusy(true);
    setError('');
    try {
      await api(`/subjects/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ archived: !subject.archived_at }),
      });
      data.reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function taskSaved() {
    setTask(null);
    setDeleteTask(null);
    data.reload();
  }
  return (
    <>
      <Link to="/courses" className="back-link">
        <ArrowLeft size={16} />
        {tr('Все предметы')}
      </Link>
      <div className="page-heading">
        <div>
          <div className="eyebrow">
            {subject.semester || tr('МОЙ ПРЕДМЕТ')}
            {subject.archived_at && tr(' · АРХИВ')}
          </div>
          <h1>{subject.name}</h1>
          <p className="page-subtitle preserve-lines">
            {subject.description || tr('Задачи и дедлайны этого предмета.')}
          </p>
        </div>
        <div className="header-actions">
          <button
            className="icon-btn"
            aria-label={tr('Редактировать предмет')}
            onClick={() => setEdit(true)}
          >
            <Pencil size={16} />
          </button>
          <button
            className="icon-btn"
            disabled={busy}
            aria-label={
              subject.archived_at ? tr('Восстановить предмет') : tr('Архивировать предмет')
            }
            onClick={() => void archive()}
          >
            {subject.archived_at ? <RotateCcw size={16} /> : <Archive size={16} />}
          </button>
          <button
            className="icon-btn"
            aria-label={tr('Удалить предмет')}
            onClick={() => setRemove(true)}
          >
            <Trash2 size={16} />
          </button>
        </div>
      </div>
      {error && <ErrorMessage message={error} />}
      {subject.archived_at && (
        <div className="notice">
          {tr('Предмет в архиве. Все задачи сохранены и доступны в планировщике.')}
        </div>
      )}
      <div className="mini-stats">
        <span>
          <strong>{subject.task_count}</strong> {tr('всего задач')}
        </span>
        <span>
          <strong>{subject.pending_tasks}</strong> {tr('осталось')}
        </span>
        <span>
          <strong>{subject.task_count - subject.pending_tasks}</strong> {tr('завершено')}
        </span>
      </div>
      <div className="toolbar">
        <Link className="btn" to={'/quizzes?subject=' + subject.id}>
          {tr('Экзамены')}
        </Link>
        <Link className="btn" to={'/flashcards?subject=' + subject.id}>
          {tr('Карточки')}
        </Link>
      </div>
      <Library subjectId={subject.id} />
      <section className="panel task-panel">
        <div className="section-heading">
          <h2>{tr('Задачи предмета')}</h2>
          <button className="btn primary" onClick={() => setTask('new')}>
            <Plus size={16} />
            {tr('Новая задача')}
          </button>
        </div>
        {tasks.length ? (
          <TaskList
            tasks={tasks}
            onEdit={setTask}
            onDelete={setDeleteTask}
            onChanged={data.reload}
          />
        ) : (
          <div className="empty-inline">
            {tr('Пока нет задач. Добавь первую, чтобы спланировать учёбу.')}
          </div>
        )}
      </section>
      <SubjectNotes subjectId={subject.id} />
      {edit && (
        <SubjectForm
          subject={subject}
          onClose={() => setEdit(false)}
          onSaved={() => {
            setEdit(false);
            data.reload();
          }}
        />
      )}
      {remove && (
        <DeleteSubject
          subject={subject}
          onClose={() => setRemove(false)}
          onSaved={() => navigate('/courses')}
        />
      )}
      {task && (
        <TaskForm
          task={task === 'new' ? undefined : task}
          subjectId={subject.id}
          onClose={() => setTask(null)}
          onSaved={taskSaved}
        />
      )}
      {deleteTask && (
        <DeleteTask task={deleteTask} onClose={() => setDeleteTask(null)} onSaved={taskSaved} />
      )}
    </>
  );
}
