import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SubjectForm } from '../features/subjects';
import { TaskForm } from '../features/tasks';
import { api } from '../lib/api/client';

vi.mock('../lib/api/client', () => ({ api: vi.fn() }));
const mockedApi = vi.mocked(api);
beforeEach(() => {
  mockedApi.mockReset();
});

it('does not create a whitespace-only subject', async () => {
  render(<SubjectForm onClose={vi.fn()} onSaved={vi.fn()} />);
  await userEvent.type(screen.getByLabelText('Название'), '   ');
  await userEvent.click(screen.getByRole('button', { name: 'Добавить предмет' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Введите название');
  expect(mockedApi).not.toHaveBeenCalled();
});

it('saves real subject form values and signals success only after the API resolves', async () => {
  mockedApi.mockResolvedValue({});
  const onSaved = vi.fn();
  render(<SubjectForm onClose={vi.fn()} onSaved={onSaved} />);
  await userEvent.type(screen.getByLabelText('Название'), '  Unix  ');
  await userEvent.type(screen.getByLabelText(/Семестр/), 'ZS');
  await userEvent.click(screen.getByRole('button', { name: 'Добавить предмет' }));
  expect(JSON.parse(mockedApi.mock.calls[0][1]!.body as string)).toMatchObject({
    name: 'Unix',
    semester: 'ZS',
  });
  await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
});

it('shows a failed save and makes retry possible', async () => {
  mockedApi.mockRejectedValue(new Error('Нет связи с сервером'));
  const onSaved = vi.fn();
  render(<SubjectForm onClose={vi.fn()} onSaved={onSaved} />);
  await userEvent.type(screen.getByLabelText('Название'), 'Unix');
  await userEvent.click(screen.getByRole('button', { name: 'Добавить предмет' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Нет связи');
  expect(screen.getByRole('button', { name: 'Добавить предмет' })).toBeEnabled();
  expect(onSaved).not.toHaveBeenCalled();
});

it('sends an explicitly chosen autumn occurrence as UTC', async () => {
  mockedApi.mockResolvedValue([]);
  const onSaved = vi.fn();
  render(<TaskForm onClose={vi.fn()} onSaved={onSaved} />);
  await screen.findByLabelText('Название');
  await userEvent.type(screen.getByLabelText('Название'), 'Экзамен');
  fireEvent.change(screen.getByLabelText(/Дедлайн/), { target: { value: '2026-10-25T02:30' } });
  await userEvent.click(screen.getByRole('button', { name: 'Создать задачу' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Укажите первое или второе');
  await userEvent.selectOptions(
    screen.getByLabelText('Время повторяется при переводе часов'),
    'later',
  );
  await userEvent.click(screen.getByRole('button', { name: 'Создать задачу' }));
  const call = mockedApi.mock.calls.find(([path]) => path === '/tasks')!;
  expect(JSON.parse(call[1]!.body as string).due_at).toBe('2026-10-25T01:30:00Z');
  expect(onSaved).toHaveBeenCalledOnce();
});
