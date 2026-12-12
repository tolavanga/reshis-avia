import { parse } from 'csv-parse/browser/esm/sync';
import forecastCsv from '../../data/my_forecast.csv?raw';
import routesCsv from '../../data/routes.csv?raw';

export type Scenario = {
  quantile: string;
  baseDemand: number;
  willing: number;
  buyers: number;
};

export type Forecast = {
  route: string;
  routeName: string;
  date: string;
  seats: number;
  price: number;
  basePrice: number;
  priceSensitivity: number;
  willing: number;
  buyers: number;
  scenarios: Scenario[];
};

export type User = { name: string; email: string };
export type AuthMode = 'login' | 'register';

type CsvRow = Record<string, string>;
type StoredUser = User & { salt: string; passwordHash: string; createdAt: string };
type Session = { email: string; expiresAt: number };

const USERS_KEY = 'reshis-avia-users';
const SESSION_KEY = 'reshis-avia-session';
const SESSION_DAYS = 7;
const PBKDF2_ITERATIONS = 120000;
const DEMO_USER = {
  name: 'Проверяющий турнира',
  email: 'demo@reshis-avia.ru',
  password: 'AviaCheck2026!',
};

const forecast = parse(forecastCsv, { columns: true, skip_empty_lines: true }) as CsvRow[];
const routes = parse(routesCsv, { columns: true, skip_empty_lines: true }) as CsvRow[];
const cities: Record<string, string> = {
  'москва': 'MOW', mow: 'MOW',
  'сочи': 'AER', aer: 'AER',
  'санкт-петербург': 'LED', 'санкт петербург': 'LED', led: 'LED',
  'калининград': 'KGD', kgd: 'KGD',
  'новосибирск': 'OVB', ovb: 'OVB',
  'минеральные воды': 'MRV', 'минводы': 'MRV', mrv: 'MRV',
};

export function calculateForecast(input: { origin: string; destination: string; date: string; price: number }): Forecast {
  const origin = cities[input.origin.trim().toLowerCase()];
  const destination = cities[input.destination.trim().toLowerCase()];
  if (!origin || !destination) throw new Error('Укажите известные пункты отправления и назначения');
  const routeCode = `${origin}-${destination}`;
  const route = routes.find(item => item.route === routeCode);
  if (!route) throw new Error(`Маршрут ${routeCode} отсутствует в прогнозе. Доступны только пять направлений из Москвы.`);
  if (!input.date) throw new Error('Укажите дату вылета');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) throw new Error('Дата должна быть в формате ГГГГ-ММ-ДД');
  if (!Number.isFinite(input.price) || input.price <= 0) throw new Error('Цена должна быть положительным числом');
  const row = forecast.find(item => item.route === routeCode && item.date === input.date);
  if (!row) throw new Error('Для этого рейса нет прогноза: выберите дату с 1 июня по 1 июля 2026 года');

  const basePrice = Number(route.base_price);
  const priceSensitivity = Number(route.price_sensitivity);
  const seats = Number(row.seats);
  const scenarios = Array.from({ length: 9 }, (_, index) => {
    const quantile = ((index + 1) / 10).toFixed(1);
    const baseDemand = Number(row[`${quantile}_base_demand`]);
    const willing = baseDemand - priceSensitivity * (input.price - basePrice);
    return { quantile, baseDemand, willing, buyers: Math.min(seats, Math.max(0, willing)) };
  });
  const median = scenarios[4];
  return {
    route: routeCode,
    routeName: route.name,
    date: input.date,
    seats,
    price: input.price,
    basePrice,
    priceSensitivity,
    willing: median.willing,
    buyers: median.buyers,
    scenarios,
  };
}

function bytesToBase64(bytes: ArrayBuffer | Uint8Array) {
  const array = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = '';
  array.forEach(byte => { binary += String.fromCharCode(byte); });
  return btoa(binary);
}

function base64ToBytes(value: string) {
  const binary = atob(value);
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}

async function hashPassword(password: string, salt: string) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: base64ToBytes(salt), iterations: PBKDF2_ITERATIONS },
    key,
    256,
  );
  return bytesToBase64(bits);
}

function readUsers(): StoredUser[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(USERS_KEY) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeUsers(users: StoredUser[]) {
  localStorage.setItem(USERS_KEY, JSON.stringify(users));
}

async function ensureUsers() {
  let users = readUsers();
  if (localStorage.getItem(USERS_KEY) !== null) return users;
  const salt = bytesToBase64(crypto.getRandomValues(new Uint8Array(16)));
  users = [{
    name: DEMO_USER.name,
    email: DEMO_USER.email,
    salt,
    passwordHash: await hashPassword(DEMO_USER.password, salt),
    createdAt: new Date().toISOString(),
  }];
  writeUsers(users);
  return users;
}

function publicUser(user: StoredUser): User {
  return { name: user.name, email: user.email };
}

function createSession(user: StoredUser) {
  const session: Session = { email: user.email, expiresAt: Date.now() + SESSION_DAYS * 24 * 3600 * 1000 };
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  return publicUser(user);
}

export function currentUser(): User | null {
  try {
    const session = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null') as Session | null;
    if (!session || session.expiresAt < Date.now()) return null;
    const user = readUsers().find(item => item.email === session.email);
    return user ? publicUser(user) : null;
  } catch {
    return null;
  }
}

export async function authenticate(mode: AuthMode, input: { name: string; email: string; password: string }): Promise<User> {
  const email = input.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Введите корректный email');
  if (input.password.length < 8) throw new Error('Пароль должен содержать не менее 8 символов');
  const users = await ensureUsers();

  if (mode === 'register') {
    const name = input.name.trim();
    if (name.length < 2) throw new Error('Введите имя (не менее 2 символов)');
    if (users.some(user => user.email === email)) throw new Error('Пользователь с таким email уже зарегистрирован');
    const salt = bytesToBase64(crypto.getRandomValues(new Uint8Array(16)));
    const user: StoredUser = {
      name,
      email,
      salt,
      passwordHash: await hashPassword(input.password, salt),
      createdAt: new Date().toISOString(),
    };
    users.push(user);
    writeUsers(users);
    return createSession(user);
  }

  const user = users.find(item => item.email === email);
  if (!user || await hashPassword(input.password, user.salt) !== user.passwordHash) {
    throw new Error('Неверный email или пароль');
  }
  return createSession(user);
}

export function logout() {
  localStorage.removeItem(SESSION_KEY);
}
