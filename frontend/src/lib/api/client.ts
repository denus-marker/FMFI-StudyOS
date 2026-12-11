import { t as tr } from '../../i18n';
export class ApiError extends Error {
  constructor(
    message: string,
    public code = 'unknown',
  ) {
    super(message);
  }
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/v1${path}`, {
      ...init,
      headers: {
        ...(init?.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
        'X-StudyOS-Client': 'local',
        ...init?.headers,
      },
    });
  } catch {
    throw new ApiError(tr('Нет связи с приложением. Проверьте, что сервер запущен.'), 'network');
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new ApiError(
      body?.error?.message || tr('Не удалось выполнить действие.'),
      body?.error?.code,
    );
  }
  return response.status === 204 ? (undefined as T) : response.json();
}

export type Health = {
  status: string;
  database: string;
  data_dir: string;
  timezone: string;
  version: string;
};
export type AppSettings = { onboarding_completed: boolean };
