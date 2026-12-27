import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = { title: { default: 'Contesta', template: '%s · Contesta' }, description: 'Defesas de disputas de cartão ligadas a provas' };

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR">
      <body>
        <header className="bar">
          <a href="/">Contesta</a>
          <span>Modo de teste do Stripe</span>
        </header>
        <main>{children}</main>
      </body>
    </html>
  );
}
