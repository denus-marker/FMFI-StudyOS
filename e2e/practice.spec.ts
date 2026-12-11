import { test, expect } from '../frontend/e2e-fixtures';
import { execFileSync } from 'node:child_process';
const headers = { 'X-StudyOS-Client': 'local' };
test('PDF → scored exam → review → verified backup', async ({ page, request }) => {
  await request.patch('/api/v1/settings', { headers, data: { onboarding_completed: true } });
  await request.post('http://127.0.0.1:18766/control', { data: { mode: 'ok' } });
  const { id } = await (
    await request.post('/api/v1/subjects', { headers, data: { name: 'Review lab' } })
  ).json();
  const buffer = execFileSync('../.venv/bin/python', [
    '-c',
    "import sys;sys.path[:0]=['../backend','../backend/tests'];from test_documents import pdf_bytes;sys.stdout.buffer.write(pdf_bytes(2))",
  ]);
  const { document: doc } = await (
    await request.post('/api/v1/documents', {
      headers,
      multipart: {
        subject_id: id,
        file: { name: 'Practice.pdf', mimeType: 'application/pdf', buffer },
      },
    })
  ).json();
  await expect
    .poll(async () => (await (await request.get('/api/v1/documents/' + doc.id)).json()).status)
    .toBe('ready');
  const press = async (name: string) => page.getByRole('button', { name, exact: true }).click();
  await page.goto('/quizzes?document=' + doc.id);
  await press('Создать из PDF');
  await press('Начать');
  await expect(page.getByRole('radio')).toHaveCount(15);
  for (const option of await page.getByRole('radio', { name: 'b', exact: true }).all())
    await option.check();
  await press('Проверить ответы');
  await expect(page.getByText('Результат · 100%')).toBeVisible();
  await page.reload();
  await expect(page.getByText('Результат · 100%')).toBeVisible();
  await page.goto('/quizzes?document=' + doc.id);
  await page.getByLabel('Тип вопросов').selectOption('open_answer');
  await press('Создать из PDF');
  await page
    .locator('.study-item')
    .filter({ hasText: 'Развёрнутый ответ' })
    .getByRole('button', { name: 'Начать' })
    .click();
  await expect(page.getByRole('textbox')).toHaveCount(5);
  for (const field of await page.getByRole('textbox').all()) await field.fill('STP');
  await press('Проверить ответы');
  await expect(page.getByText('Результат · 60%')).toBeVisible();
  await page.getByRole('spinbutton').first().fill('100');
  await page.getByRole('button', { name: 'Изменить оценку' }).first().click();
  await expect(page.getByText('Результат · 68%')).toBeVisible();
  await page.goto('/flashcards?document=' + doc.id);
  await press('Создать из PDF');
  await press('Показать ответ');
  await press('Again');
  await expect(page.getByText(/Следующее повторение/)).toBeVisible();
  await page.goto('/settings');
  const download = page.waitForEvent('download');
  await press('Скачать ZIP');
  const path = await (await download).path();
  await page.getByText('Восстановить из ZIP').click();
  await page.getByLabel('Архив StudyOS').setInputFiles(path!);
  await press('Проверить архив');
  await expect(page.getByRole('button', { name: 'Восстановить данные' })).toBeVisible();
});

test('language preference persists without changing study language', async ({ page, request }) => {
  await request.patch('/api/v1/settings', { headers, data: { onboarding_completed: true } });
  const before = await (await request.get('/api/v1/ai/settings')).json();
  await page.goto('/settings');
  await page.getByLabel('Язык интерфейса').selectOption('en');
  await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Flashcards', exact: true }).click();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Flashcards', exact: true })).toBeVisible();
  expect((await (await request.get('/api/v1/ai/settings')).json()).language).toBe(before.language);
});

test('study timer survives navigation and records a completed session', async ({
  page,
  request,
}) => {
  await request.patch('/api/v1/settings', { headers, data: { onboarding_completed: true } });
  await page.goto('/');
  await page.getByRole('button', { name: 'Начать таймер' }).click();
  await page.getByRole('link', { name: 'Статистика', exact: true }).click();
  await page.getByRole('button', { name: /Стоп ·/ }).click();
  await expect(page.getByRole('button', { name: 'Начать таймер' })).toBeVisible();
  await expect
    .poll(async () => (await (await request.get('/api/v1/stats/focus')).json()).seconds)
    .toBeGreaterThan(0);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Время занятий' })).toBeVisible();
});
