import { Archive, Inbox } from 'lucide-react';
import { connection } from 'next/server.js';
import { listDisputes } from '../disputes.ts';
import { getServer } from '../server.ts';
import { deadline, isClosed, MODEL } from './labels.ts';
import { NavLink } from './nav-link.tsx';
import { ThemeToggle } from './theme-toggle.tsx';

const Mark = () => (
  <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true">
    <rect width="26" height="26" rx="7" fill="var(--ink)" />
    <path d="M7 8.5h12M7 13h7" stroke="var(--inverse)" strokeWidth="2" strokeLinecap="round" />
    <path d="m12.5 17.5 2.2 2.2 4.3-4.6" stroke="var(--inverse)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
  </svg>
);

export async function Sidebar() {
  await connection();
  const { db, settings } = getServer();
  const all = listDisputes(db);
  const open = all.filter((d) => !isClosed(d.status, d.dueBy));
  return (
    <aside className="sidebar">
      <a href="/" className="brand">
        <Mark /> Contesta
      </a>
      <nav>
        <NavLink href="/">
          <Inbox size={16} />
          <span className="name">Abertas</span>
          <span className="count">{open.length}</span>
        </NavLink>
        <NavLink href="/?ver=encerradas">
          <Archive size={16} />
          <span className="name">Encerradas</span>
          <span className="count">{all.length - open.length}</span>
        </NavLink>
      </nav>
      <nav className="queue" aria-label="Fila por prazo">
        <p className="label">Fila por prazo</p>
        {open.map(({ id, order, dueBy }) => {
          const due = deadline(dueBy);
          return (
            <NavLink key={id} href={`/disputes/${id}`}>
              <span className="name">{order?.order.product ?? 'Pedido não identificado'}</span>
              <span className={due.close ? 'count soon' : 'count'}>{due.left}</span>
            </NavLink>
          );
        })}
      </nav>
      <div className="connection">
        <div>
          <b>{MODEL[settings.LLM_MODEL]}</b>
          <small>{settings.LLM_PROVIDER === 'plan' ? 'pelo plano' : 'pela API'}</small>
        </div>
        <div>
          <b>Stripe</b>
          <small>modo de teste</small>
        </div>
        <div>
          <b>Aparência</b>
          <ThemeToggle />
        </div>
      </div>
    </aside>
  );
}
