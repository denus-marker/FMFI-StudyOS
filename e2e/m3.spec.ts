import { test, expect } from '../frontend/e2e-fixtures';
import { execFileSync } from 'node:child_process';

const headers = { 'X-StudyOS-Client': 'local' };
const control = 'http://127.0.0.1:18766/control';

test.beforeEach(async ({ request }) => {
  await request.post(control, { data: { mode: 'ok', reset: true } });
  await request.patch('/api/v1/settings', { headers, data: { onboarding_completed: true } });
});
test.afterEach(async ({ request }) => {
  await request.post(control, { data: { mode: 'ok' } });
});

async function seed(
  request: import('../frontend/node_modules/@playwright/test').APIRequestContext,
) {
  const subject = await (
    await request.post('/api/v1/subjects', { headers, data: { name: 'M3 test subject' } })
  ).json();
  const buffer = execFileSync('../.venv/bin/python', [
    '-c',
    `import sys;sys.path[:0]=['../backend','../backend/tests'];from test_documents import pdf_bytes;sys.stdout.buffer.write(pdf_bytes())`,
  ]);
  const result = await request.post('/api/v1/documents', {
    headers,
    multipart: {
      subject_id: subject.id,
      file: { name: 'STP-M3.pdf', mimeType: 'application/pdf', buffer },
    },
  });
  const doc = (await result.json()).document;
  await expect
    .poll(async () => (await (await request.get(`/api/v1/documents/${doc.id}`)).json()).status)
    .toBe('ready');
  return { subject, doc };
}

test('M3 AT-05: Explain selected slides, validated sources, saved note, history and follow-up', async ({
  page,
  request,
}) => {
  const { subject, doc } = await seed(request);
  await page.goto(`/documents/${doc.id}?page=1`);
  const panel = page.getByRole('region', { name: 'Объяснение PDF' });
  await expect(panel.getByRole('button', { name: 'Explain · Объяснить' })).toBeVisible();
  await panel.getByLabel('По страницу', { exact: true }).fill('3');
  await panel.getByRole('button', { name: 'Explain · Объяснить' }).click();
  await expect(panel.getByRole('heading', { name: 'Hlavná myšlienka' })).toBeVisible();
  const refs = panel.getByRole('list', { name: 'Источники' });
  await expect(refs.getByRole('link')).toHaveCount(3);
  await refs.getByRole('link', { name: 'STP-M3.pdf · стр. 3', exact: true }).click();
  await expect(page).toHaveURL(`/documents/${doc.id}?page=3`);
  await expect(page.locator('canvas')).toHaveAttribute('data-rendered', 'true');
  await expect(page.getByLabel('Номер страницы')).toHaveValue('3');
  await page.reload();
  await expect(panel.getByRole('heading', { name: 'Hlavná myšlienka' })).toBeVisible();
  await panel.getByRole('button', { name: 'Сохранить заметку', exact: true }).click();
  await expect(panel.getByRole('button', { name: 'Заметка сохранена', exact: true })).toBeVisible();
  expect(
    (await (await request.get(`/api/v1/notes?document_id=${doc.id}`)).json())[0].body_md,
  ).toContain('STP');
  await panel.getByRole('button', { name: 'Спросить подробнее', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'AI Tutor', exact: true })).toBeVisible();
  await expect(
    page
      .getByRole('region', { name: 'Диалог Tutor' })
      .getByRole('heading', { name: 'Hlavná myšlienka' }),
  ).toBeVisible();
  await page.getByLabel('Вопрос по лекции').fill('Explain STP again');
  await page.getByRole('button', { name: 'Спросить Tutor', exact: true }).click();
  await expect(page.locator('.chat-message.assistant')).toHaveCount(2);
  await page.screenshot({ path: '../test-results/m3-tutor-desktop.png', fullPage: true });
  await request.delete(`/api/v1/subjects/${subject.id}?confirm=true&mode=delete_all`, { headers });
});

test('M3: menu, scoped RAG, persisted conversation, new thread and missing evidence', async ({
  page,
  request,
}) => {
  const { subject, doc } = await seed(request);
  await page.goto('/');
  await page.getByRole('link', { name: 'AI Tutor', exact: true }).click();
  await page.getByLabel('Предмет Tutor', { exact: true }).selectOption(subject.id);
  await page.getByLabel('Лекция Tutor', { exact: true }).selectOption(doc.id);
  await page.getByLabel('Язык объяснения', { exact: true }).selectOption('ru');
  await page.getByLabel('Уровень объяснения', { exact: true }).selectOption('detailed');
  await page.getByLabel('Вопрос по лекции').fill('needle12 STP');
  await page.getByRole('button', { name: 'Спросить Tutor', exact: true }).click();
  const conversation = page.getByRole('region', { name: 'Диалог Tutor' });
  await expect(
    conversation.getByRole('heading', { name: 'Основная идея', exact: true }),
  ).toBeVisible();
  await expect(
    conversation.getByRole('link', { name: 'STP-M3.pdf · стр. 12', exact: true }),
  ).toBeVisible();
  const oldUrl = page.url();
  await page.reload();
  await expect(conversation.getByText('needle12 STP', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Новый диалог', exact: true }).click();
  await page.getByLabel('Язык объяснения', { exact: true }).selectOption('ru');
  await page.getByLabel('Лекция Tutor', { exact: true }).selectOption(doc.id);
  await page.getByLabel('Вопрос по лекции').fill('quantum bananas photosynthesis');
  await page.getByRole('button', { name: 'Спросить Tutor', exact: true }).click();
  await expect(conversation.getByText(/недостаточно данных/)).toBeVisible();
  await expect(conversation.getByRole('link')).toHaveCount(0);
  await page.goto(oldUrl);
  await expect(
    conversation.getByRole('heading', { name: 'Основная идея', exact: true }),
  ).toBeVisible();
  await request.delete(`/api/v1/subjects/${subject.id}?confirm=true&mode=delete_all`, { headers });
  await page.reload();
  await expect(conversation.getByText(/источник удалён/).first()).toBeVisible();
  await expect(conversation.getByRole('link')).toHaveCount(0);
});

test('M3: offline keyword search, failed generation, retry, cancellation and polling fallback', async ({
  page,
  request,
}) => {
  const { subject, doc } = await seed(request);
  await request.post(control, { data: { mode: 'unavailable' } });
  await page.goto(`/tutor?document=${doc.id}`);
  await expect(
    page.getByText('Ollama недоступна. PDF и поиск по словам работают.', { exact: true }),
  ).toBeVisible();
  await page.getByLabel('Вопрос по лекции').fill('needle12');
  await page.getByRole('button', { name: 'Поиск по словам', exact: true }).click();
  await expect(
    page
      .getByRole('region', { name: 'Результаты поиска по словам' })
      .getByRole('link', { name: 'STP-M3.pdf · стр. 12', exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Спросить Tutor', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Ollama недоступна');
  await page.getByLabel('Вопрос по лекции').fill('STP again');
  await expect(page.getByRole('button', { name: 'Спросить Tutor', exact: true })).toBeEnabled();
  await request.post(control, { data: { mode: 'slow' } });
  await page.getByRole('button', { name: 'Повторить запрос', exact: true }).click();
  await page.getByRole('button', { name: 'Отменить генерацию', exact: true }).click();
  await expect(page.getByText(/Отменено ·/)).toBeVisible();
  await request.post(control, { data: { mode: 'ok' } });
  await page.route('**/api/v1/jobs/*/events', (route) => route.abort());
  await page.getByRole('button', { name: 'Повторить запрос', exact: true }).click();
  await expect(page.locator('.chat-message.assistant')).toHaveCount(1);
  const threadId = new URL(page.url()).searchParams.get('thread');
  const saved = await (await request.get(`/api/v1/chats/${threadId}/messages`)).json();
  expect(saved.filter((message: { role: string }) => message.role === 'user')).toHaveLength(1);
  await request.delete(`/api/v1/subjects/${subject.id}?confirm=true&mode=delete_all`, { headers });
});

test('M3: mobile Tutor, model error and settings health', async ({ page, request }) => {
  const { subject, doc } = await seed(request);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Открыть меню', exact: true }).click();
  await page.getByRole('link', { name: 'AI Tutor', exact: true }).click();
  await page.getByLabel('Лекция Tutor', { exact: true }).selectOption(doc.id);
  await request.post(control, { data: { mode: 'model_error' } });
  await page.getByLabel('Вопрос по лекции').fill('STP');
  await page.getByRole('button', { name: 'Спросить Tutor', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('памяти');
  await page.getByLabel('Вопрос по лекции').fill('STP again');
  await expect(page.getByRole('button', { name: 'Спросить Tutor', exact: true })).toBeEnabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await page.screenshot({ path: '../test-results/m3-tutor-mobile.png', fullPage: true });
  await page.getByRole('button', { name: 'Открыть меню', exact: true }).click();
  await page.getByRole('link', { name: 'Настройки', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Локальный AI · Ollama' })).toBeVisible();
  await page.getByLabel('Язык объяснения').selectOption('uk');
  await page.getByRole('button', { name: 'Сохранить настройки AI' }).click();
  await expect(page.getByText('Настройки AI сохранены', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Язык объяснения')).toHaveValue('uk');
  await request.patch('/api/v1/ai/settings', {
    headers,
    data: {
      chat_model: 'qwen3:4b',
      embed_model: 'embeddinggemma',
      language: 'sk',
      level: 'simple',
    },
  });
  await request.delete(`/api/v1/subjects/${subject.id}?confirm=true&mode=delete_all`, { headers });
});
