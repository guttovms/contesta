import { connection } from 'next/server.js';
import { listDisputes } from '../disputes.ts';
import { getServer } from '../server.ts';
import { AutoRefresh } from '../ui/auto-refresh.tsx';
import { DisputeTable } from '../ui/dispute-table.tsx';
import { isClosed } from '../ui/labels.ts';

export default async function Page() {
  await connection();
  const all = listDisputes(getServer().db);
  const open = all.filter((d) => !isClosed(d.status, d.dueBy));
  const closed = all.filter((d) => isClosed(d.status, d.dueBy));
  return (
    <>
      <AutoRefresh seconds={4} />
      <h1>Disputas para responder</h1>
      {open.length ? (
        <DisputeTable disputes={open} />
      ) : (
        <p className="empty">
          Nenhuma disputa esperando resposta. Para criar uma de teste, rode <code>pnpm simulate delivered-01</code>.
        </p>
      )}
      {closed.length > 0 && (
        <>
          <h2>Encerradas</h2>
          <DisputeTable disputes={closed} closed />
        </>
      )}
    </>
  );
}
