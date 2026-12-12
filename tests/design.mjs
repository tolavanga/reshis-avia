import { spawn } from 'node:child_process';
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { rmSync, writeFileSync } from 'node:fs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const port = 4174;
const usersFile = path.join(os.tmpdir(), `reshis-avia-design-${process.pid}.json`);
const child = spawn(process.execPath, [path.join(root, 'server.js'), '--host', '127.0.0.1', '--port', String(port)], {
  cwd: root, env: { ...process.env, USERS_FILE: usersFile }, stdio: ['ignore', 'pipe', 'pipe'],
});
let browser;
const consoleErrors = [];
const httpErrors = [];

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

function watch(page) {
  page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()); });
  page.on('response', response => { if (response.status() >= 400) httpErrors.push(`${response.status()} ${response.url()}`); });
}

async function noOverflow(page, width) {
  const dimensions = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, viewport: window.innerWidth }));
  assert.ok(dimensions.scroll <= dimensions.viewport, `Horizontal overflow at ${width}: ${JSON.stringify(dimensions)}`);
}

try {
  await waitForServer();
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  watch(page);
  await page.goto(`http://127.0.0.1:${port}`, { waitUntil: 'networkidle' });
  await noOverflow(page, 1440);
  await page.screenshot({ path: path.join(root, 'tests', 'design-desktop.png'), fullPage: false });

  await page.getByRole('link', { name: 'Рассчитать спрос', exact: true }).click();
  await page.waitForTimeout(700);
  assert.equal(await page.evaluate(() => location.hash), '#forecast-form');
  const formVisible = await page.locator('#forecast-form').evaluate(element => {
    const rect = element.getBoundingClientRect();
    return rect.top >= 0 && rect.top < window.innerHeight;
  });
  assert.ok(formVisible, 'Main CTA did not reveal the forecast form');

  const mainNav = page.getByRole('navigation', { name: 'Основная навигация' });
  await mainNav.getByRole('link', { name: 'Возможности', exact: true }).click();
  await page.waitForTimeout(650);
  assert.equal(await page.evaluate(() => location.hash), '#features');
  await mainNav.getByRole('link', { name: 'Маршруты', exact: true }).click();
  await page.waitForTimeout(700);
  assert.equal(await page.evaluate(() => location.hash), '#routes');
  await page.getByRole('button', { name: 'Рассчитать маршрут Москва — Калининград' }).click();
  assert.equal(await page.getByLabel('Пункт назначения').inputValue(), 'Калининград');
  assert.equal(await page.getByLabel('Цена билета, ₽').inputValue(), '7500');

  const shiftBefore = await page.evaluate(() => document.documentElement.style.getPropertyValue('--hero-shift'));
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(100);
  await page.evaluate(() => window.scrollTo(0, 500));
  await page.waitForTimeout(150);
  const shiftAfter = await page.evaluate(() => document.documentElement.style.getPropertyValue('--hero-shift'));
  assert.notEqual(shiftAfter, shiftBefore, 'Parallax did not update');
  const cloudAnimations = await page.evaluate(() => document.getAnimations().filter(animation => animation.effect?.target?.classList?.contains('cloud')).length);
  assert.ok(cloudAnimations >= 2, 'Cloud animations are missing');

  await page.locator('.stats-section').scrollIntoViewIfNeeded();
  await page.waitForTimeout(1300);
  assert.equal(await page.locator('[data-count="155"]').innerText(), '155');
  await page.locator('#routes').scrollIntoViewIfNeeded();
  await page.waitForTimeout(750);
  await page.screenshot({ path: path.join(root, 'tests', 'design-full.png'), fullPage: true });

  await page.getByRole('button', { name: 'Регистрация' }).focus();
  const focusOutline = await page.getByRole('button', { name: 'Регистрация' }).evaluate(element => getComputedStyle(element).outlineStyle);
  assert.notEqual(focusOutline, 'none', 'Keyboard focus is not visible');
  await page.keyboard.press('Enter');
  await page.getByRole('dialog').waitFor();
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').waitFor({ state: 'hidden' });

  const resourceStats = await page.evaluate(() => {
    const resources = performance.getEntriesByType('resource');
    return { requests: resources.length, transferBytes: resources.reduce((sum, item) => sum + (item.transferSize || 0), 0) };
  });

  for (const width of [1024, 768, 375]) {
    await page.setViewportSize({ width, height: width === 375 ? 812 : 900 });
    await page.goto(`http://127.0.0.1:${port}`, { waitUntil: 'networkidle' });
    await noOverflow(page, width);
    if (width !== 1024) {
      await page.screenshot({ path: path.join(root, 'tests', `design-${width}.png`), fullPage: false });
    }
  }

  const reducedContext = await browser.newContext({ viewport: { width: 375, height: 812 }, reducedMotion: 'reduce' });
  const reduced = await reducedContext.newPage();
  watch(reduced);
  await reduced.goto(`http://127.0.0.1:${port}`, { waitUntil: 'networkidle' });
  assert.equal(await reduced.locator('.cloud-one').evaluate(element => getComputedStyle(element).display), 'none');
  await reduced.locator('#features').scrollIntoViewIfNeeded();
  const opacity = await reduced.locator('.feature-card').first().evaluate(element => getComputedStyle(element).opacity);
  assert.equal(opacity, '1');
  await reducedContext.close();

  assert.deepEqual(consoleErrors, [], 'Browser console errors');
  assert.deepEqual(httpErrors, [], 'HTTP errors');
  const report = {
    status: 'passed', desktop1440: true, desktop1024: true, tablet768: true, mobile375: true,
    mainCta: true, navigation: true, routeSelection: true, counters: true, cloudAnimations,
    parallax: true, keyboardDialog: true, visibleFocus: true, reducedMotion: true,
    horizontalOverflow: false, consoleErrors: 0, httpErrors: 0, ...resourceStats,
  };
  writeFileSync(path.join(root, 'tests', 'design-results.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
} finally {
  if (browser) await browser.close();
  child.kill();
  await new Promise(resolve => child.once('exit', resolve));
  rmSync(usersFile, { force: true });
}
