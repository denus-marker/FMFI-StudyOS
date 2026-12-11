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
          <div className="eyebrow">ЗНАНИЯ ПО ПОЛОЧКАМ</div>
          <h1>Мои предметы</h1>
          <p className="page-subtitle">Каждому предмету — своё место и свой план.</p>
        </div>
        <button className="btn primary" onClick={() => setEditing('new')}>
          <Plus size={17} />
          Добавить предмет
        </button>
      </div>
      <div className="toolbar">
        <div className="segmented" aria-label="Архив предметов">
          <button
            className={!archived ? 'selected' : ''}
            aria-pressed={!archived}
            onClick={() => setArchived(false)}
          >
            Активные
          </button>
          <button
            className={archived ? 'selected' : ''}
            aria-pressed={archived}
            onClick={() => setArchived(true)}
          >
            Архив
          </button>
        </div>
        <div className="search">
          <Search size={16} />
          <input
            aria-label="Поиск предметов"
            placeholder="Найти предмет…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <select
          aria-label="Сортировка предметов"
          value={sort}
          onChange={(e) => setSort(e.target.value)}
        >
          <option value="name">По названию</option>
          <option value="newest">Сначала новые</option>
          <option value="oldest">Сначала старые</option>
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
              ? 'Ничего не найдено'
              : archived
                ? 'Архив пока пуст'
                : 'Начни с первого предмета'}
          </h2>
          <p>
            {query
              ? 'Попробуй другое название.'
              : archived
                ? 'Архивация сохраняет предмет и его задачи.'
                : 'Добавь предмет и собери его задачи в одном месте.'}
          </p>
          {!query && !archived && (
            <button className="btn primary" onClick={() => setEditing('new')}>
              <Plus size={16} />
              Создать предмет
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
