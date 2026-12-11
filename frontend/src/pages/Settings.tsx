import { Language } from '../components/Language';
import { t as tr } from '../i18n';
import { Backup } from '../features/Backup';
import { Check, Monitor, Moon, Sun } from 'lucide-react';
import { api, type Health } from '../lib/api/client';
import { useLoad } from '../lib/useLoad';
import { ErrorMessage, Loading } from '../components/Feedback';
import type { Theme } from '../app/theme';
import { AISettingsPanel } from '../features/AISettings';

export function SettingsPage({ theme, setTheme }: { theme: Theme; setTheme: (v: Theme) => void }) {
  const health = useLoad(() => api<Health>('/health'));
  return (
    <>
      <div className="eyebrow">{tr('ПОД ТВОЙ РИТМ')}</div>
      <h1>{tr('Настройки')}</h1>
      <p className="page-subtitle">{tr('Пространство, в котором удобно учиться.')}</p>
      <section className="panel">
        <Language />
        <h2>{tr('Оформление')}</h2>
        <p className="muted">{tr('По умолчанию StudyOS использует тему системы.')}</p>
        <div className="theme-options">
          {(
            [
              { value: 'system', title: tr('Системная'), icon: Monitor },
              { value: 'light', title: tr('Светлая'), icon: Sun },
              { value: 'dark', title: tr('Тёмная'), icon: Moon },
            ] as const
          ).map(({ value, title, icon: Icon }) => (
            <button
              key={value}
              className={`theme-option ${theme === value ? 'selected' : ''}`}
              aria-pressed={theme === value}
              onClick={() => setTheme(value)}
            >
              <Icon size={20} />
              {title}
              {theme === value && <Check size={16} />}
            </button>
          ))}
        </div>
      </section>
      <section className="panel">
        <div className="section-heading">
          <h2>{tr('Локальное приложение')}</h2>
          <button className="btn subtle" onClick={health.reload}>
            {tr('Проверить')}
          </button>
        </div>
        {health.loading ? (
          <Loading />
        ) : health.error ? (
          <ErrorMessage message={health.error} />
        ) : (
          <dl className="details-list">
            <dt>{tr('База данных')}</dt>
            <dd>{tr('Доступна')}</dd>
            <dt>{tr('Папка данных')}</dt>
            <dd className="data-path">{health.data?.data_dir}</dd>
            <dt>{tr('Часовой пояс')}</dt>
            <dd>{health.data?.timezone}</dd>
            <dt>{tr('Версия')}</dt>
            <dd>{health.data?.version}</dd>
          </dl>
        )}
      </section>
      <AISettingsPanel />
      <Backup />
    </>
  );
}
