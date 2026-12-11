import { afterEach, expect, it, vi } from 'vitest';
import { api } from '../lib/api/client';

afterEach(() => vi.unstubAllGlobals());
it('sends the local client header and surfaces backend errors', async () => {
  const fetcher = vi.fn().mockResolvedValue({
    ok: false,
    json: async () => ({ error: { code: 'not_found', message: 'Предмет не найден.' } }),
  });
  vi.stubGlobal('fetch', fetcher);
  await expect(api('/subjects/missing')).rejects.toThrow('Предмет не найден.');
  expect(fetcher.mock.calls[0][1].headers['X-StudyOS-Client']).toBe('local');
});
it('reports a stopped local server', async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
  await expect(api('/health')).rejects.toThrow('Нет связи с приложением');
});
