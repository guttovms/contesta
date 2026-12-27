import type { Metadata } from 'next';
import { type ReactNode, Suspense } from 'react';
import { Sidebar } from '../ui/sidebar.tsx';
import './globals.css';

export const metadata: Metadata = { title: { default: 'Contesta', template: '%s · Contesta' }, description: 'Defesas de disputas de cartão ligadas a provas' };

const RESTORE_THEME = `const t = localStorage.getItem('theme'); if (t) document.documentElement.dataset.theme = t;`;

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: RESTORE_THEME }} />
      </head>
      <body>
        <div className="app">
          <Suspense fallback={<aside className="sidebar" />}>
            <Sidebar />
          </Suspense>
          <main>{children}</main>
        </div>
      </body>
    </html>
  );
}
