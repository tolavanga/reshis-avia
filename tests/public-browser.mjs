import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeFileSync } from 'node:fs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const baseUrl = process.env.PUBLIC_URL || 'https://reshis-avia-production.up.railway.app';
const demoPassword = process.env.DEMO_PASSWORD;
if (!demoPassword) throw new Error('Set DEMO_PASSWORD for the public authentication test');

const consoleErrors = [];
const unexpectedHttpErrors = [];
let browser;

function observe(page) {
  page.on('console', message => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  page.on('response', response => {
    if (response.status() >= 400) unexpectedHttpErrors.push(`${response.status()} ${response.url()}`);
  });
}

async function runForecast(page) {
  const [response] = await Promise.all([
    page.waitForResponse(item => item.url().endsWith('/api/forecast') && item.request().method() === 'POST'),
    page.getByRole('button', { name: 'Рассчитать спрос' }).click(),
  ]);
  assert.equal(response.status(), 200);
  const body = await response.json();
  assert.equal(body.route, 'MOW-AER');
  assert.equal(body.date, '2026-06-12');
  assert.equal(body.seats, 900);
  assert.equal(body.willing, 806);
  assert.equal(body.buyers, 806);
  assert.equal(body.scenarios.length, 9);
  await page.locator('.metric-accent strong').waitFor();
  await page.locator('.recharts-bar-rectangle').first().waitFor();
  assert.equal(await page.locator('.recharts-bar-rectangle').count(), 9);
  const actual = await page.locator('.metric-accent strong').innerText();
  assert.equal(actual, new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 }).format(body.buyers));
}

try {
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  observe(page);
  await page.goto(baseUrl, { waitUntil: 'networkidle' });
  assert.match(await page.title(), /Решись Авиа/);
  await page.getByRole('button', { name: 'Войти', exact: true }).waitFor();
  assert.ok(await page.locator('.hero-visual img').evaluate(image => image.complete && image.naturalWidth > 0), 'Hero image did not load');
  assert.equal(await page.locator('.feature-card').count(), 3);
  assert.equal(await page.locator('.route-card').count(), 5);
  await runForecast(page);
  await page.screenshot({ path: path.join(root, 'tests', 'public-desktop.png'), fullPage: true });

  await page.getByLabel('Цена билета, ₽').fill('18000');
  const [highPriceResponse] = await Promise.all([
    page.waitForResponse(item => item.url().endsWith('/api/forecast') && item.request().method() === 'POST'),
    page.getByRole('button', { name: 'Рассчитать спрос' }).click(),
  ]);
  assert.equal(highPriceResponse.status(), 200);
  const highPrice = await highPriceResponse.json();
  assert.ok(highPrice.willing < 0, 'Test requires a negative intermediate model result');
  assert.equal(highPrice.buyers, 0);
  await page.locator('.metrics-grid .metric').nth(1).locator('strong').filter({ hasText: /^0$/ }).waitFor();
  assert.equal(await page.locator('.chart-footnote strong').innerText(), '0');
  assert.match(await page.locator('.chart-wrap').getAttribute('aria-label'), /медиана 0,/);
  assert.equal(await page.locator('.recharts-bar-rectangle').count(), 9);
  assert.doesNotMatch(await page.locator('.chart-wrap').innerText(), /[−-]\s*\d/);
  assert.match(await page.locator('.recharts-yAxis').textContent(), /900/);
  await page.screenshot({ path: path.join(root, 'tests', 'public-high-price.png'), fullPage: true });

  const registrationEmail = `public-${process.pid}-${Date.now()}@example.com`;
  await page.getByRole('button', { name: 'Регистрация' }).click();
  await page.getByLabel('Имя').fill('Проверка публикации');
  await page.getByLabel('Email').fill(registrationEmail);
  await page.getByLabel('Пароль').fill(demoPassword);
  await page.locator('.auth-dialog').getByRole('button', { name: 'Создать аккаунт' }).click();
  await page.getByText('Проверка публикации').waitFor();
  await page.reload({ waitUntil: 'networkidle' });
  await page.getByText('Проверка публикации').waitFor();
  await page.getByRole('button', { name: 'Выйти' }).click();
  await page.getByRole('button', { name: 'Регистрация' }).waitFor();

  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await page.getByLabel('Email').fill('demo@reshis-avia.ru');
  await page.getByLabel('Пароль').fill(demoPassword);
  await page.locator('.auth-dialog').getByRole('button', { name: 'Войти', exact: true }).click();
  await page.getByText('Проверяющий турнира').waitFor();
  await page.reload({ waitUntil: 'networkidle' });
  await page.getByText('Проверяющий турнира').waitFor();
  await page.getByRole('button', { name: 'Выйти' }).click();
  await page.getByRole('button', { name: 'Регистрация' }).waitFor();

  await page.getByLabel('Цена билета, ₽').fill('-5');
  await page.getByRole('button', { name: 'Рассчитать спрос' }).click();
  await page.getByRole('alert').getByText(/Цена должна быть положительным числом/).waitFor();

  await page.goto(`${baseUrl}/review`, { waitUntil: 'networkidle' });
  assert.match(await page.title(), /Решись Авиа/);
  await page.getByRole('button', { name: 'Рассчитать спрос' }).waitFor();

  const mobile = await context.newPage();
  observe(mobile);
  await mobile.setViewportSize({ width: 375, height: 812 });
  await mobile.goto(baseUrl, { waitUntil: 'networkidle' });
  await runForecast(mobile);
  const overflow = await mobile.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  assert.equal(overflow, false, 'Mobile page has horizontal overflow');
  await mobile.screenshot({ path: path.join(root, 'tests', 'public-mobile.png'), fullPage: true });

  assert.deepEqual(consoleErrors, [], 'Browser console errors');
  assert.deepEqual(unexpectedHttpErrors, [], 'Unexpected HTTP errors');
  const report = {
    status: 'passed',
    publicUrl: baseUrl,
    desktop: true,
    mobile375: true,
    newDesign: true,
    forecast806: true,
    chartScenarios: 9,
    registration: true,
    demoLogin: true,
    sessionReload: true,
    logout: true,
    validation: true,
    spaFallback: true,
    consoleErrors: 0,
    httpErrors: 0,
  };
  writeFileSync(path.join(root, 'tests', 'public-browser-results.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
} finally {
  if (browser) await browser.close();
}
