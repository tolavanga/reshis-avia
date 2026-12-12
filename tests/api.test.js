import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { rmSync } from 'node:fs';
import os from 'node:os';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const usersFile = path.join(os.tmpdir(), `reshis-avia-test-${process.pid}.json`);
process.env.USERS_FILE = usersFile;
const { server } = await import('../server.js');
let base;

before(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise(resolve => server.close(resolve));
  rmSync(usersFile, { force: true });
});

async function forecast(payload) {
  const response = await fetch(`${base}/api/forecast`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
  });
  return { status: response.status, body: await response.json() };
}

test('health reports 155 flights', async () => {
  const response = await fetch(`${base}/api/health`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: 'ok', flights: 155 });
});

test('median forecast follows the required formula and has nine scenarios', async () => {
  const { status, body } = await forecast({ origin: 'Москва', destination: 'Сочи', date: '2026-06-01', price: 9000 });
  assert.equal(status, 200);
  assert.equal(body.route, 'MOW-AER');
  assert.equal(body.seats, 900);
  assert.equal(body.willing, 801);
  assert.equal(body.buyers, 801);
  assert.equal(body.scenarios.length, 9);
  assert.equal(body.scenarios[4].willing, body.willing);
  for (const scenario of body.scenarios) {
    const expected = scenario.baseDemand - body.priceSensitivity * (body.price - body.basePrice);
    assert.ok(Math.abs(scenario.willing - expected) < 1e-9);
    assert.ok(scenario.buyers >= 0 && scenario.buyers <= body.seats);
  }
});

test('low price caps sales at seats', async () => {
  const { status, body } = await forecast({ origin: 'MOW', destination: 'AER', date: '2026-06-01', price: 5400 });
  assert.equal(status, 200);
  assert.ok(body.willing > body.seats);
  assert.equal(body.buyers, body.seats);
});

test('high price does not create negative sales', async () => {
  const { status, body } = await forecast({ origin: 'Москва', destination: 'Сочи', date: '2026-06-01', price: 18000 });
  assert.equal(status, 200);
  assert.ok(body.willing < 0);
  assert.equal(body.buyers, 0);
  assert.ok(body.scenarios.every(item => item.buyers >= 0));
});

test('unknown route, missing date, absent forecast date and invalid price return clear errors', async () => {
  let response = await forecast({ origin: 'Москва', destination: 'Казань', date: '2026-06-01', price: 9000 });
  assert.equal(response.status, 400);
  assert.match(response.body.error, /известные пункты/);
  response = await forecast({ origin: 'Сочи', destination: 'Москва', date: '2026-06-01', price: 9000 });
  assert.equal(response.status, 404);
  assert.match(response.body.error, /отсутствует в прогнозе/);
  response = await forecast({ origin: 'Москва', destination: 'Сочи', price: 9000 });
  assert.equal(response.status, 400);
  assert.match(response.body.error, /дату/);
  response = await forecast({ origin: 'Москва', destination: 'Сочи', date: '2026-07-02', price: 9000 });
  assert.equal(response.status, 404);
  assert.match(response.body.error, /1 июня по 1 июля/);
  response = await forecast({ origin: 'Москва', destination: 'Сочи', date: '2026-06-01', price: -1 });
  assert.equal(response.status, 400);
  assert.match(response.body.error, /положительным/);
});

test('registration, session, login validation and logout work', async () => {
  const email = `test-${process.pid}@example.com`;
  let response = await fetch(`${base}/api/auth/register`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Тест', email, password: 'secure-pass-123' }),
  });
  assert.equal(response.status, 201);
  const cookie = response.headers.get('set-cookie').split(';')[0];
  let body = await response.json();
  assert.equal(body.user.email, email);
  assert.equal(body.user.passwordHash, undefined);

  response = await fetch(`${base}/api/auth/me`, { headers: { Cookie: cookie } });
  body = await response.json();
  assert.equal(body.user.name, 'Тест');

  response = await fetch(`${base}/api/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'wrong-password' }),
  });
  assert.equal(response.status, 401);

  response = await fetch(`${base}/api/auth/logout`, { method: 'POST', headers: { Cookie: cookie } });
  assert.equal(response.status, 200);
  response = await fetch(`${base}/api/auth/me`, { headers: { Cookie: cookie } });
  body = await response.json();
  assert.equal(body.user, null);
});
