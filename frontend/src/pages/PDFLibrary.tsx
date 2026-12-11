import { useState } from 'react';
import { Plus } from 'lucide-react';
import { api } from '../lib/api/client';
import type { Subject } from '../lib/api/types';
import { useLoad } from '../lib/useLoad';
import { ErrorMessage, Loading } from '../components/Feedback';
import { Library } from '../features/library';
import { SubjectForm } from '../features/subjects';

export function PDFLibrary() {
  const [subjectId, setSubjectId] = useState('');
  const [creating, setCreating] = useState(false);
  const subjects = useLoad(async () => {
    const [active, archived] = await Promise.all([
      api<Subject[]>('/subjects'),
      api<Subject[]>('/subjects?archived=true'),
    ]);
    return [...active, ...archived];
  });
  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow">ЛЕКЦИИ ПОД РУКОЙ</div>
          <h1>PDF Library</h1>
          <p className="page-subtitle">Выбери предмет, загрузи PDF и открой лекцию для чтения.</p>
        </div>
        <button className="btn" onClick={() => setCreating(true)}>
          <Plus size={17} /> Добавить предмет
        </button>
      </div>
      {subjects.loading ? (
        <Loading />
      ) : subjects.error ? (
        <ErrorMessage message={subjects.error} retry={subjects.reload} />
      ) : (
        <>
          <div className="toolbar">
            <label>
              Предмет для загрузки и просмотра{' '}
              <select value={subjectId} onChange={(e) => setSubjectId(e.target.value)}>
                <option value="">Все предметы — выбери предмет для загрузки</option>
                {subjects.data?.map((subject) => (
                  <option key={subject.id} value={subject.id}>
                    {subject.name}
                    {subject.archived_at ? ' (архив)' : ''}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {!subjects.data?.length && (
            <p className="notice">Сначала добавь предмет кнопкой «Добавить предмет» выше.</p>
          )}
          <Library subjectId={subjectId || undefined} subjects={subjects.data} />
        </>
      )}
      {creating && (
        <SubjectForm
          onClose={() => setCreating(false)}
          onSaved={() => {
            setCreating(false);
            subjects.reload();
          }}
        />
      )}
    </>
  );
}
