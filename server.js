import http from 'node:http';
import { readFileSync, existsSync, mkdirSync, writeFileSync, renameSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { parse } from 'csv-parse/sync';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.join(ROOT, 'dist');
const USERS_FILE = process.env.USERS_FILE || path.join(ROOT, 'storage', 'users.json');
const scrypt = promisify(scryptCallback);
const sessions = new Map();
let writeQueue = Promise.resolve();

function loadCsv(name) {
  return parse(readFileSync(path.join(ROOT, 'data', name), 'utf8'), { columns: true, skip_empty_lines: true });
}

const forecast = loadCsv('my_forecast.csv');
const routes = loadCsv('routes.csv');
const cities = {
  'москва': 'MOW', 'mow': 'MOW',
  'сочи': 'AER', 'aer': 'AER',
  'санкт-петербург': 'LED', 'санкт петербург': 'LED', 'led': 'LED',
  'калининград': 'KGD', 'kgd': 'KGD',
  'новосибирск': 'OVB', 'ovb': 'OVB',
  'минеральные воды': 'MRV', 'минводы': 'MRV', 'mrv': 'MRV',
};

function readUsers() {
  if (!existsSync(USERS_FILE)) return [];
  try {
    const parsed = JSON.parse(readFileSync(USERS_FILE, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveUsers(users) {
  mkdirSync(path.dirname(USERS_FILE), { recursive: true });
  const temp = `${USERS_FILE}.tmp`;
  writeFileSync(temp, JSON.stringify(users, null, 2), { mode: 0o600 });
  renameSync(temp, USERS_FILE);
}

function persistUsers(users) {
  writeQueue = writeQueue.then(() => saveUsers(users));
  return writeQueue;
}

function send(res, status, payload, extraHeaders = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...extraHeaders });
  res.end(JSON.stringify(payload));
}

function error(res, status, message) {
  send(res, status, { error: message });
}

async function readJson(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 65536) throw new Error('Слишком большой запрос');
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new Error('Некорректный JSON');
  }
}

function parseCookies(req) {
  return Object.fromEntries((req.headers.cookie || '').split(';').map(part => part.trim()).filter(Boolean).map(part => {
    const index = part.indexOf('=');
    return [decodeURIComponent(part.slice(0, index)), decodeURIComponent(part.slice(index + 1))];
  }));
}

function currentUser(req) {
  const token = parseCookies(req).avia_session;
  const session = token && sessions.get(token);
  if (!session || session.expires < Date.now()) return null;
  return session.user;
}

function sessionCookie(value, maxAge) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return `avia_session=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${secure}`;
}

function createSession(res, user) {
  const token = randomBytes(32).toString('hex');
  sessions.set(token, { user, expires: Date.now() + 7 * 24 * 3600 * 1000 });
  res.setHeader('Set-Cookie', sessionCookie(token, 604800));
}

async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const hash = await scrypt(password, salt, 64);
  return `${salt}:${hash.toString('hex')}`;
}

async function verifyPassword(password, stored) {
  const [salt, hex] = stored.split(':');
  const hash = await scrypt(password, salt, 64);
  const expected = Buffer.from(hex, 'hex');
  return expected.length === hash.length && timingSafeEqual(hash, expected);
}

function publicUser(user) {
  return { name: user.name, email: user.email };
}

async function handleAuth(req, res, url) {
  if (url.pathname === '/api/auth/me' && req.method === 'GET') {
    return send(res, 200, { user: currentUser(req) });
  }
  if (url.pathname === '/api/auth/logout' && req.method === 'POST') {
    const token = parseCookies(req).avia_session;
    if (token) sessions.delete(token);
    res.setHeader('Set-Cookie', sessionCookie('', 0));
    return send(res, 200, { ok: true });
  }
  if (!['POST'].includes(req.method) || !['/api/auth/register', '/api/auth/login'].includes(url.pathname)) {
    return error(res, 404, 'Метод авторизации не найден');
  }

  let body;
  try {
    body = await readJson(req);
  } catch (err) {
    return error(res, 400, err.message);
  }
  const email = String(body.email || '').trim().toLowerCase();
  const password = String(body.password || '');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return error(res, 400, 'Введите корректный email');
  if (password.length < 8) return error(res, 400, 'Пароль должен содержать не менее 8 символов');
  const users = readUsers();

  if (url.pathname === '/api/auth/register') {
    const name = String(body.name || '').trim();
    if (name.length < 2) return error(res, 400, 'Введите имя (не менее 2 символов)');
    if (users.some(user => user.email === email)) return error(res, 409, 'Пользователь с таким email уже зарегистрирован');
    const user = { name, email, passwordHash: await hashPassword(password), createdAt: new Date().toISOString() };
    users.push(user);
    await persistUsers(users);
    const result = publicUser(user);
    createSession(res, result);
    return send(res, 201, { user: result });
  }

  const user = users.find(item => item.email === email);
  if (!user || !(await verifyPassword(password, user.passwordHash))) {
    return error(res, 401, 'Неверный email или пароль');
  }
  const result = publicUser(user);
  createSession(res, result);
  return send(res, 200, { user: result });
}

function handleForecast(res, body) {
  const originName = String(body.origin || '').trim().toLowerCase();
  const destinationName = String(body.destination || '').trim().toLowerCase();
  const origin = cities[originName];
  const destination = cities[destinationName];
  if (!origin || !destination) return error(res, 400, 'Укажите известные пункты отправления и назначения');
  const routeCode = `${origin}-${destination}`;
  const route = routes.find(item => item.route === routeCode);
  if (!route) return error(res, 404, `Маршрут ${routeCode} отсутствует в прогнозе. Доступны только пять направлений из Москвы.`);
  if (!body.date) return error(res, 400, 'Укажите дату вылета');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(body.date)) return error(res, 400, 'Дата должна быть в формате ГГГГ-ММ-ДД');
  const price = Number(body.price);
  if (!Number.isFinite(price) || price <= 0) return error(res, 400, 'Цена должна быть положительным числом');
  const row = forecast.find(item => item.route === routeCode && item.date === body.date);
  if (!row) return error(res, 404, 'Для этого рейса нет прогноза: выберите дату с 1 июня по 1 июля 2026 года');

  const basePrice = Number(route.base_price);
  const sensitivity = Number(route.price_sensitivity);
  const seats = Number(row.seats);
  const scenarios = Array.from({ length: 9 }, (_, index) => {
    const quantile = (index + 1) / 10;
    const key = quantile.toFixed(1);
    const baseDemand = Number(row[`${key}_base_demand`]);
    const willing = baseDemand - sensitivity * (price - basePrice);
    return { quantile: key, baseDemand, willing, buyers: Math.min(seats, Math.max(0, willing)) };
  });
  const median = scenarios[4];
  send(res, 200, {
    route: routeCode,
    routeName: route.name,
    date: body.date,
    seats,
    price,
    basePrice,
    priceSensitivity: sensitivity,
    willing: median.willing,
    buyers: median.buyers,
    scenarios,
  });
}

const mime = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.ico': 'image/x-icon',
};

function serveStatic(res, url) {
  if (!existsSync(DIST)) return error(res, 503, 'Сначала выполните npm run build');
  const requested = decodeURIComponent(url.pathname);
  let file = path.join(DIST, requested === '/' ? 'index.html' : requested);
  if (!file.startsWith(DIST)) return error(res, 403, 'Недопустимый путь');
  if (!existsSync(file) || !file.includes('assets')) file = path.join(DIST, 'index.html');
  if (!existsSync(file)) return error(res, 404, 'Файл не найден');
  res.writeHead(200, { 'Content-Type': mime[path.extname(file)] || 'application/octet-stream' });
  res.end(readFileSync(file));
}

export const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname === '/api/health' && req.method === 'GET') return send(res, 200, { status: 'ok', flights: forecast.length });
    if (url.pathname === '/api/forecast' && req.method === 'POST') {
      try {
        return handleForecast(res, await readJson(req));
      } catch (err) {
        return error(res, 400, err.message || 'Некорректный запрос');
      }
    }
    if (url.pathname.startsWith('/api/auth/')) return await handleAuth(req, res, url);
    if (url.pathname.startsWith('/api/')) return error(res, 404, 'API-метод не найден');
    if (req.method !== 'GET' && req.method !== 'HEAD') return error(res, 405, 'Метод не поддерживается');
    return serveStatic(res, url);
  } catch (err) {
    console.error(err);
    return error(res, 500, 'Внутренняя ошибка сервера');
  }
});

function argument(name, fallback) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : fallback;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(argument('--port', process.env.PORT || 7100));
  const host = argument('--host', process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1');
  server.listen(port, host, () => {
    const address = server.address();
    console.log(`Решись Авиа: http://${host}:${typeof address === 'object' && address ? address.port : port}`);
  });
}
