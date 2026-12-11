import { Language } from '../components/Language';
import { t as tr } from '../i18n';
import { useState } from 'react';
import { ArrowRight, Check, GraduationCap, HardDrive, ShieldCheck } from 'lucide-react';
import { api, type Health } from '../lib/api/client';
import { useLoad } from '../lib/useLoad';
import { ErrorMessage, Loading } from '../components/Feedback';
import type { AIHealth } from '../features/ai';

export function Setup({ onComplete }: { onComplete: () => void }) {
  const health = useLoad(() => api<Health>('/health'));
  const ai = useLoad(() => api<AIHealth>('/health/ai'));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function start() {
    setBusy(true);
    try {
      await api('/settings', {
        method: 'PATCH',
        body: JSON.stringify({ onboarding_completed: true }),
      });
      onComplete();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <main className="setup">
      <div className="setup-card">
        <Language />
        <span className="brand-mark large">
          <GraduationCap size={32} />
        </span>
        <div className="eyebrow">{tr('ДОБРО ПОЖАЛОВАТЬ В FMFI STUDYOS')}</div>
        <h1>
          {tr('Место, где учёба')}
          <br />
          {tr('становится понятнее.')}
        </h1>
        <p className="muted">
          {tr('Предметы, планы и дедлайны — в одном пространстве на твоём компьютере.')}
        </p>
        {health.loading ? (
          <Loading />
        ) : health.error ? (
          <ErrorMessage message={health.error} retry={health.reload} />
        ) : (
          <>
            <div className="setup-check">
              <Check size={18} />
              <span>{tr('Сервер и база данных готовы')}</span>
            </div>
            <div className="setup-check">
              <HardDrive size={18} />
              <span>
                {tr('Данные сохраняются локально')}
                <small className="data-path">{health.data?.data_dir}</small>
              </span>
            </div>
            <div className="setup-check">
              <ShieldCheck size={18} />
              <span>{tr('Без аккаунта и платных API')}</span>
            </div>
            <div className="setup-check">
              <span>
                {ai.loading
                  ? tr('Проверяем Ollama…')
                  : ai.data?.available
                    ? tr(
                        'Ollama доступна · LLM: {} · Embeddings: {}',
                        ai.data.chat_ready ? tr('установлена') : tr('не установлена'),
                        ai.data.embed_ready ? tr('установлена') : tr('не установлена'),
                      )
                    : tr('Ollama недоступна. Можно продолжить без AI.')}
              </span>
            </div>
            {ai.error && <ErrorMessage message={ai.error} />}
            {(!ai.data?.chat_ready || !ai.data?.embed_ready) && (
              <p className="muted">
                {tr('Для AI установите и запустите Ollama, затем скачайте модели командами')}{' '}
                <code>ollama pull qwen3:4b</code> {tr('и')} <code>ollama pull embeddinggemma</code>
                {tr('. Автоматического скачивания нет.')}
              </p>
            )}
            <button className="btn subtle" onClick={ai.reload}>
              {tr('Проверить Ollama')}
            </button>
            {error && <ErrorMessage message={error} />}
            <button className="btn primary full" disabled={busy} onClick={start}>
              {busy
                ? tr('Сохраняем…')
                : ai.data?.chat_ready && ai.data.embed_ready
                  ? tr('Начать учёбу')
                  : tr('Начать без AI')}
              <ArrowRight size={18} />
            </button>
          </>
        )}
      </div>
    </main>
  );
}
