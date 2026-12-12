import { spawn } from 'node:child_process';
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { rmSync, writeFileSync } from 'node:fs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const port = 4173;
const usersFile = path.join(os.tmpdir(), `reshis-avia-browser-${process.pid}.json`);
const child = spawn(process.execPath, [path.join(root, 'server.js'), '--host', '127.0.0.1', '--port', String(port)], {
  cwd: root, env: { ...process.env, USERS_FILE: usersFile }, stdio: ['ignore', 'pipe', 'pipe'],
});
let browser;
const consoleErrors = [];
const unexpectedHttpErrors = [];

async function waitForServer() {
  for (let i = 0; i < 80; i += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/api/health`);
      if (response.ok) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  throw new Error('Server did not start');
}

async function runForecast(page) {
  const [response] = await Promise.all([
    page.waitForResponse(item => item.url().endsWith('/api/forecast') && item.request().method() === 'POST'),
    page.getByRole('button', { name: 'Рассчитать спрос' }).click(),
  ]);
  assert.equal(response.status(), 200);
  const body = await response.json();
  await page.locator('.metric-accent strong').waitFor();
  await page.locator('.recharts-bar-rectangle').first().waitFor({ state: 'attached' });
  const actual = await page.locator('.metric-accent strong').innerText();
  assert.equal(actual, new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 }).format(body.buyers));
  assert.equal(body.scenarios.length, 9);
  assert.equal(body.scenarios[4].willing, body.willing);
  return body;
}

try {
  await waitForServer();
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()); });
  page.on('response', response => { if (response.status() >= 400) unexpectedHttpErrors.push(`${response.status()} ${response.url()}`); });
  await page.goto(`http://127.0.0.1:${port}`, { waitUntil: 'networkidle' });
  assert.match(await page.title(), /Решись Авиа/);
  await runForecast(page);
  await page.screenshot({ path: path.join(root, 'tests', 'desktop.png'), fullPage: true });

  await page.getByLabel('Цена билета, ₽').fill('18000');
  const highPrice = await runForecast(page);
  assert.ok(highPrice.willing < 0, 'Test requires a negative intermediate model result');
  assert.equal(highPrice.buyers, 0);
  assert.equal(await page.locator('.metrics-grid .metric').nth(1).locator('strong').innerText(), '0');
  assert.equal(await page.locator('.chart-footnote strong').innerText(), '0');
  assert.match(await page.locator('.chart-wrap').getAttribute('aria-label'), /медиана 0,/);
  assert.equal(await page.locator('.recharts-bar-rectangle').count(), 9);
  assert.doesNotMatch(await page.locator('.chart-wrap').innerText(), /[−-]\s*\d/);
  assert.match(await page.locator('.recharts-yAxis').textContent(), /900/);
  await page.screenshot({ path: path.join(root, 'tests', 'high-price.png'), fullPage: true });

  await page.getByRole('button', { name: 'Регистрация' }).click();
  await page.getByLabel('Имя').fill('Тестовый пользователь');
  const email = `browser-${process.pid}@example.com`;
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Пароль').fill('secure-pass-123');
  await page.getByRole('button', { name: 'Создать аккаунт' }).click();
  await page.getByText('Тестовый пользователь').waitFor();
  await page.reload({ waitUntil: 'networkidle' });
  await page.getByText('Тестовый пользователь').waitFor();
  await page.getByRole('button', { name: 'Выйти' }).click();
  await page.getByRole('button', { name: 'Регистрация' }).waitFor();

  await page.getByLabel('Цена билета, ₽').fill('-5');
  await page.getByRole('button', { name: 'Рассчитать спрос' }).click();
  await page.getByRole('alert').getByText(/Цена должна быть положительным числом/).waitFor();

  const mobile = await context.newPage();
  mobile.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()); });
  mobile.on('response', response => { if (response.status() >= 400) unexpectedHttpErrors.push(`${response.status()} ${response.url()}`); });
  await mobile.setViewportSize({ width: 375, height: 812 });
  await mobile.goto(`http://127.0.0.1:${port}`, { waitUntil: 'networkidle' });
  await runForecast(mobile);
  const overflow = await mobile.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  assert.equal(overflow, false, 'Mobile page has horizontal overflow');
  await mobile.screenshot({ path: path.join(root, 'tests', 'mobile.png'), fullPage: true });

  assert.deepEqual(consoleErrors, [], 'Browser console errors');
  assert.deepEqual(unexpectedHttpErrors, [], 'Unexpected HTTP errors');
  const report = { status: 'passed', desktop: true, mobile375: true, forecast: true, chartScenarios: 9, registration: true, sessionReload: true, logout: true, validation: true, consoleErrors: 0, httpErrors: 0 };
  writeFileSync(path.join(root, 'tests', 'browser-results.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
} finally {
  if (browser) await browser.close();
  child.kill();
  await new Promise(resolve => child.once('exit', resolve));
  rmSync(usersFile, { force: true });
}
