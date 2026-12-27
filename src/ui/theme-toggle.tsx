'use client';

import { Moon, Sun } from 'lucide-react';

function choose(theme: 'light' | 'dark') {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem('theme', theme);
}

export function ThemeToggle() {
  return (
    <div className="theme">
      <button type="button" className="light" aria-label="Tema claro" onClick={() => choose('light')}>
        <Sun size={14} />
      </button>
      <button type="button" className="dark" aria-label="Tema escuro" onClick={() => choose('dark')}>
        <Moon size={14} />
      </button>
    </div>
  );
}
