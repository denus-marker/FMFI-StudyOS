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
        <span className="brand-mark large">
          <GraduationCap size={32} />
        </span>
        <div className="eyebrow">ДОБРО ПОЖАЛОВАТЬ В FMFI STUDYOS</div>
        <h1>
          Место, где учёба
          <br />
          становится понятнее.
        </h1>
        <p className="muted">
          Предметы, планы и дедлайны — в одном пространстве на твоём компьютере.
        </p>
        {health.loading ? (
          <Loading />
        ) : health.error ? (
          <ErrorMessage message={health.error} retry={health.reload} />
        ) : (
          <>
            <div className="setup-check">
              <Check size={18} />
              <span>Сервер и база данных готовы</span>
            </div>
            <div className="setup-check">
              <HardDrive size={18} />
              <span>
                Данные сохраняются локально
                <small className="data-path">{health.data?.data_dir}</small>
              </span>
            </div>
            <div className="setup-check">
              <ShieldCheck size={18} />
              <span>Без аккаунта и платных API</span>
            </div>
            <div className="setup-check">
              <span>
                {ai.loading
                  ? 'Проверяем Ollama…'
                  : ai.data?.available
                    ? `Ollama доступна · LLM: ${ai.data.chat_ready ? 'готова' : 'не установлена'} · Embeddings: ${ai.data.embed_ready ? 'готовы' : 'не установлены'}`
                    : 'Ollama недоступна. Можно продолжить без AI.'}
              </span>
            </div>
            {ai.error && <ErrorMessage message={ai.error} />}
            {(!ai.data?.chat_ready || !ai.data?.embed_ready) && (
              <p className="muted">
                Для AI установите и запустите Ollama, затем скачайте модели командами{' '}
                <code>ollama pull qwen3:4b</code> и <code>ollama pull embeddinggemma</code>.
                Автоматического скачивания нет.
              </p>
            )}
            <button className="btn subtle" onClick={ai.reload}>
              Проверить Ollama
            </button>
            {error && <ErrorMessage message={error} />}
            <button className="btn primary full" disabled={busy} onClick={start}>
              {busy
                ? 'Сохраняем…'
                : ai.data?.chat_ready && ai.data.embed_ready
                  ? 'Начать учёбу'
                  : 'Начать без AI'}
              <ArrowRight size={18} />
            </button>
          </>
        )}
      </div>
    </main>
  );
}
