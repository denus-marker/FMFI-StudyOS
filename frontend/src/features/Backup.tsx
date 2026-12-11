import { t as tr } from '../i18n';
import { useState } from 'react';
import { api } from '../lib/api/client';
import { ErrorMessage } from '../components/Feedback';

type Preview = { token: string; counts: Record<string, number> };
const names: Record<string, string> = {
  subjects: tr('Предметы'),
  documents: 'PDF',
  notes: tr('Заметки'),
  tasks: tr('Задачи'),
  quizzes: tr('Тесты'),
  attempts: tr('Попытки'),
  flashcards: tr('Карточки'),
  reviews: tr('Повторения'),
};
export function Backup() {
  const [preview, setPreview] = useState<Preview>();
  const [file, setFile] = useState<File>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [phrase, setPhrase] = useState('');
  async function run(action: () => Promise<void>) {
    setError('');
    setBusy(true);
    try {
      await action();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function download() {
    const response = await fetch('/api/v1/backup/export', {
      method: 'POST',
      headers: { 'X-StudyOS-Client': 'local' },
    });
    if (!response.ok) throw Error((await response.json()).error.message);
    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement('a');
    link.href = url;
    link.download = 'StudyOS-' + new Date().toISOString().slice(0, 10) + '.zip';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  async function restore(token?: string) {
    if (!file) return;
    const body = new FormData();
    body.append('file', file);
    if (token) {
      if (
        !confirm(
          tr('Заменить текущие данные выбранной копией? Текущее состояние сохранится в backups.'),
        )
      )
        return;
      body.append('confirm', token);
    }
    const r = await api<Preview>('/backup/import', { method: 'POST', body });
    if (token) location.assign('/');
    else setPreview(r);
  }
  async function reset() {
    if (
      phrase !== 'RESET' ||
      !confirm(tr('Очистить рабочее пространство? Резервные копии останутся в папке backups.'))
    )
      return;
    await api('/backup/reset', { method: 'POST', body: JSON.stringify({ confirm: true, phrase }) });
    location.assign('/');
  }
  return (
    <section className="panel practice">
      <h2>{tr('Данные и резервные копии')}</h2>
      <p className="muted">
        {tr(
          'Архив содержит личные данные и исходные PDF без шифрования. Храните его в безопасном месте.',
        )}
      </p>
      <div className="practice-row">
        <button className="btn primary" disabled={busy} onClick={() => run(download)}>
          {tr('Скачать ZIP')}
        </button>
        <a className="btn" href="/api/v1/export/cards" download>
          {tr('Карточки · CSV')}
        </a>
        <a className="btn" href="/api/v1/export/notes" download>
          {tr('Заметки · Markdown')}
        </a>
        <a className="btn" href="/api/v1/export/exams" download>
          {tr('Тесты · JSON')}
        </a>
      </div>
      <details>
        <summary>{tr('Восстановить из ZIP')}</summary>
        <p>
          {tr(
            'Используйте только собственные архивы StudyOS до 2 ГБ. Закройте другие вкладки приложения.',
          )}
        </p>
        <div className="practice-row">
          <input
            aria-label={tr('Архив StudyOS')}
            type="file"
            accept=".zip"
            disabled={busy}
            onChange={(e) => {
              setFile(e.currentTarget.files?.[0]);
              setPreview(undefined);
              setError('');
            }}
          />
          <button className="btn" disabled={!file || busy} onClick={() => run(() => restore())}>
            {tr('Проверить архив')}
          </button>
        </div>
        {preview && (
          <>
            <dl className="details-list">
              {Object.entries(preview.counts).map(([k, v]) => (
                <div className="contents" key={k}>
                  <dt>{names[k]}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
            <button
              className="btn primary"
              disabled={busy}
              onClick={() => run(() => restore(preview.token))}
            >
              {tr('Восстановить данные')}
            </button>
          </>
        )}
      </details>
      <details>
        <summary>{tr('Очистить рабочее пространство')}</summary>
        <p>{tr('Перед очисткой создаётся резервная копия. Для подтверждения введите RESET.')}</p>
        <div className="practice-row">
          <input
            aria-label={tr('Подтверждение очистки')}
            value={phrase}
            onChange={(e) => setPhrase(e.target.value)}
          />
          <button
            className="btn danger"
            disabled={busy || phrase !== 'RESET'}
            onClick={() => run(reset)}
          >
            {tr('Очистить данные')}
          </button>
        </div>
      </details>
      {busy && <p role="status">{tr('Обработка…')}</p>}
      {error && <ErrorMessage message={error} />}
    </section>
  );
}
