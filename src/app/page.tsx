import { CalendarClock, CircleDot, Wallet } from 'lucide-react';
import { connection } from 'next/server.js';
import { listDisputes } from '../disputes.ts';
import { getServer } from '../server.ts';
import { AutoRefresh } from '../ui/auto-refresh.tsx';
import { DisputeTable } from '../ui/dispute-table.tsx';
import { deadline, isClosed, money, needsYou } from '../ui/labels.ts';

export default async function Page({ searchParams }: { searchParams: Promise<{ ver?: string }> }) {
  await connection();
  const closed = (await searchParams).ver === 'encerradas';
  const all = listDisputes(getServer().db);
  const shown = all.filter((d) => isClosed(d.status, d.dueBy) === closed);
  const totals = [...Map.groupBy(shown, (d) => d.currency)].map(([currency, list]) => money(list.reduce((sum, d) => sum + d.amount, 0), currency));
  return (
    <>
      <AutoRefresh seconds={4} />
      <h1>{closed ? 'Encerradas' : 'Disputas abertas'}</h1>
      {!closed && shown.length > 0 && (
        <dl className="panel strip">
          <div>
            <dt>
              <CircleDot size={14} /> Precisam de você
            </dt>
            <dd>{shown.filter((d) => needsYou(d.status)).length}</dd>
          </div>
          <div>
            <dt>
              <Wallet size={14} /> Em jogo
            </dt>
            <dd>{totals.join(' + ')}</dd>
          </div>
          <div>
            <dt>
              <CalendarClock size={14} /> Prazo mais curto
            </dt>
            <dd>{deadline(shown[0].dueBy).left || 'Sem prazo'}</dd>
          </div>
        </dl>
      )}
      <div className="panel list">
        {shown.length ? (
          <DisputeTable disputes={shown} closed={closed} />
        ) : (
          <p className="empty">
            {closed ? 'Nenhuma disputa encerrada ainda.' : 'Nenhuma disputa esperando resposta. Para criar uma de teste, rode pnpm simulate delivered-01.'}
          </p>
        )}
      </div>
    </>
  );
}
