import { spawn } from 'node:child_process';
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const workspace = path.dirname(path.dirname(root));
const port = 4175;
const child = spawn(process.execPath, [path.join(root, 'server.js'), '--host', '127.0.0.1', '--port', String(port)], {
  cwd: root,
  stdio: ['ignore', 'pipe', 'pipe'],
});
let browser;
const consoleErrors = [];
const httpErrors = [];

async function waitForServer() {
  for (let i = 0; i < 80; i += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/`);
      if (response.ok) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  throw new Error('Static server did not start');
}

async function forecast(page, price) {
  if (price !== undefined) await page.getByLabel('Цена билета, ₽').fill(String(price));
  await page.getByRole('button', { name: 'Рассчитать спрос' }).click();
  await page.locator('.metric-accent strong').waitFor();
  return page.locator('.metric-accent strong').innerText();
}

try {
  await waitForServer();
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()); });
  page.on('response', response => { if (response.status() >= 400) httpErrors.push(`${response.status()} ${response.url()}`); });
  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'networkidle' });
  assert.match(await page.title(), /Решись Авиа/);

  assert.equal(await forecast(page), '806');
  assert.equal(await page.locator('.recharts-bar-rectangle').count(), 9);
  assert.equal(await forecast(page, 5400), '900');
  assert.equal(await forecast(page, 18000), '0');
  await page.screenshot({ path: path.join(workspace, 'pages-desktop.png'), fullPage: true });

  await page.getByLabel('Дата вылета').fill('2026-07-02');
  await page.getByRole('button', { name: 'Рассчитать спрос' }).click();
  await page.getByRole('alert').getByText(/с 1 июня по 1 июля 2026 года/).waitFor();

  await page.getByRole('button', { name: 'Войти' }).click();
  await page.getByLabel('Email').fill('demo@reshis-avia.ru');
  await page.getByLabel('Пароль').fill('AviaCheck2026!');
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await page.getByText('Проверяющий турнира').waitFor();
  await page.reload({ waitUntil: 'networkidle' });
  await page.getByText('Проверяющий турнира').waitFor();
  await page.getByRole('button', { name: 'Выйти' }).click();
  await page.getByRole('button', { name: 'Регистрация' }).waitFor();

  const mobile = await context.newPage();
  mobile.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()); });
  mobile.on('response', response => { if (response.status() >= 400) httpErrors.push(`${response.status()} ${response.url()}`); });
  await mobile.setViewportSize({ width: 375, height: 812 });
  await mobile.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'networkidle' });
  assert.equal(await forecast(mobile), '806');
  assert.equal(await mobile.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false);
  await mobile.screenshot({ path: path.join(workspace, 'pages-mobile.png'), fullPage: true });

  assert.deepEqual(consoleErrors, [], 'Browser console errors');
  assert.deepEqual(httpErrors, [], 'Unexpected HTTP errors');
  const report = {
    status: 'passed',
    medianForecast: 806,
    seatLimit: 900,
    negativeDemand: 0,
    scenarios: 9,
    invalidDate: true,
    demoLogin: true,
    sessionReload: true,
    logout: true,
    mobile375: true,
    consoleErrors: 0,
    httpErrors: 0,
  };
  console.log(JSON.stringify(report, null, 2));
} finally {
  if (browser) await browser.close();
  child.kill();
  await new Promise(resolve => child.once('exit', resolve));
}
