import { t as tr } from '../i18n';
import { useState } from 'react';
import { BookOpen, Plus, Search } from 'lucide-react';
import { api } from '../lib/api/client';
import type { Subject } from '../lib/api/types';
import { useLoad } from '../lib/useLoad';
import { ErrorMessage, Loading } from '../components/Feedback';
import { DeleteSubject, SubjectCard, SubjectForm } from '../features/subjects';

export function Courses() {
  const [query, setQuery] = useState('');
  const [archived, setArchived] = useState(false);
  const [sort, setSort] = useState('name');
  const [editing, setEditing] = useState<Subject | 'new' | null>(null);
  const [deleting, setDeleting] = useState<Subject | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const list = useLoad(
    () =>
      api<Subject[]>(
        `/subjects?${new URLSearchParams({ q: query, archived: String(archived), sort })}`,
      ),
    [query, archived, sort],
  );
  function saved() {
    setEditing(null);
    setDeleting(null);
    list.reload();
  }
  async function toggleArchive(subject: Subject) {
    setBusy(true);
    setError('');
    try {
      await api(`/subjects/${subject.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ archived: !subject.archived_at }),
      });
      list.reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow">{tr('ЗНАНИЯ ПО ПОЛОЧКАМ')}</div>
          <h1>{tr('Мои предметы')}</h1>
          <p className="page-subtitle">{tr('Каждому предмету — своё место и свой план.')}</p>
        </div>
        <button className="btn primary" onClick={() => setEditing('new')}>
          <Plus size={17} />
          {tr('Добавить предмет')}
        </button>
      </div>
      <div className="toolbar">
        <div className="segmented" aria-label={tr('Архив предметов')}>
          <button
            className={!archived ? 'selected' : ''}
            aria-pressed={!archived}
            onClick={() => setArchived(false)}
          >
            {tr('Активные')}
          </button>
          <button
            className={archived ? 'selected' : ''}
            aria-pressed={archived}
            onClick={() => setArchived(true)}
          >
            {tr('Архив')}
          </button>
        </div>
        <div className="search">
          <Search size={16} />
          <input
            aria-label={tr('Поиск предметов')}
            placeholder={tr('Найти предмет…')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <select
          aria-label={tr('Сортировка предметов')}
          value={sort}
          onChange={(e) => setSort(e.target.value)}
        >
          <option value="name">{tr('По названию')}</option>
          <option value="newest">{tr('Сначала новые')}</option>
          <option value="oldest">{tr('Сначала старые')}</option>
        </select>
      </div>
      {error && <ErrorMessage message={error} />}
      {list.loading ? (
        <Loading />
      ) : list.error ? (
        <ErrorMessage message={list.error} retry={list.reload} />
      ) : list.data?.length ? (
        <div className={`subject-grid ${busy ? 'is-busy' : ''}`}>
          {list.data.map((subject) => (
            <SubjectCard
              key={subject.id}
              subject={subject}
              onEdit={() => setEditing(subject)}
              onDelete={() => setDeleting(subject)}
              onArchive={() => {
                if (!busy) void toggleArchive(subject);
              }}
            />
          ))}
        </div>
      ) : (
        <div className="empty-state">
          <BookOpen size={34} />
          <h2>
            {query
              ? tr('Ничего не найдено')
              : archived
                ? tr('Архив пока пуст')
                : tr('Начни с первого предмета')}
          </h2>
          <p>
            {query
              ? tr('Попробуй другое название.')
              : archived
                ? tr('Архивация сохраняет предмет и его задачи.')
                : tr('Добавь предмет и собери его задачи в одном месте.')}
          </p>
          {!query && !archived && (
            <button className="btn primary" onClick={() => setEditing('new')}>
              <Plus size={16} />
              {tr('Создать предмет')}
            </button>
          )}
        </div>
      )}
      {editing && (
        <SubjectForm
          subject={editing === 'new' ? undefined : editing}
          onClose={() => setEditing(null)}
          onSaved={saved}
        />
      )}
      {deleting && (
        <DeleteSubject subject={deleting} onClose={() => setDeleting(null)} onSaved={saved} />
      )}
    </>
  );
}
