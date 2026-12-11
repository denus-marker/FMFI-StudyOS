import { test, expect } from '../frontend/e2e-fixtures';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const headers = { 'X-StudyOS-Client': 'local' };
const pdf = () =>
  execFileSync('../.venv/bin/python', [
    '-c',
    `import sys;sys.path[:0]=['../backend','../backend/tests'];from test_documents import pdf_bytes;sys.stdout.buffer.write(pdf_bytes())`,
  ]);

test('M2: main menu to PDF Library, real picker upload, subject filter, read and delete', async ({
  page,
  request,
}, testInfo) => {
  await request.patch('/api/v1/settings', { headers, data: { onboarding_completed: true } });
  await page.goto('/');
  await page.getByRole('link', { name: 'PDF-библиотека', exact: true }).click();
  await expect(page).toHaveURL('/library');
  await expect(page.getByRole('heading', { name: 'PDF Library', exact: true })).toBeVisible();
  const upload = page.getByRole('button', { name: 'Загрузить PDF', exact: true });
  await expect(upload).toBeVisible();
  await expect(upload).toBeDisabled();

  for (const name of ['Library menu subject', 'Library other subject']) {
    await page.getByRole('button', { name: 'Добавить предмет', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Название', { exact: true }).fill(name);
    await dialog.getByRole('button', { name: 'Добавить предмет', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByLabel('Предмет для загрузки и просмотра')).toBeVisible();
  }
  const subject = page.getByLabel('Предмет для загрузки и просмотра');
  await subject.selectOption({ label: 'Library menu subject' });
  await expect(upload).toBeEnabled();
  const payload = pdf();
  const path = testInfo.outputPath('menu-lecture.pdf');
  writeFileSync(path, payload);
  const chooser = page.waitForEvent('filechooser');
  await upload.click();
  await (await chooser).setFiles(path);
  const lecture = page.getByRole('link', { name: 'menu-lecture.pdf', exact: true });
  await expect(lecture).toBeVisible();
  await expect(page.getByText('30 стр. · Готово', { exact: true })).toBeVisible({
    timeout: 15_000,
  });
  await page.screenshot({ path: '../test-results/pdf-library-desktop.png', fullPage: true });
  await subject.selectOption({ label: 'Library other subject' });
  await expect(lecture).toHaveCount(0);
  await expect(page.getByText('В этом предмете пока нет лекций.', { exact: true })).toBeVisible();
  await subject.selectOption('');
  await expect(lecture).toBeVisible();
  await expect(page.getByRole('link', { name: 'Library menu subject', exact: true })).toBeVisible();
  await lecture.click();
  const docId = new URL(page.url()).pathname.split('/').pop();
  expect((await request.get(`/api/v1/documents/${docId}/file`)).ok()).toBeTruthy();
  expect(await (await request.get(`/api/v1/documents/${docId}/file`)).body()).toEqual(payload);
  await expect(page.locator('canvas')).toHaveAttribute('data-rendered', 'true');
  const number = page.getByLabel('Номер страницы', { exact: true });
  await expect(number).toHaveValue('1');
  await page.getByRole('button', { name: 'Вперёд', exact: true }).click();
  await expect(number).toHaveValue('2');
  await expect(page.locator('canvas')).toHaveAttribute('aria-label', 'Оригинал страницы 2');
  await expect(page.locator('canvas')).toHaveAttribute('data-rendered', 'true');
  await page.getByRole('button', { name: 'Назад', exact: true }).click();
  await expect(number).toHaveValue('1');
  await number.fill('12');
  await expect(page).toHaveURL(`/documents/${docId}?page=12`);
  await expect(page.locator('canvas')).toHaveAttribute('aria-label', 'Оригинал страницы 12');
  await expect(page.locator('canvas')).toHaveAttribute('data-rendered', 'true');
  await page.reload();
  await expect(number).toHaveValue('12');
  await expect(page.locator('canvas')).toHaveAttribute('data-rendered', 'true');
  await page.getByRole('link', { name: 'PDF-библиотека', exact: true }).click();
  await expect(lecture).toBeVisible();
  page.once('dialog', (dialog) => dialog.dismiss());
  await page.getByRole('button', { name: 'Удалить лекцию menu-lecture.pdf', exact: true }).click();
  await expect(lecture).toBeVisible();
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Удалить лекцию menu-lecture.pdf', exact: true }).click();
  await expect(lecture).toHaveCount(0);
  await page.reload();
  await expect(lecture).toHaveCount(0);
  expect((await request.get(`/api/v1/documents/${docId}/file`)).status()).toBe(404);
  const subjects = await (await request.get('/api/v1/subjects')).json();
  for (const item of subjects.filter((s: { name: string }) => s.name.startsWith('Library '))) {
    await request.delete(`/api/v1/subjects/${item.id}?confirm=true&mode=delete_all`, { headers });
  }
});

test('M2: PDF Library is reachable from mobile menu and empty state creates a real subject', async ({
  page,
  request,
}) => {
  for (const archived of [false, true]) {
    for (const subject of await (
      await request.get(`/api/v1/subjects?archived=${archived}`)
    ).json()) {
      await request.delete(`/api/v1/subjects/${subject.id}?confirm=true&mode=delete_all`, {
        headers,
      });
    }
  }
  await request.patch('/api/v1/settings', { headers, data: { onboarding_completed: true } });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Открыть меню', exact: true }).click();
  await page.getByRole('link', { name: 'PDF-библиотека', exact: true }).click();
  await expect(page).toHaveURL('/library');
  await expect(page.getByRole('button', { name: 'Открыть меню', exact: true })).toBeVisible();
  await expect(page.getByText('Сначала добавь предмет', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Загрузить PDF', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Загрузить PDF', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Добавить предмет', exact: true }).click();
  await page.getByRole('dialog').getByLabel('Название', { exact: true }).fill('Mobile PDF subject');
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Добавить предмет', exact: true })
    .click();
  await page
    .getByLabel('Предмет для загрузки и просмотра')
    .selectOption({ label: 'Mobile PDF subject' });
  await expect(page.getByRole('button', { name: 'Загрузить PDF', exact: true })).toBeEnabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await page.screenshot({ path: '../test-results/pdf-library-mobile.png', fullPage: true });
  const [subject] = await (await request.get('/api/v1/subjects')).json();
  await request.delete(`/api/v1/subjects/${subject.id}?confirm=true&mode=delete_all`, { headers });
});
test('M2: upload, render page 12, search, notes, reload, deduplicate and delete original', async ({
  page,
  request,
}) => {
  const subject = await (
    await request.post('/api/v1/subjects', { headers, data: { name: 'PDF E2E' } })
  ).json();
  await request.patch('/api/v1/settings', { headers, data: { onboarding_completed: true } });
  await page.goto(`/courses/${subject.id}`);
  const payload = pdf();
  await page
    .getByLabel('Загрузить PDF', { exact: true })
    .setInputFiles({ name: 'lecture.pdf', mimeType: 'application/pdf', buffer: payload });
  await expect(page.getByRole('link', { name: 'lecture.pdf', exact: true })).toBeVisible();
  await expect
    .poll(async () => {
      const docs = await (await request.get(`/api/v1/documents?subject_id=${subject.id}`)).json();
      return docs[0]?.status;
    })
    .toBe('ready');
  const [doc] = await (await request.get(`/api/v1/documents?subject_id=${subject.id}`)).json();
  await page.goto(`/documents/${doc.id}?page=12`);
  await expect(page.locator('canvas')).toHaveAttribute('data-rendered', 'true');
  await expect(page.getByLabel('Номер страницы', { exact: true })).toHaveValue('12');
  await page.getByRole('link', { name: 'К предмету', exact: false }).count();
  await page.screenshot({ path: '../test-results/pdf-page12.png', fullPage: true });
  await page.getByRole('tab', { name: 'Текст и заметки', exact: true }).click();
  await page.getByLabel('Поиск в PDF', { exact: true }).fill('needle24');
  await page.getByRole('button', { name: 'Страница 24', exact: true }).click();
  await expect(page.getByLabel('Номер страницы', { exact: true })).toHaveValue('24');
  await page.getByLabel('Масштаб', { exact: true }).selectOption('0.75');
  await expect(page.locator('canvas')).toHaveAttribute('data-rendered', 'true');
  await page.getByLabel('Изучено', { exact: true }).check();
  await page.getByLabel('Заголовок заметки', { exact: true }).fill('Saved source');
  await page.getByLabel('Markdown', { exact: true }).fill('<script>window.bad=true</script>');
  await page.getByRole('button', { name: 'Сохранить заметку', exact: true }).click();
  await expect(page.getByText('Сохранено', { exact: true })).toBeVisible();
  await page.getByLabel('Markdown', { exact: true }).fill('Autosaved text');
  await expect
    .poll(async () => {
      const n = await (await request.get(`/api/v1/notes?document_id=${doc.id}`)).json();
      return n[0]?.body_md;
    })
    .toBe('Autosaved text');
  await page.reload();
  await page.getByRole('tab', { name: 'Текст и заметки', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Saved source · стр. 24', exact: true }),
  ).toBeVisible();
  await page.goto(`/courses/${subject.id}`);
  await page
    .getByLabel('Загрузить PDF', { exact: true })
    .setInputFiles({ name: 'renamed.pdf', mimeType: 'application/pdf', buffer: payload });
  await expect(page.getByRole('alert')).toContainText('уже есть');
  expect(
    (await (await request.get(`/api/v1/documents?subject_id=${subject.id}`)).json()).length,
  ).toBe(1);
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Удалить лекцию lecture.pdf', exact: true }).click();
  await expect(page.getByRole('link', { name: 'lecture.pdf', exact: true })).toHaveCount(0);
  await page.reload();
  await expect(page.getByText('Источник удалён', { exact: true })).toBeVisible();
  expect((await request.get(`/api/v1/documents/${doc.id}/file`)).status()).toBe(404);
  await request.delete(`/api/v1/subjects/${subject.id}?confirm=true&mode=delete_all`, { headers });
});
test('M2: corrupt upload is a safe error and library stays usable', async ({ page, request }) => {
  const subject = await (
    await request.post('/api/v1/subjects', { headers, data: { name: 'Invalid PDF' } })
  ).json();
  await request.patch('/api/v1/settings', { headers, data: { onboarding_completed: true } });
  await page.goto('/');
  await page.getByRole('link', { name: 'PDF-библиотека', exact: true }).click();
  await page.getByLabel('Предмет для загрузки и просмотра').selectOption(subject.id);
  await page.getByLabel('Загрузить PDF', { exact: true }).setInputFiles({
    name: 'fake.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('not a PDF'),
  });
  await expect(page.getByRole('alert')).toContainText('отклонён');
  expect(
    (await (await request.get(`/api/v1/documents?subject_id=${subject.id}`)).json()).length,
  ).toBe(0);
  await request.delete(`/api/v1/subjects/${subject.id}?confirm=true&mode=delete_all`, { headers });
});
