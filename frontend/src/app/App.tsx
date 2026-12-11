import { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  ClipboardCheck,
  Layers,
  CalendarDays,
  GraduationCap,
  LayoutDashboard,
  LibraryBig,
  MessageCircle,
  Menu,
  Settings,
  X,
} from 'lucide-react';
import { NavLink, Route, Routes } from 'react-router-dom';
import { api, type AppSettings } from '../lib/api/client';
import { useLoad } from '../lib/useLoad';
import { Loading, ErrorMessage } from '../components/Feedback';
import { SettingsPage } from '../pages/Settings';
import { Setup } from '../pages/Setup';
import { Reader } from '../pages/Reader';
import { PDFLibrary } from '../pages/PDFLibrary';
import { Tutor } from '../pages/Tutor';
import { Courses } from '../pages/Courses';
import { Course } from '../pages/Course';
import { Planner } from '../pages/Planner';
import { Dashboard } from '../pages/Dashboard';
import { useTheme } from './theme';
import { useMediaQuery } from '../lib/useMediaQuery';

import { Cards } from '../pages/Cards';
import { Exams } from '../pages/Exams';
import '../practice.css';
const nav = [
  { to: '/', label: 'Обзор', icon: LayoutDashboard },
  { to: '/courses', label: 'Предметы', icon: BookOpen },
  { to: '/library', label: 'PDF-библиотека', icon: LibraryBig },
  { to: '/tutor', label: 'AI Tutor', icon: MessageCircle },
  { to: '/quizzes', label: 'Экзамены', icon: ClipboardCheck },
  { to: '/flashcards', label: 'Карточки', icon: Layers },
  { to: '/planner', label: 'Планировщик', icon: CalendarDays },
];

export default function App() {
  const setup = useLoad(() => api<AppSettings>('/settings'));
  const { theme, setTheme } = useTheme();
  const [menuOpen, setMenuOpen] = useState(false);
  const isMobile = useMediaQuery('(max-width: 700px)');
  const menuButton = useRef<HTMLButtonElement>(null);
  const sidebar = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!isMobile) setMenuOpen(false);
  }, [isMobile]);
  useEffect(() => {
    if (!menuOpen || !isMobile) return;
    sidebar.current?.querySelector('a')?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
        menuButton.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [menuOpen, isMobile]);
  if (setup.loading) return <Loading />;
  if (setup.error) return <ErrorMessage message={setup.error} retry={setup.reload} />;
  if (!setup.data?.onboarding_completed) return <Setup onComplete={setup.reload} />;
  return (
    <div className="app-shell">
      <a className="skip-link" href="#main">
        К содержимому
      </a>
      <header className="mobile-header">
        <span className="brand">
          <GraduationCap /> StudyOS
        </span>
        <button
          ref={menuButton}
          className="icon-btn"
          aria-label={menuOpen ? 'Закрыть меню' : 'Открыть меню'}
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen(!menuOpen)}
        >
          {menuOpen ? <X /> : <Menu />}
        </button>
      </header>
      {menuOpen && isMobile && (
        <button
          className="menu-overlay"
          tabIndex={-1}
          aria-label="Закрыть меню"
          onClick={() => setMenuOpen(false)}
        />
      )}
      <aside
        ref={sidebar}
        inert={isMobile && !menuOpen}
        className={`sidebar ${menuOpen ? 'is-open' : ''}`}
      >
        <NavLink to="/" className="brand" onClick={() => setMenuOpen(false)}>
          <span className="brand-mark">
            <GraduationCap size={24} />
          </span>
          <span>
            StudyOS<small>FMFI · ТВОЁ ПРОСТРАНСТВО</small>
          </span>
        </NavLink>
        <div className="nav-label">УЧЕБНОЕ ПРОСТРАНСТВО</div>
        <nav aria-label="Основная навигация">
          {nav.map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={to} end={to === '/'} onClick={() => setMenuOpen(false)}>
              <Icon size={19} />
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <NavLink to="/settings" className="settings-link" onClick={() => setMenuOpen(false)}>
            <Settings size={19} />
            Настройки
          </NavLink>
          <div className="local-indicator">
            <span />
            Локально. Только для тебя.
          </div>
        </div>
      </aside>
      <main id="main" className="main" tabIndex={-1} inert={isMobile && menuOpen}>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/courses" element={<Courses />} />
          <Route path="/courses/:id" element={<Course />} />
          <Route path="/library" element={<PDFLibrary />} />
          <Route path="/tutor" element={<Tutor />} />
          <Route path="/documents/:id" element={<Reader />} />
          <Route path="/quizzes" element={<Exams />} />
          <Route path="/flashcards" element={<Cards />} />
          <Route path="/planner" element={<Planner />} />
          <Route path="/settings" element={<SettingsPage theme={theme} setTheme={setTheme} />} />
          <Route
            path="*"
            element={
              <section>
                <h1>Страница не найдена</h1>
                <NavLink to="/" className="btn">
                  Вернуться к обзору
                </NavLink>
              </section>
            }
          />
        </Routes>
      </main>
    </div>
  );
}
