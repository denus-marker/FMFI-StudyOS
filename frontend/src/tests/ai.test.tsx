import { beforeEach, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { Answer, ExplainPanel, JobStatus } from '../features/ai';
import { api } from '../lib/api/client';

vi.mock('../lib/api/client', () => ({ api: vi.fn() }));
const mocked = vi.mocked(api);
beforeEach(() => {
  mocked.mockReset();
  mocked.mockImplementation(async (path) => {
    if (path === '/ai/settings')
      return {
        language: 'sk',
        level: 'simple',
        chat_model: 'qwen3:4b',
        embed_model: 'embeddinggemma',
      };
    if (path === '/health/ai')
      return { available: false, chat_ready: false, embed_ready: false, models: [] };
    if (path === '/explanations') return { job_id: 'job' };
    if (path.startsWith('/jobs/'))
      return { id: 'job', status: 'complete', progress: 100, result_json: {} };
    return [];
  });
});

it('uses only server citations as PDF links and keeps model Markdown inert', () => {
  render(
    <MemoryRouter>
      <Answer
        content={
          '<script>window.bad=true</script>\n\n[Fake PDF](https://evil.example)\n\n![track](https://evil.example/a.png)'
        }
        citations={[
          {
            chunk_id: 'c',
            document_id: 'doc',
            filename: 'lecture.pdf',
            page: 12,
            excerpt: '',
            source_deleted: false,
          },
        ]}
      />
    </MemoryRouter>,
  );
  expect(screen.getByRole('link', { name: 'lecture.pdf · стр. 12' })).toHaveAttribute(
    'href',
    '/documents/doc?page=12',
  );
  expect(screen.queryByRole('link', { name: 'Fake PDF' })).not.toBeInTheDocument();
  expect(document.querySelectorAll('script,img')).toHaveLength(0);
});

it('removed source keeps its name and page but has no dead viewer link', () => {
  render(
    <MemoryRouter>
      <Answer
        content="History"
        citations={[
          {
            chunk_id: 'c',
            document_id: 'gone',
            filename: 'old.pdf',
            page: 2,
            excerpt: '',
            source_deleted: true,
          },
        ]}
      />
    </MemoryRouter>,
  );
  expect(screen.getByText(/источник удалён/)).toBeVisible();
  expect(screen.queryByRole('link')).not.toBeInTheDocument();
});

it('Explain submits current page and selected language without leaking model settings into DTO', async () => {
  render(
    <MemoryRouter>
      <ExplainPanel documentId="doc" page={12} pagesCount={30} />
    </MemoryRouter>,
  );
  await waitFor(() => expect(mocked).toHaveBeenCalledWith('/ai/settings'));
  await userEvent.selectOptions(screen.getByLabelText('Язык объяснения'), 'uk');
  await userEvent.selectOptions(screen.getByLabelText('Уровень объяснения'), 'detailed');
  await userEvent.click(screen.getByRole('button', { name: 'Explain · Объяснить' }));
  const sent = mocked.mock.calls.find(([path]) => path === '/explanations')!;
  expect(JSON.parse(sent[1]!.body as string)).toEqual({
    document_id: 'doc',
    page_from: 12,
    page_to: 12,
    language: 'uk',
    level: 'detailed',
  });
  expect(screen.getByText(/Ollama недоступна/)).toBeVisible();
});

it('Explain prevents out-of-range or more than ten pages', async () => {
  render(
    <MemoryRouter>
      <ExplainPanel documentId="doc" page={1} pagesCount={30} />
    </MemoryRouter>,
  );
  await userEvent.clear(screen.getByLabelText('По страницу'));
  await userEvent.type(screen.getByLabelText('По страницу'), '15');
  expect(screen.getByRole('button', { name: 'Explain · Объяснить' })).toBeDisabled();
  expect(screen.getByRole('alert')).toHaveTextContent('от 1 до 10');
  expect(mocked.mock.calls.some(([path]) => path === '/explanations')).toBe(false);
});

it('failed jobs release the form and retry starts the returned job', async () => {
  mocked.mockImplementation(async (path) =>
    path.endsWith('/retry')
      ? { job_id: 'retry' }
      : { id: 'job', status: 'failed', progress: 70, error_message: 'Модель не установлена' },
  );
  const onSettled = vi.fn();
  const onRetry = vi.fn();
  render(<JobStatus id="job" onComplete={vi.fn()} onRetry={onRetry} onSettled={onSettled} />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Модель не установлена');
  await waitFor(() => expect(onSettled).toHaveBeenCalledOnce());
  await userEvent.click(screen.getByRole('button', { name: 'Повторить запрос' }));
  expect(onRetry).toHaveBeenCalledWith('retry');
});

it('cancellation calls real API action and settles the job', async () => {
  mocked.mockImplementation(async (path) => ({
    id: 'job',
    status: path.endsWith('/cancel') ? 'cancelled' : 'running',
    progress: 70,
  }));
  const onSettled = vi.fn();
  render(<JobStatus id="job" onComplete={vi.fn()} onRetry={vi.fn()} onSettled={onSettled} />);
  await userEvent.click(await screen.findByRole('button', { name: 'Отменить генерацию' }));
  await waitFor(() => expect(onSettled).toHaveBeenCalledOnce());
  expect(mocked).toHaveBeenCalledWith('/jobs/job/cancel', { method: 'POST' });
});
