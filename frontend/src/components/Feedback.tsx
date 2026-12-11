import { t as tr } from '../i18n';
import { CircleAlert, LoaderCircle } from 'lucide-react';

export function Loading() {
  return (
    <div className="feedback" role="status">
      <LoaderCircle size={18} className="spin" /> {tr('Загружаем данные…')}
    </div>
  );
}

export function ErrorMessage({ message, retry }: { message: string; retry?: () => void }) {
  return (
    <div className="error-box" role="alert">
      <CircleAlert size={18} />
      <span>{message}</span>
      {retry && (
        <button className="btn subtle" onClick={retry}>
          {tr('Повторить')}
        </button>
      )}
    </div>
  );
}
