import { test, expect } from '../frontend/e2e-fixtures';
import { localToUtc } from '../frontend/src/lib/dates';

const headers = { 'X-StudyOS-Client': 'local' };

test.beforeEach(async ({ request }) => {
  const tasks = await (await request.get('/api/v1/tasks')).json();
  for (const task of tasks)
    await request.delete(`/api/v1/tasks/${task.id}?confirm=true`, { headers });
  for (const archived of [false, true]) {
    const subjects = await (await request.get(`/api/v1/subjects?archived=${archived}`)).json();
    for (const subject of subjects)
      await request.delete(`/api/v1/subjects/${subject.id}?confirm=true&mode=delete_all`, {
        headers,
      });
  }
  await request.patch('/api/v1/settings', { headers, data: { onboarding_completed: true } });
});

test('dashboard recent activity comes from saved changes and opens the real entities', async ({
  page,
  request,
}) => {
  const subject = await (
    await request.post('/api/v1/subjects', { headers, data: { name: 'Activity subject' } })
  ).json();
  const task = await (
    await request.post('/api/v1/tasks', {
      headers,
      data: { title: 'Activity task', subject_id: subject.id },
    })
  ).json();
  await page.goto('/');
  const activity = page.getByRole('region', { name: 'Последние изменения' });
  await activity.getByRole('button', { name: 'Activity task', exact: true }).click();
  await page.getByRole('dialog').getByLabel('Название', { exact: true }).fill('Activity updated');
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(
    activity.getByRole('button', { name: 'Activity updated', exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(
    activity.getByRole('button', { name: 'Activity updated', exact: true }),
  ).toBeVisible();
  expect((await (await request.get(`/api/v1/tasks/${task.id}`)).json()).title).toBe(
    'Activity updated',
  );
  await activity.getByRole('link', { name: 'Activity subject', exact: true }).click();
  await expect(page).toHaveURL(`/courses/${subject.id}`);
});

test('form validation, offline save failure, retry and literal user content', async ({
  page,
  request,
  context,
}) => {
  await page.goto('/courses');
  await page.getByRole('button', { name: 'Добавить предмет', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Название', { exact: true }).fill('   ');
  await dialog.getByRole('button', { name: 'Добавить предмет', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('Введите название');
  expect(await (await request.get('/api/v1/subjects')).json()).toEqual([]);
  const literalName = '<img src=x onerror="window.studyosXss=true">';
  await dialog.getByLabel('Название', { exact: true }).fill(literalName);
  await context.setOffline(true);
  await dialog.getByRole('button', { name: 'Добавить предмет', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('Нет связи с приложением');
  await expect(dialog.getByRole('button', { name: 'Добавить предмет', exact: true })).toBeEnabled();
  expect(await (await request.get('/api/v1/subjects')).json()).toEqual([]);
  await context.setOffline(false);
  await dialog.getByRole('button', { name: 'Добавить предмет', exact: true }).click();
  await expect(page.getByRole('link', { name: literalName, exact: true })).toBeVisible();
  expect(
    await page.evaluate(() => (window as unknown as Record<string, unknown>).studyosXss),
  ).toBeUndefined();
  expect(await page.locator('article img').count()).toBe(0);
  expect((await (await request.get('/api/v1/subjects')).json()).length).toBe(1);

  await page.getByRole('link', { name: 'Планировщик', exact: true }).click();
  await page.getByRole('button', { name: 'Новая задача', exact: true }).click();
  await dialog.getByLabel('Название', { exact: true }).fill('   ');
  await dialog.getByRole('button', { name: 'Создать задачу', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('Введите название задачи');
  await dialog.getByLabel('Название', { exact: true }).fill('Проверка валидации');
  await dialog.getByLabel(/Оценка времени/).fill('-1');
  expect(
    await dialog
      .getByLabel(/Оценка времени/)
      .evaluate((el: HTMLInputElement) => el.checkValidity()),
  ).toBe(false);
  await dialog.getByRole('button', { name: 'Создать задачу', exact: true }).click();
  expect(await (await request.get('/api/v1/tasks')).json()).toEqual([]);
  await dialog.getByLabel(/Оценка времени/).fill('');
  await dialog.getByLabel(/^Дедлайн/).fill('2026-03-29T02:30');
  await expect(dialog.getByRole('button', { name: 'Создать задачу', exact: true })).toBeDisabled();
  await expect(
    dialog.getByText('Этого местного времени не существует.', { exact: false }),
  ).toBeVisible();
  await dialog.getByLabel(/^Дедлайн/).fill('');
  await context.setOffline(true);
  await dialog.getByRole('button', { name: 'Создать задачу', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('Нет связи с приложением');
  await context.setOffline(false);
  await dialog.getByRole('button', { name: 'Создать задачу', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect((await (await request.get('/api/v1/tasks')).json()).length).toBe(1);
  await context.setOffline(true);
  await page.getByRole('link', { name: 'Предметы', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Нет связи с приложением');
  await context.setOffline(false);
  await page.getByRole('button', { name: 'Повторить', exact: true }).click();
  await expect(page.getByRole('link', { name: literalName, exact: true })).toBeVisible();
});

test('planner search, all period filters, subject filter and priority sort use saved data', async ({
  page,
  request,
}) => {
  await page.goto('/planner');
  const dates = await page.evaluate(() => {
    const calendar = (offset: number) => {
      const value = new Date();
      value.setDate(value.getDate() + offset);
      return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}T12:00`;
    };
    return {
      today: calendar(0),
      tomorrow: calendar(1),
      yesterday: calendar(-1),
      future: calendar(10),
    };
  });
  const a = await (
    await request.post('/api/v1/subjects', { headers, data: { name: 'Alpha' } })
  ).json();
  const b = await (
    await request.post('/api/v1/subjects', { headers, data: { name: 'Beta' } })
  ).json();
  for (const task of [
    { title: 'Today high', due_at: localToUtc(dates.today), subject_id: a.id, priority: 'high' },
    {
      title: 'Tomorrow low',
      due_at: localToUtc(dates.tomorrow),
      subject_id: b.id,
      priority: 'low',
    },
    { title: 'Overdue medium', due_at: localToUtc(dates.yesterday), subject_id: a.id },
    { title: 'Future medium', due_at: localToUtc(dates.future), subject_id: b.id },
    { title: 'Finished', status: 'done', due_at: localToUtc(dates.today) },
  ])
    await request.post('/api/v1/tasks', { headers, data: task });
  await page.reload();
  const titles = page.locator('.task-title');
  await expect(titles).toHaveText([
    'Overdue medium',
    'Today high',
    'Tomorrow low',
    'Future medium',
  ]);
  await page.getByRole('button', { name: 'Сегодня', exact: true }).click();
  await expect(titles).toHaveText(['Today high']);
  await page.getByRole('button', { name: '7 дней', exact: true }).click();
  await expect(titles).toHaveText(['Today high', 'Tomorrow low']);
  await page.getByRole('button', { name: 'Просрочены', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Overdue medium', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Tomorrow low', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Завершены', exact: true }).click();
  await expect(titles).toHaveText(['Finished']);
  await page.getByRole('button', { name: 'Все', exact: true }).click();
  await expect(titles).toHaveCount(5);
  await page.getByRole('button', { name: 'Активные', exact: true }).click();
  await page.getByLabel('Сортировка задач').selectOption('priority');
  await expect(titles).toHaveText([
    'Today high',
    'Overdue medium',
    'Future medium',
    'Tomorrow low',
  ]);
  await page.getByLabel('Фильтр по предмету').selectOption(b.id);
  await expect(titles).toHaveText(['Future medium', 'Tomorrow low']);
  await page.getByLabel('Поиск задач').fill('TOMORROW');
  await expect(titles).toHaveText(['Tomorrow low']);
});

test('editing a task preserves exact DST seconds and can clear every optional field', async ({
  page,
  request,
}) => {
  const a = await (
    await request.post('/api/v1/subjects', { headers, data: { name: 'First' } })
  ).json();
  const b = await (
    await request.post('/api/v1/subjects', { headers, data: { name: 'Second' } })
  ).json();
  const task = await (
    await request.post('/api/v1/tasks', {
      headers,
      data: {
        title: 'Edit every field',
        subject_id: a.id,
        description: 'Details',
        estimate_minutes: 60,
        priority: 'high',
        due_at: '2026-10-25T00:30:45Z',
      },
    })
  ).json();
  await page.goto('/planner');
  await page.getByRole('button', { name: 'Edit every field', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(
    dialog.getByRole('combobox', { name: 'Время повторяется при переводе часов' }),
  ).toHaveValue('earlier');
  await dialog.getByLabel('Название', { exact: true }).fill('Edited');
  await dialog.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect((await (await request.get(`/api/v1/tasks/${task.id}`)).json()).due_at).toBe(
    '2026-10-25T00:30:45Z',
  );
  await page.getByRole('button', { name: 'Edited', exact: true }).click();
  await dialog.getByRole('combobox', { name: /^Предмет/ }).selectOption(b.id);
  await dialog.getByLabel(/^Описание/).fill('');
  await dialog.getByLabel(/^Дедлайн/).fill('');
  await dialog.getByLabel(/Оценка времени/).fill('');
  await dialog.getByRole('combobox', { name: 'Приоритет', exact: true }).selectOption('low');
  await dialog.getByRole('combobox', { name: 'Статус', exact: true }).selectOption('in_progress');
  await dialog.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(await (await request.get(`/api/v1/tasks/${task.id}`)).json()).toMatchObject({
    subject_id: b.id,
    description: null,
    due_at: null,
    estimate_minutes: null,
    priority: 'low',
    status: 'in_progress',
  });
  await page.getByRole('button', { name: 'Edited', exact: true }).click();
  await dialog.getByRole('combobox', { name: /^Предмет/ }).selectOption('');
  await dialog.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect((await (await request.get(`/api/v1/tasks/${task.id}`)).json()).subject_id).toBeNull();
});

test('settings connection check, all themes and 404 return links work', async ({ page }) => {
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Тёмная', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.screenshot({ path: '../test-results/settings-dark.png', fullPage: true });
  await page.getByRole('button', { name: 'Светлая', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.getByRole('button', { name: 'Системная', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  const health = page.waitForResponse('**/api/v1/health');
  await page.getByRole('button', { name: 'Проверить', exact: true }).click();
  expect((await health).status()).toBe(200);
  await expect(page.getByText('Доступна', { exact: true })).toBeVisible();
  await page.goto('/not-a-route');
  await expect(page.getByRole('heading', { name: 'Страница не найдена' })).toBeVisible();
  await page.getByRole('link', { name: 'Вернуться к обзору', exact: true }).click();
  await expect(page).toHaveURL('/');
  await page.goto('/courses/00000000-0000-0000-0000-000000000001');
  await expect(page.getByRole('alert')).toContainText('Предмет не найден');
  await page.getByRole('link', { name: 'К предметам', exact: true }).click();
  await expect(page).toHaveURL('/courses');
});

test('mobile keyboard skips the closed navigation and Escape closes an open menu', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const menu = page.getByRole('button', { name: 'Открыть меню', exact: true });
  await menu.focus();
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => !!document.activeElement?.closest('aside'))).toBe(false);
  await menu.click();
  await page.getByRole('link', { name: 'Предметы', exact: true }).focus();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
  await expect(menu).toBeFocused();
  await menu.click();
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(page.getByRole('button', { name: 'Закрыть меню' })).toHaveCount(0);
});

test('AT-02: create, rename, search, archive and restore a subject without losing tasks', async ({
  page,
  request,
}) => {
  await page.goto('/courses');
  await page.getByRole('button', { name: 'Добавить предмет', exact: true }).click();
  await page.getByLabel('Название', { exact: true }).fill('Počítačové siete');
  await page.getByLabel(/Семестр/).fill('ZS 2026/27');
  await page.getByLabel(/Описание/).fill('Сети и протоколы');
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Добавить предмет', exact: true })
    .click();
  await expect(page.getByRole('link', { name: 'Počítačové siete' })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Редактировать Počítačové siete', exact: true }).click();
  await page.getByLabel('Название', { exact: true }).fill('Počítačové siete II');
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Počítačové siete II', exact: true })).toBeVisible();
  const [subject] = await (await request.get('/api/v1/subjects')).json();
  await request.post('/api/v1/tasks', {
    headers,
    data: { title: 'Сохранённая практика', subject_id: subject.id },
  });
  await page.getByLabel('Поиск предметов').fill('SIE');
  await expect(page.getByRole('link', { name: 'Počítačové siete II', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Архивировать Počítačové siete II', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Počítačové siete II', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Архив', exact: true }).click();
  await page.getByRole('button', { name: 'Восстановить Počítačové siete II', exact: true }).click();
  await page.getByRole('button', { name: 'Активные', exact: true }).click();
  await page.getByRole('link', { name: 'Počítačové siete II', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Сохранённая практика', exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Počítačové siete II' })).toBeVisible();
});

test('AT-09: tomorrow deadline survives reload, updates dashboard and can be completed/reopened/deleted', async ({
  page,
  request,
}) => {
  const subject = await (
    await request.post('/api/v1/subjects', { headers, data: { name: 'Unix' } })
  ).json();
  // Get tomorrow from the browser's Bratislava calendar, independent of the host timezone.
  await page.goto('/planner');
  const tomorrow = await page.evaluate(() => {
    const value = new Date();
    value.setDate(value.getDate() + 1);
    return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}T09:30`;
  });
  await page.getByRole('button', { name: 'Новая задача', exact: true }).click();
  await page.getByLabel('Название', { exact: true }).fill('Подготовить shell-скрипт');
  await page
    .getByRole('dialog')
    .getByLabel(/^Предмет/)
    .selectOption(subject.id);
  await page.getByLabel(/^Дедлайн/).fill(tomorrow);
  await page.getByRole('combobox', { name: 'Приоритет', exact: true }).selectOption('high');
  await page.getByLabel(/Оценка времени/).fill('45');
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Создать задачу', exact: true })
    .click();
  await expect(
    page.getByRole('button', { name: 'Подготовить shell-скрипт', exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(page.getByText('Завтра', { exact: true })).toBeVisible();
  const [saved] = await (await request.get('/api/v1/tasks')).json();
  expect(saved.due_at).toBe(localToUtc(tomorrow));
  await page
    .getByRole('button', { name: 'Редактировать задачу Подготовить shell-скрипт', exact: true })
    .click();
  await page.getByLabel('Название', { exact: true }).fill('Готовим скрипт');
  await page.getByRole('combobox', { name: 'Статус', exact: true }).selectOption('in_progress');
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await expect(page.getByText('В работе', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Обзор', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Ближайшие дедлайны' })).toBeVisible();
  await expect(
    page.locator('.dashboard-columns').getByText('Готовим скрипт', { exact: true }),
  ).toHaveCount(2);
  await page.getByRole('button', { name: 'Выполнить: Готовим скрипт', exact: true }).click();
  await expect(
    page.locator('.dashboard-columns').getByText('Готовим скрипт', { exact: true }),
  ).toHaveCount(0);
  await page.getByRole('link', { name: 'Планировщик', exact: true }).click();
  await page.getByRole('button', { name: 'Завершены', exact: true }).click();
  await page.getByRole('button', { name: 'Вернуть в работу: Готовим скрипт', exact: true }).click();
  await expect(page.getByText('Готовим скрипт', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Активные', exact: true }).click();
  await page.getByRole('button', { name: 'Удалить задачу Готовим скрипт', exact: true }).click();
  await page.getByRole('button', { name: 'Отмена', exact: true }).click();
  expect((await (await request.get('/api/v1/tasks')).json()).length).toBe(1);
  await page.getByRole('button', { name: 'Удалить задачу Готовим скрипт', exact: true }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Удалить задачу', exact: true })
    .click();
  await expect(page.getByRole('button', { name: 'Готовим скрипт', exact: true })).toHaveCount(0);
});

test('subject deletion requires a content choice; both modes work', async ({ page, request }) => {
  for (const mode of ['keep_tasks', 'delete_all']) {
    const subject = await (
      await request.post('/api/v1/subjects', { headers, data: { name: `Subject ${mode}` } })
    ).json();
    const task = await (
      await request.post('/api/v1/tasks', {
        headers,
        data: { title: `Task ${mode}`, subject_id: subject.id },
      })
    ).json();
    await page.goto(`/courses/${subject.id}`);
    await page.getByRole('button', { name: 'Удалить предмет', exact: true }).click();
    await expect(
      page.getByRole('dialog').getByRole('button', { name: 'Удалить предмет', exact: true }),
    ).toBeDisabled();
    await page
      .getByLabel(
        mode === 'keep_tasks'
          ? 'Сохранить задачи без предмета'
          : 'Удалить всё содержимое, включая задачи',
      )
      .check();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'Удалить предмет', exact: true })
      .click();
    await expect(page).toHaveURL('/courses');
    const result = await request.get(`/api/v1/tasks/${task.id}`);
    if (mode === 'keep_tasks') expect((await result.json()).subject_id).toBeNull();
    else expect(result.status()).toBe(404);
  }
});

test('DST deadline: ambiguous autumn hour is explicit and survives editing', async ({
  page,
  request,
}) => {
  await page.goto('/planner');
  await page.getByRole('button', { name: 'Новая задача', exact: true }).click();
  await page.getByLabel('Название', { exact: true }).fill('DST практика');
  await page.getByLabel(/^Дедлайн/).fill('2026-10-25T02:30');
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Создать задачу', exact: true })
    .click();
  await expect(page.getByRole('alert')).toContainText('Укажите первое или второе');
  await page.getByLabel('Время повторяется при переводе часов').selectOption('later');
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Создать задачу', exact: true })
    .click();
  await page
    .getByRole('button', { name: 'Редактировать задачу DST практика', exact: true })
    .click();
  await expect(page.getByLabel(/^Дедлайн/)).toHaveValue('2026-10-25T02:30');
  await expect(page.getByLabel('Время повторяется при переводе часов')).toHaveValue('later');
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect((await (await request.get('/api/v1/tasks')).json())[0].due_at).toBe(
    '2026-10-25T01:30:00Z',
  );
});

test('responsive desktop/mobile UI, keyboard dialog and no external services', async ({
  page,
  request,
}) => {
  const externalRequests: string[] = [];
  page.on('request', (req) => {
    if (!req.url().startsWith('http://127.0.0.1:18765')) externalRequests.push(req.url());
  });
  const subject = await (
    await request.post('/api/v1/subjects', {
      headers,
      data: { name: 'Teoretická informatika', semester: 'ZS 2026/27', color: '#987cba' },
    })
  ).json();
  await request.post('/api/v1/tasks', {
    headers,
    data: {
      title: 'Повторить конечные автоматы',
      subject_id: subject.id,
      priority: 'high',
      due_at: new Date(Date.now() + 86400000).toISOString(),
      estimate_minutes: 40,
    },
  });
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Всё начинается здесь.' })).toBeVisible();
  await page.screenshot({ path: '../test-results/dashboard-desktop.png', fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: '../test-results/dashboard-mobile.png', fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('button', { name: 'Открыть меню' }).click();
  await page.getByRole('link', { name: 'Планировщик', exact: true }).click();
  await page.getByRole('button', { name: 'Новая задача', exact: true }).click();
  await expect(page.getByLabel('Название', { exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.screenshot({ path: '../test-results/planner-mobile.png', fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(externalRequests).toEqual([]);
});
