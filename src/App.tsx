import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import {
  AlertCircle, ArrowRight, Armchair, BarChart3, CalendarDays, CheckCircle2,
  ChevronRight, Gauge, Layers3, LoaderCircle, LogOut, MapPin, Plane,
  ShieldCheck, TrendingUp, UserRound, Users,
} from 'lucide-react';
import {
  Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer,
  Tooltip, XAxis, YAxis,
} from 'recharts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import heroImage from './assets/avia-hero.jpg';
import heroImageMobile from './assets/avia-hero-mobile.jpg';
import { authenticate, calculateForecast, currentUser, logout as clearSession } from '@/lib/static-api';
import type { AuthMode, Forecast, User } from '@/lib/static-api';
import './App.css';

const number = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 });
const money = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 });
const integer = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 });

const routeOptions = [
  { code: 'MOW–AER', city: 'Сочи', name: 'Москва — Сочи', price: 9000, note: 'Побережье Чёрного моря' },
  { code: 'MOW–LED', city: 'Санкт-Петербург', name: 'Москва — Санкт-Петербург', price: 5500, note: 'Культурная столица' },
  { code: 'MOW–KGD', city: 'Калининград', name: 'Москва — Калининград', price: 7500, note: 'Балтийское направление' },
  { code: 'MOW–OVB', city: 'Новосибирск', name: 'Москва — Новосибирск', price: 12000, note: 'Дальний маршрут' },
  { code: 'MOW–MRV', city: 'Минеральные Воды', name: 'Москва — Минеральные Воды', price: 8000, note: 'Курорты Кавказа' },
];

function reducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function scrollToId(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
}

export default function App() {
  const [origin, setOrigin] = useState('Москва');
  const [destination, setDestination] = useState('Сочи');
  const [date, setDate] = useState('2026-06-12');
  const [price, setPrice] = useState('9000');
  const [result, setResult] = useState<Forecast | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authMode, setAuthMode] = useState<AuthMode>('login');
  const [authOpen, setAuthOpen] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [authName, setAuthName] = useState('');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');

  useEffect(() => {
    setUser(currentUser());
  }, []);

  useEffect(() => {
    const reduce = reducedMotion();
    const revealItems = Array.from(document.querySelectorAll<HTMLElement>('[data-reveal]'));
    const counters = Array.from(document.querySelectorAll<HTMLElement>('[data-count]'));
    const counterFrames = new Set<number>();
    let revealObserver: IntersectionObserver | undefined;
    let counterObserver: IntersectionObserver | undefined;

    if (!reduce) {
      document.documentElement.classList.add('reveal-enabled');
      revealObserver = new IntersectionObserver(entries => {
        entries.forEach(entry => {
          if (entry.isIntersecting) {
            (entry.target as HTMLElement).classList.add('is-visible');
            revealObserver?.unobserve(entry.target);
          }
        });
      }, { threshold: 0.14, rootMargin: '0px 0px -30px' });
      revealItems.forEach(item => revealObserver?.observe(item));

      counterObserver = new IntersectionObserver(entries => {
        entries.forEach(entry => {
          if (!entry.isIntersecting) return;
          const element = entry.target as HTMLElement;
          const target = Number(element.dataset.count || 0);
          const started = performance.now();
          const tick = (now: number) => {
            const progress = Math.min(1, (now - started) / 1100);
            const eased = 1 - Math.pow(1 - progress, 3);
            element.textContent = integer.format(Math.round(target * eased));
            if (progress < 1) {
              const frame = requestAnimationFrame(tick);
              counterFrames.add(frame);
            }
          };
          element.textContent = '0';
          const frame = requestAnimationFrame(tick);
          counterFrames.add(frame);
          counterObserver?.unobserve(element);
        });
      }, { threshold: 0.5 });
      counters.forEach(counter => counterObserver?.observe(counter));
    }

    const root = document.documentElement;
    const header = document.querySelector<HTMLElement>('.app-header');
    let scrollFrame = 0;
    const updateScroll = () => {
      scrollFrame = 0;
      const y = window.scrollY;
      root.style.setProperty('--hero-shift', reduce ? '0px' : `${Math.min(y, 1000) * 0.1}px`);
      header?.classList.toggle('is-scrolled', y > 24);
    };
    const onScroll = () => {
      if (!scrollFrame) scrollFrame = requestAnimationFrame(updateScroll);
    };
    updateScroll();
    window.addEventListener('scroll', onScroll, { passive: true });

    return () => {
      revealObserver?.disconnect();
      counterObserver?.disconnect();
      counterFrames.forEach(frame => cancelAnimationFrame(frame));
      if (scrollFrame) cancelAnimationFrame(scrollFrame);
      window.removeEventListener('scroll', onScroll);
      document.documentElement.classList.remove('reveal-enabled');
    };
  }, []);

  async function calculate(event: FormEvent) {
    event.preventDefault();
    setError('');
    if (!origin.trim() || !destination.trim() || !date || !price || Number(price) <= 0) {
      setError('Заполните все поля. Цена должна быть положительным числом.');
      return;
    }
    setLoading(true);
    try {
      await new Promise(resolve => window.setTimeout(resolve, 80));
      setResult(calculateForecast({ origin, destination, date, price: Number(price) }));
      window.setTimeout(() => scrollToId('forecast-result'), 100);
    } catch (err) {
      setResult(null);
      setError(err instanceof Error ? err.message : 'Не удалось рассчитать прогноз');
    } finally {
      setLoading(false);
    }
  }

  function openAuth(mode: AuthMode) {
    setAuthMode(mode);
    setAuthError('');
    setAuthOpen(true);
  }

  async function submitAuth(event: FormEvent) {
    event.preventDefault();
    setAuthError('');
    setAuthLoading(true);
    try {
      setUser(await authenticate(authMode, { name: authName, email: authEmail, password: authPassword }));
      setAuthOpen(false);
      setAuthPassword('');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Ошибка авторизации');
    } finally {
      setAuthLoading(false);
    }
  }

  function logout() {
    clearSession();
    setUser(null);
  }

  function chooseRoute(city: string, basePrice: number) {
    setOrigin('Москва');
    setDestination(city);
    setPrice(String(basePrice));
    setError('');
    scrollToId('forecast-form');
  }

  const median = result?.scenarios.find(item => item.quantile === '0.5');

  return (
    <div className="app-shell min-h-[100dvh]" id="top">
      <header className="app-header">
        <div className="header-inner">
          <a className="brand" href="#top" aria-label="Решись Авиа — на главную">
            <span className="brand-mark" aria-hidden="true"><Plane size={23} strokeWidth={1.9} /></span>
            <span>
              <span className="brand-name">Решись Авиа</span>
              <span className="brand-subtitle">Центр динамического ценообразования</span>
            </span>
          </a>
          <nav className="main-nav" aria-label="Основная навигация">
            <a href="#forecast-form">Прогноз</a>
            <a href="#features">Возможности</a>
            <a href="#routes">Маршруты</a>
          </nav>
          {user ? (
            <div className="auth-area">
              <div className="hidden text-right sm:block">
                <div className="text-sm font-semibold">{user.name}</div>
                <div className="user-email">{user.email}</div>
              </div>
              <Button variant="outline" className="header-auth-button" onClick={logout}>
                <LogOut size={16} /> Выйти
              </Button>
            </div>
          ) : (
            <div className="auth-area">
              <Button variant="ghost" className="header-login" onClick={() => openAuth('login')}>Войти</Button>
              <Button variant="outline" className="header-auth-button" onClick={() => openAuth('register')} aria-label="Регистрация">
                <UserRound size={16} /> <span>Регистрация</span>
              </Button>
            </div>
          )}
        </div>
      </header>

      <main>
        <section className="hero" aria-labelledby="hero-title">
          <div className="hero-visual" aria-hidden="true">
            <img src={heroImage} srcSet={`${heroImageMobile} 1024w, ${heroImage} 2048w`} sizes="100vw" alt="" fetchPriority="high" />
          </div>
          <div className="hero-shade" aria-hidden="true" />
          <div className="cloud cloud-one" aria-hidden="true" />
          <div className="cloud cloud-two" aria-hidden="true" />
          <div className="hero-inner">
            <div className="hero-copy-block">
              <div className="hero-kicker"><span /> Прогноз на основе машинного обучения</div>
              <h1 id="hero-title">Цена меняется.<br /><span>Спрос понятен.</span></h1>
              <p className="hero-copy">Проверьте, сколько пассажиров захотят купить билет и сколько мест удастся продать при выбранной цене. Девять сценариев — в одном понятном прогнозе.</p>
              <div className="hero-actions">
                <a className="primary-cta" href="#forecast-form">
                  Рассчитать спрос <ArrowRight size={19} />
                </a>
                <a className="secondary-cta" href="#routes">Выбрать маршрут</a>
              </div>
              <div className="hero-proof">
                <ShieldCheck size={19} />
                <span>Собственный прогноз AutoGluon · данные с 1 июня по 1 июля 2026 года</span>
              </div>
            </div>

            <section className="forecast-form" id="forecast-form" aria-labelledby="form-title">
              <div className="section-heading">
                <div className="form-icon" aria-hidden="true"><Plane size={21} /></div>
                <div>
                  <h2 id="form-title">Параметры рейса</h2>
                  <p>Настройте маршрут и цену — как при бронировании.</p>
                </div>
              </div>
              <form onSubmit={calculate} noValidate>
                <div className="form-fields">
                  <div className="field-group">
                    <Label htmlFor="origin">Пункт отправления</Label>
                    <div className="input-with-icon"><MapPin size={17} /><Input id="origin" list="cities" value={origin} onChange={e => setOrigin(e.target.value)} placeholder="Например, Москва" autoComplete="off" /></div>
                  </div>
                  <div className="field-group">
                    <Label htmlFor="destination">Пункт назначения</Label>
                    <div className="input-with-icon"><MapPin size={17} /><Input id="destination" list="cities" value={destination} onChange={e => setDestination(e.target.value)} placeholder="Например, Сочи" autoComplete="off" /></div>
                  </div>
                  <datalist id="cities">
                    <option value="Москва" /><option value="Сочи" /><option value="Санкт-Петербург" />
                    <option value="Калининград" /><option value="Новосибирск" /><option value="Минеральные Воды" />
                  </datalist>
                  <div className="field-group">
                    <Label htmlFor="date">Дата вылета</Label>
                    <div className="input-with-icon"><CalendarDays size={17} /><Input id="date" type="date" min="2026-06-01" max="2026-07-01" value={date} onChange={e => setDate(e.target.value)} /></div>
                  </div>
                  <div className="field-group">
                    <Label htmlFor="price">Цена билета, ₽</Label>
                    <Input id="price" type="number" min="1" step="100" inputMode="numeric" value={price} onChange={e => setPrice(e.target.value)} />
                  </div>
                </div>
                {error && <div className="error-message" role="alert"><AlertCircle size={18} />{error}</div>}
                <Button type="submit" className="calculate-button" disabled={loading}>
                  {loading ? <LoaderCircle className="animate-spin" size={19} /> : <TrendingUp size={19} />}
                  {loading ? 'Рассчитываем…' : 'Рассчитать спрос'}
                  {!loading && <ArrowRight size={18} />}
                </Button>
              </form>
              <div className="formula-note">
                <span><CheckCircle2 size={15} /> 9 сценариев спроса</span>
                <span><CheckCircle2 size={15} /> Учёт доступных мест</span>
              </div>
            </section>
          </div>
          <a className="scroll-hint" href="#forecast-result" aria-label="Перейти к результату прогноза"><span />Результат прогноза</a>
        </section>

        <section className="forecast-section" id="forecast-result" aria-labelledby="forecast-section-title">
          <div className="section-container">
            <div className="section-title-row" data-reveal>
              <div>
                <div className="section-kicker">Персональный расчёт</div>
                <h2 id="forecast-section-title">От цены — к понятному решению</h2>
              </div>
              <p>Медиана показывает основной прогноз, а остальные квантили помогают увидеть диапазон возможного спроса.</p>
            </div>
            <section className="results-panel" aria-live="polite" aria-labelledby="results-title">
              {!result && !loading && (
                <div className="empty-state">
                  <div className="empty-icon" aria-hidden="true"><BarChart3 size={34} /></div>
                  <div>
                    <h3 id="results-title">Здесь появится ваш прогноз</h3>
                    <p>Укажите рейс и цену в форме выше. Мы покажем число желающих, прогноз продаж и девять сценариев на графике.</p>
                  </div>
                  <Button type="button" className="empty-action" onClick={() => scrollToId('forecast-form')}>Заполнить форму <ArrowRight size={17} /></Button>
                </div>
              )}
              {loading && (
                <div className="empty-state loading-state"><LoaderCircle className="animate-spin" size={38} /><h3>Анализируем рейс</h3><p>Сопоставляем цену, расписание и сценарии спроса.</p></div>
              )}
              {result && !loading && (
                <div className="result-content">
                  <div className="result-topline">
                    <div>
                      <div className="result-route-code">{result.route}</div>
                      <h3 id="results-title">{result.routeName}</h3>
                      <p>{new Date(`${result.date}T12:00:00`).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' })} · {money.format(result.price)} ₽</p>
                    </div>
                    <div className="status-badge"><CheckCircle2 size={16} /> Рейс найден</div>
                  </div>

                  <div className="metrics-grid">
                    <div className="metric"><Armchair size={21} /><span>Мест на рейсе</span><strong>{number.format(result.seats)}</strong><small>доступная вместимость</small></div>
                    <div className="metric"><Users size={21} /><span>Желают купить</span><strong>{number.format(Math.max(0, result.willing))}</strong><small>{result.willing < 0 ? 'медиана 0.5 · спрос исчерпан' : 'медиана 0.5'}</small></div>
                    <div className="metric metric-accent"><TrendingUp size={21} /><span>Прогноз продаж</span><strong>{number.format(result.buyers)}</strong><small>{result.willing > result.seats ? 'есть ограничение по местам' : 'с учётом доступных мест'}</small></div>
                  </div>

                  <div className="chart-section">
                    <div className="chart-header">
                      <div><h4>Распределение спроса</h4><p>Сколько человек захотят купить билет в каждом сценарии</p></div>
                      <div className="chart-legend"><span><i className="legend-bar" />Желают</span><span><i className="legend-line" />Места</span></div>
                    </div>
                    <div className="chart-wrap" role="img" aria-label={`График девяти сценариев спроса; медиана ${number.format(Math.max(0, result.willing))}, мест ${result.seats}`}>
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={result.scenarios.map(item => ({ ...item, willing: Math.max(0, item.willing) }))} margin={{ top: 18, right: 12, left: 0, bottom: 0 }}>
                          <CartesianGrid vertical={false} stroke="#dce5e7" strokeDasharray="3 5" />
                          <XAxis dataKey="quantile" tickLine={false} axisLine={false} tick={{ fill: '#465e69', fontSize: 12 }} />
                          <YAxis domain={[0, Math.max(result.seats, ...result.scenarios.map(item => Math.max(0, item.willing)))]} tickLine={false} axisLine={false} width={48} tick={{ fill: '#465e69', fontSize: 12 }} />
                          <Tooltip
                            cursor={{ fill: '#edf3f3' }}
                            formatter={(value) => [number.format(Number(value)), 'Желают купить']}
                            labelFormatter={label => `Квантиль ${label}`}
                            contentStyle={{ border: '1px solid #cad8db', borderRadius: 10, background: '#f7fafc', color: '#142c3c' }}
                          />
                          <ReferenceLine y={result.seats} stroke="#b15b3f" strokeWidth={2} strokeDasharray="6 4" label={{ value: `Места: ${result.seats}`, fill: '#873c2b', fontSize: 12, position: 'insideTopLeft' }} />
                          <Bar dataKey="willing" radius={[6, 6, 0, 0]} maxBarSize={48} isAnimationActive={false}>
                            {result.scenarios.map(item => <Cell key={item.quantile} fill={item.quantile === '0.5' ? '#087f78' : '#82b9b5'} />)}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                    <div className="chart-footnote">Медиана на графике: <strong>{number.format(Math.max(0, median?.willing ?? 0))}</strong> — совпадает с основным расчётом.</div>
                  </div>

                  <div className="calculation-details">
                    <span>Базовая цена {money.format(result.basePrice)} ₽</span>
                    <span>Чувствительность {result.priceSensitivity}</span>
                    <span>0.5_base_demand = {number.format(median?.baseDemand ?? 0)}</span>
                  </div>
                </div>
              )}
            </section>
          </div>
        </section>

        <section className="features-section" id="features">
          <div className="section-container">
            <div className="section-title-row" data-reveal>
              <div>
                <div className="section-kicker">Как работает сервис</div>
                <h2>Не просто число, а диапазон решений</h2>
              </div>
              <p>Модель связывает маршрут, дату, цену и вместимость самолёта. Вы видите не только ожидание, но и ограничения расчёта.</p>
            </div>
            <div className="features-grid">
              <article className="feature-card" data-reveal>
                <div className="feature-icon"><Gauge size={25} /></div>
                <h3>Цена влияет на спрос</h3>
                <p>Для каждого направления учитывается базовая цена и собственная ценовая чувствительность пассажиров.</p>
                <span className="feature-detail">Индивидуально для маршрута</span>
              </article>
              <article className="feature-card" data-reveal>
                <div className="feature-icon"><Layers3 size={25} /></div>
                <h3>Девять сценариев</h3>
                <p>Квантили от 0,1 до 0,9 показывают осторожный, основной и оптимистичный варианты развития спроса.</p>
                <span className="feature-detail">Медиана и неопределённость</span>
              </article>
              <article className="feature-card" data-reveal>
                <div className="feature-icon"><Armchair size={25} /></div>
                <h3>Реальные ограничения</h3>
                <p>Продажи не превышают число кресел, а отрицательный спрос не превращается в невозможный отрицательный результат.</p>
                <span className="feature-detail">Проверенные граничные случаи</span>
              </article>
            </div>
          </div>
        </section>

        <section className="stats-section" aria-label="Статистика прогноза">
          <div className="stats-grid section-container" data-reveal>
            <div className="stat"><strong><span data-count="155">155</span></strong><span>рейсов в прогнозе</span></div>
            <div className="stat"><strong><span data-count="5">5</span></strong><span>направлений из Москвы</span></div>
            <div className="stat"><strong><span data-count="9">9</span></strong><span>сценариев для каждого рейса</span></div>
            <div className="stat"><strong><span data-count="31">31</span></strong><span>день в горизонте прогноза</span></div>
          </div>
        </section>

        <section className="routes-section" id="routes">
          <div className="section-container">
            <div className="section-title-row" data-reveal>
              <div>
                <div className="section-kicker">Доступные направления</div>
                <h2>Выберите маршрут для проверки</h2>
              </div>
              <p>Нажмите на направление — город и базовая цена автоматически появятся в форме. Дату можно изменить.</p>
            </div>
            <div className="routes-list">
              {routeOptions.map((route, index) => (
                <article className="route-card" key={route.code} data-reveal>
                  <div className="route-number">0{index + 1}</div>
                  <div className="route-main">
                    <span className="route-code">{route.code}</span>
                    <h3>{route.name}</h3>
                    <p>{route.note}</p>
                  </div>
                  <div className="route-price"><span>базовая цена</span><strong>{money.format(route.price)} ₽</strong></div>
                  <Button type="button" className="route-button" onClick={() => chooseRoute(route.city, route.price)} aria-label={`Рассчитать маршрут ${route.name}`}>
                    Рассчитать <ChevronRight size={18} />
                  </Button>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="closing-section">
          <div className="closing-inner section-container" data-reveal>
            <div>
              <div className="section-kicker">Начните с одного рейса</div>
              <h2>Какая цена сработает для вашего маршрута?</h2>
            </div>
            <a className="primary-cta" href="#forecast-form">Проверить спрос <ArrowRight size={19} /></a>
          </div>
        </section>
      </main>

      <footer className="app-footer">
        <div className="footer-inner section-container">
          <a className="brand" href="#top" aria-label="Решись Авиа — наверх">
            <span className="brand-mark" aria-hidden="true"><Plane size={21} /></span>
            <span><span className="brand-name">Решись Авиа</span><span className="brand-subtitle">Учебный прототип динамического ценообразования</span></span>
          </a>
          <div className="footer-note">Данные: собственный прогноз AutoGluon · 155 рейсов · 9 сценариев</div>
          <nav className="footer-nav" aria-label="Навигация в подвале"><a href="#forecast-form">Прогноз</a><a href="#features">Возможности</a><a href="#routes">Маршруты</a></nav>
        </div>
      </footer>

      <Dialog open={authOpen} onOpenChange={setAuthOpen}>
        <DialogContent className="auth-dialog">
          <DialogHeader>
            <DialogTitle>{authMode === 'login' ? 'Вход в аккаунт' : 'Регистрация'}</DialogTitle>
            <DialogDescription>
              {authMode === 'login' ? 'Введите данные вашего аккаунта.' : 'Создайте аккаунт для доступа к сервису.'}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submitAuth} className="grid gap-4">
            {authMode === 'register' && (
              <div className="field-group"><Label htmlFor="auth-name">Имя</Label><Input id="auth-name" value={authName} onChange={e => setAuthName(e.target.value)} autoComplete="name" required minLength={2} /></div>
            )}
            <div className="field-group"><Label htmlFor="auth-email">Email</Label><Input id="auth-email" type="email" value={authEmail} onChange={e => setAuthEmail(e.target.value)} autoComplete="email" required /></div>
            <div className="field-group"><Label htmlFor="auth-password">Пароль</Label><Input id="auth-password" type="password" value={authPassword} onChange={e => setAuthPassword(e.target.value)} autoComplete={authMode === 'login' ? 'current-password' : 'new-password'} required minLength={8} /><span className="auth-hint">Не менее 8 символов. В статической версии аккаунт хранится только в этом браузере.</span></div>
            {authError && <div className="error-message" role="alert"><AlertCircle size={18} />{authError}</div>}
            <Button type="submit" className="calculate-button" disabled={authLoading}>
              {authLoading && <LoaderCircle className="animate-spin" size={18} />}
              {authMode === 'login' ? 'Войти' : 'Создать аккаунт'}
            </Button>
            <Button type="button" variant="link" className="auth-switch" onClick={() => { setAuthMode(authMode === 'login' ? 'register' : 'login'); setAuthError(''); }}>
              {authMode === 'login' ? 'Нет аккаунта? Зарегистрироваться' : 'Уже есть аккаунт? Войти'}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
