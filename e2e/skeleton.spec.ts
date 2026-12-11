import { test, expect } from '../frontend/e2e-fixtures';

test('AT-01: local setup, theme persistence and SPA deep link', async ({ page }) => {
  await page.request.post('http://127.0.0.1:18766/control', { data: { mode: 'unavailable' } });
  await page.request.patch('/api/v1/settings', {
    headers: { 'X-StudyOS-Client': 'local' },
    data: { onboarding_completed: false },
  });
  await page.goto('/');
  await expect(page.getByText('Сервер и база данных готовы')).toBeVisible();
  await page.getByRole('button', { name: 'Начать без AI' }).click();
  await page.request.post('http://127.0.0.1:18766/control', { data: { mode: 'ok' } });
  await expect(page.getByRole('heading', { name: 'Всё начинается здесь.' })).toBeVisible();
  await page.getByRole('link', { name: 'Настройки' }).click();
  await page.getByRole('button', { name: 'Тёмная' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Настройки' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect((await page.request.get('/api/v1/health')).status()).toBe(200);
});
