// Opt-in real Ollama browser smoke. Uses temporary data, never the user's database.
import { chromium, expect } from '../frontend/node_modules/@playwright/test/index.mjs';
import { spawn, execFileSync } from 'node:child_process';
import {
  mkdtempSync,
  mkdirSync,
  rmSync,
  writeFileSync,
  openSync,
  closeSync,
  readFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const temp = mkdtempSync(join(tmpdir(), 'studyos-live-ui-'));
const output = join(root, 'test-results');
mkdirSync(output, { recursive: true });
const url = 'http://127.0.0.1:18875';
const logPath = join(temp, 'server.log');
const log = openSync(logPath, 'w');
const server = spawn(join(root, '.venv/bin/python'), ['-m', 'app.run'], {
  cwd: join(root, 'backend'),
  env: {
    ...process.env,
    DATA_DIR: join(temp, 'data'),
    APP_HOST: '127.0.0.1',
    APP_PORT: '18875',
    AUTO_EMBED: 'false',
    OPEN_BROWSER: 'false',
  },
  stdio: ['ignore', log, log],
});
let browser;
const report = { provider: 'real Ollama, Chromium UI', checks: [] };
try {
  await expect
    .poll(
      async () => {
        if (server.exitCode !== null) throw new Error(readFileSync(logPath, 'utf8'));
        try {
          return (await fetch(`${url}/api/v1/health`)).status;
        } catch {
          return 0;
        }
      },
      { timeout: 15000 },
    )
    .toBe(200);
  const health = await (await fetch(`${url}/api/v1/health/ai`)).json();
  if (!health.chat_ready || !health.embed_ready)
    throw new Error(
      'Install and start Ollama with qwen3:4b + embeddinggemma first. No models are downloaded by this check.',
    );
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  await page.getByRole('button', { name: 'Начать учёбу', exact: true }).click();
  await page.getByRole('link', { name: 'PDF-библиотека', exact: true }).click();
  await page.getByRole('button', { name: 'Добавить предмет', exact: true }).click();
  await page
    .getByRole('dialog')
    .getByLabel('Название', { exact: true })
    .fill('Real local AI smoke');
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Добавить предмет', exact: true })
    .click();
  await page
    .getByLabel('Предмет для загрузки и просмотра')
    .selectOption({ label: 'Real local AI smoke' });
  const pdf = execFileSync(join(root, '.venv/bin/python'), [
    '-c',
    `import io,sys
from reportlab.pdfgen.canvas import Canvas
b=io.BytesIO();c=Canvas(b,invariant=1)
for text in ['Spanning Tree Protocol (STP) prevents switching loops by creating a loop-free tree.', 'STP elects a root bridge with the lowest bridge ID. Switches exchange BPDUs.', 'Redundant ports are blocked to prevent broadcast storms. STP activates a backup path if a link fails.']:
 for i,start in enumerate(range(0,len(text),80)): c.drawString(40,760-i*24,text[start:start+80])
 c.showPage()
c.save();sys.stdout.buffer.write(b.getvalue())`,
  ]);
  const path = join(temp, 'STP-live-ui.pdf');
  writeFileSync(path, pdf);
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Загрузить PDF', exact: true }).click();
  await (await chooser).setFiles(path);
  await expect(page.getByText('3 стр. · Готово', { exact: true })).toBeVisible({ timeout: 15000 });
  await page.getByRole('link', { name: 'STP-live-ui.pdf', exact: true }).click();
  const docId = new URL(page.url()).pathname.split('/').pop();
  const panel = page.getByRole('region', { name: 'Объяснение PDF' });
  await panel.getByLabel('По страницу', { exact: true }).fill('3');
  console.log('Real UI: generating Slovak explanation for pages 1–3...');
  await panel.getByRole('button', { name: 'Explain · Объяснить', exact: true }).click();
  await expect(panel.getByRole('heading', { name: 'Hlavná myšlienka', exact: true })).toBeVisible({
    timeout: 180000,
  });
  await expect(panel.getByRole('heading', { name: 'Kontrolné otázky', exact: true })).toBeVisible();
  await expect(
    panel.getByRole('list', { name: 'Источники' }).getByRole('link').first(),
  ).toBeVisible();
  await page.screenshot({ path: join(output, 'm3-real-explanation.png'), fullPage: true });
  report.checks.push(
    'UI subject creation, picker upload, real Slovak explanation with examples and questions',
  );
  const source = panel.getByRole('list', { name: 'Источники' }).getByRole('link').first();
  const sourceUrl = await source.getAttribute('href');
  await source.click();
  await expect(page).toHaveURL(new RegExp(sourceUrl.replace('?', '\\?') + '$'));
  await expect(page.locator('canvas')).toHaveAttribute('data-rendered', 'true');
  await page.reload();
  await expect(panel.getByRole('heading', { name: 'Hlavná myšlienka', exact: true })).toBeVisible();
  await panel.getByRole('button', { name: 'Спросить подробнее', exact: true }).click();
  const conversation = page.getByRole('region', { name: 'Диалог Tutor' });
  await expect(conversation.locator('.assistant')).toHaveCount(1);
  for (const [language, question] of [
    ['ru', 'Объясни, зачем STP блокирует избыточные пути.'],
    ['uk', 'Поясни ще раз, що станеться при відмові активного з’єднання.'],
  ]) {
    console.log(`Real UI: RAG follow-up in ${language}...`);
    await page.getByLabel('Язык объяснения', { exact: true }).selectOption(language);
    await page.getByLabel('Вопрос по лекции', { exact: true }).fill(question);
    const before = await conversation.locator('.assistant').count();
    await page.getByRole('button', { name: 'Спросить Tutor', exact: true }).click();
    await expect(conversation.locator('.assistant')).toHaveCount(before + 1, { timeout: 180000 });
    await expect(conversation.locator('.assistant').last().getByRole('link').first()).toBeVisible();
    report.checks.push(`real cited RAG follow-up, language=${language}`);
  }
  await page.reload();
  await expect(conversation.locator('.assistant')).toHaveCount(3);
  await page.screenshot({ path: join(output, 'm3-real-tutor.png'), fullPage: true });
  expect(errors).toEqual([]);
  report.checks.push(
    'source opened rendered physical PDF page; explanation/chat survived browser reload; no pageerror',
  );
  report.document = docId;
  writeFileSync(join(output, 'm3-real-ui-report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
} catch (error) {
  console.error(readFileSync(logPath, 'utf8').slice(-5000));
  throw error;
} finally {
  await browser?.close();
  server.kill('SIGTERM');
  await new Promise((done) => {
    if (server.exitCode !== null) done();
    else server.once('exit', done);
  });
  closeSync(log);
  rmSync(temp, { recursive: true, force: true });
}
