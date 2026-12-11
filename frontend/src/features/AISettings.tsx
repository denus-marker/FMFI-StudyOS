import { t as tr } from '../i18n';
import { useEffect, useState } from 'react';
import { api } from '../lib/api/client';
import { useLoad } from '../lib/useLoad';
import { ErrorMessage, Loading } from '../components/Feedback';
import { PreferenceFields, type AIHealth, type AISettings } from './ai';

export function AISettingsPanel() {
  const health = useLoad(() => api<AIHealth>('/health/ai'));
  const settings = useLoad(() => api<AISettings>('/ai/settings'));
  const [value, setValue] = useState<AISettings>({
    chat_model: 'qwen3:4b',
    embed_model: 'embeddinggemma',
    language: 'sk',
    level: 'simple',
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    if (settings.data) setValue(settings.data);
  }, [settings.data]);
  const models = [
    ...new Set([
      value.chat_model,
      value.embed_model,
      ...(health.data?.models
        .filter((model) => !model.remote_host && !model.name.includes('cloud'))
        .map((model) => model.name) || []),
    ]),
  ];
  async function save() {
    const changed = settings.data?.embed_model !== value.embed_model;
    if (
      changed &&
      !confirm(
        tr(
          'Сменить embedding-модель и переиндексировать все PDF? Старые несовместимые векторы будут удалены.',
        ),
      )
    )
      return;
    setBusy(true);
    setError('');
    setSaved(false);
    try {
      await api('/ai/settings', {
        method: 'PATCH',
        body: JSON.stringify({ ...value, confirm_reindex: changed }),
      });
      settings.reload();
      health.reload();
      setSaved(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel" aria-label={tr('Настройки локального AI')}>
      <div className="section-heading">
        <h2>{tr('Локальный AI · Ollama')}</h2>
        <button className="btn" onClick={health.reload}>
          {tr('Проверить Ollama')}
        </button>
      </div>
      {health.loading ? (
        <Loading />
      ) : health.error ? (
        <ErrorMessage message={health.error} retry={health.reload} />
      ) : (
        <>
          <p>{health.data?.message}</p>
          <p className="muted">
            LLM: {health.data?.chat_ready ? tr('установлена') : tr('не установлена')} · Embeddings:{' '}
            {health.data?.embed_ready ? tr('установлена') : tr('не установлена')}
          </p>
        </>
      )}
      <p className="muted">
        {tr('Установи Ollama с ollama.com, запусти приложение Ollama, затем выполни в Terminal:')}
      </p>
      <pre className="install-commands">ollama pull qwen3:4b{'\n'}ollama pull embeddinggemma</pre>
      <p className="muted">
        {tr(
          'StudyOS ничего не скачивает автоматически. После установки работа локальная; платные API и облачные модели не используются. Одна AI-операция за раз, модели выгружаются после запроса.',
        )}
      </p>
      {settings.loading ? (
        <Loading />
      ) : settings.error ? (
        <ErrorMessage message={settings.error} retry={settings.reload} />
      ) : (
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <fieldset disabled={busy}>
            <label>
              {tr('Модель Tutor')}
              <select
                value={value.chat_model}
                onChange={(e) => {
                  setValue({ ...value, chat_model: e.target.value });
                  setSaved(false);
                }}
              >
                {models.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {tr('Модель embeddings')}
              <select
                value={value.embed_model}
                onChange={(e) => {
                  setValue({ ...value, embed_model: e.target.value });
                  setSaved(false);
                }}
              >
                {models.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <PreferenceFields
              value={value}
              onChange={(prefs) => {
                setValue({ ...value, ...prefs });
                setSaved(false);
              }}
            />
          </fieldset>
          {error && <ErrorMessage message={error} />}
          <button className="btn primary" disabled={busy}>
            {tr('Сохранить настройки AI')}
          </button>
          {saved && <p role="status">{tr('Настройки AI сохранены')}</p>}
        </form>
      )}
    </section>
  );
}
