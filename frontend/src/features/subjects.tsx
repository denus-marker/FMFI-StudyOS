import { t as tr } from '../i18n';
import { useState, type FormEvent } from 'react';
import { Archive, ArrowUpRight, BookOpen, Pencil, RotateCcw, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api/client';
import type { Subject } from '../lib/api/types';
import { Modal } from '../components/Modal';
import { ErrorMessage } from '../components/Feedback';

export function SubjectForm({
  subject,
  onClose,
  onSaved,
}: {
  subject?: Subject;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(subject?.name || '');
  const [semester, setSemester] = useState(subject?.semester || '');
  const [description, setDescription] = useState(subject?.description || '');
  const [color, setColor] = useState(subject?.color || '#6f895e');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError(tr('Введите название предмета.'));
      return;
    }
    setBusy(true);
    setError('');
    try {
      await api(subject ? `/subjects/${subject.id}` : '/subjects', {
        method: subject ? 'PATCH' : 'POST',
        body: JSON.stringify({
          name: name.trim(),
          semester: semester.trim() || null,
          description: description.trim() || null,
          color,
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
      title={subject ? tr('Редактировать предмет') : tr('Новый предмет')}
      onClose={onClose}
      busy={busy}
    >
      <form onSubmit={submit} className="form">
        <fieldset disabled={busy}>
          <label>
            {tr('Название')}
            <input
              autoFocus
              required
              maxLength={200}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={tr('Например, Počítačové siete')}
            />
          </label>
          <label>
            {tr('Семестр')} <span className="optional">{tr('необязательно')}</span>
            <input
              maxLength={100}
              value={semester}
              onChange={(e) => setSemester(e.target.value)}
              placeholder={tr('Зимний 2026/27')}
            />
          </label>
          <label>
            {tr('Описание')} <span className="optional">{tr('необязательно')}</span>
            <textarea
              rows={3}
              maxLength={10000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={tr('О чём этот предмет?')}
            />
          </label>
          <label className="color-field">
            {tr('Цвет предмета')}
            <input type="color" value={color} onChange={(e) => setColor(e.target.value)} />
          </label>
        </fieldset>
        {error && <ErrorMessage message={error} />}
        <div className="modal-footer">
          <button type="button" className="btn" disabled={busy} onClick={onClose}>
            {tr('Отмена')}
          </button>
          <button className="btn primary" disabled={busy}>
            {busy ? tr('Сохраняем…') : subject ? tr('Сохранить') : tr('Добавить предмет')}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function DeleteSubject({
  subject,
  onClose,
  onSaved,
}: {
  subject: Subject;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [mode, setMode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function remove(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api(`/subjects/${subject.id}?confirm=true&mode=${mode}`, { method: 'DELETE' });
      onSaved();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <Modal title={tr('Удалить предмет?')} busy={busy} onClose={onClose}>
      <form className="form" onSubmit={remove}>
        <p>
          «{subject.name}
          {tr('» будет удалён. Связанных задач:')} <strong>{subject.task_count}</strong>
          {tr('. Это действие нельзя отменить.')}
        </p>
        <p>
          {tr(
            'Если у предмета есть PDF или заметки, сохраните их через архив. «Удалить всё содержимое» удалит также лекции, файлы, карточки и тесты с результатами.',
          )}
        </p>
        <fieldset disabled={busy} className="delete-choices">
          <legend>{tr('Что сделать с содержимым?')}</legend>
          <label>
            <input
              type="radio"
              required
              name="delete-mode"
              value="keep_tasks"
              checked={mode === 'keep_tasks'}
              onChange={(e) => setMode(e.target.value)}
            />
            <span>{tr('Сохранить задачи без предмета')}</span>
          </label>
          <label>
            <input
              type="radio"
              required
              name="delete-mode"
              value="delete_all"
              checked={mode === 'delete_all'}
              onChange={(e) => setMode(e.target.value)}
            />
            <span>{tr('Удалить всё содержимое, включая задачи')}</span>
          </label>
        </fieldset>
        {error && <ErrorMessage message={error} />}
        <div className="modal-footer">
          <button type="button" className="btn" disabled={busy} onClick={onClose}>
            {tr('Отмена')}
          </button>
          <button className="btn danger" disabled={busy || !mode}>
            {busy ? tr('Удаляем…') : tr('Удалить предмет')}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function SubjectCard({
  subject,
  onEdit,
  onDelete,
  onArchive,
}: {
  subject: Subject;
  onEdit: () => void;
  onDelete: () => void;
  onArchive: () => void;
}) {
  return (
    <article className="subject-card">
      <div className="subject-top">
        <span className="subject-icon" style={{ color: subject.color || '#6f895e' }}>
          <BookOpen size={22} />
        </span>
        <span className="semester">{subject.semester || tr('Без семестра')}</span>
      </div>
      <Link to={`/courses/${subject.id}`} className="subject-title">
        {subject.name}
        <ArrowUpRight size={17} />
      </Link>
      {subject.description && <p className="subject-description">{subject.description}</p>}
      <div className="subject-footer">
        <span>
          {subject.pending_tasks} {tr('незавершённых задач')}
        </span>
        <div className="row-actions">
          <button
            className="icon-btn"
            title={tr('Редактировать')}
            aria-label={tr('Редактировать {}', subject.name)}
            onClick={onEdit}
          >
            <Pencil size={14} />
          </button>
          <button
            className="icon-btn"
            title={subject.archived_at ? tr('Восстановить') : tr('В архив')}
            aria-label={`${subject.archived_at ? tr('Восстановить') : tr('Архивировать')} ${subject.name}`}
            onClick={onArchive}
          >
            {subject.archived_at ? <RotateCcw size={14} /> : <Archive size={14} />}
          </button>
          <button
            className="icon-btn"
            title={tr('Удалить')}
            aria-label={tr('Удалить {}', subject.name)}
            onClick={onDelete}
          >
            <Trash2 size={14} />
          </button>
        </div>
      </div>
    </article>
  );
}
