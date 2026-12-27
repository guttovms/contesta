import { ChevronLeft, History } from 'lucide-react';
import { notFound } from 'next/navigation.js';
import { connection } from 'next/server.js';
import { readDispute, readOrder, UnknownDisputeError } from '../../../disputes.ts';
import { getServer } from '../../../server.ts';
import { isOverdue } from '../../../status.ts';
import { AutoRefresh } from '../../../ui/auto-refresh.tsx';
import { dateTime, deadline, EVENT, isClosed, money } from '../../../ui/labels.ts';
import { StatusPill } from '../../../ui/pill.tsx';
import { Review } from './review.tsx';

function load(id: string) {
  const { db } = getServer();
  try {
    const dispute = readDispute(db, id);
    return { dispute, order: readOrder(db, dispute.orderId)?.file ?? null };
  } catch (error) {
    if (error instanceof UnknownDisputeError) notFound();
    throw error;
  }
}

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { dispute, order } = load((await params).id);
  const { id, status, amount, currency, dueBy, history } = dispute;
  const due = deadline(dueBy);
  return (
    <>
      {status === 'analyzing' && <AutoRefresh seconds={2} />}
      <a href={isClosed(status, dueBy) ? '/?ver=encerradas' : '/'} className="crumb">
        <ChevronLeft size={14} /> {isClosed(status, dueBy) ? 'Encerradas' : 'Disputas abertas'}
      </a>
      <div className="title">
        <h1>{order?.order.product ?? 'Pedido não identificado'}</h1>
        <StatusPill status={status} dueBy={dueBy} />
      </div>
      <dl className="panel strip facts">
        <div>
          <dt>Valor</dt>
          <dd>{money(amount, currency)}</dd>
        </div>
        <div>
          <dt>Prazo</dt>
          <dd>{due.close && !isClosed(status, dueBy) ? <span className="due alert">{due.text}</span> : due.text}</dd>
        </div>
        <div>
          <dt>Cliente</dt>
          <dd>{order?.order.customer ?? 'Não identificado'}</dd>
        </div>
        <div>
          <dt>Pedido</dt>
          <dd>{order?.order.id ?? 'Não identificado'}</dd>
        </div>
      </dl>
      <Review dispute={dispute} trackings={order?.shipments.map((s) => s.tracking) ?? []} hasOrder={order !== null} overdue={isOverdue(dueBy)} />
      <details className="panel history">
        <summary>
          <History size={15} /> Histórico
        </summary>
        <ol>
          {history.map((h) => (
            <li key={h.id}>
              <time dateTime={h.at}>{dateTime(h.at)}</time> {EVENT[h.event] ?? h.event}
              {h.detail && h.event !== 'analyzed' && <small>{h.detail}</small>}
            </li>
          ))}
        </ol>
      </details>
    </>
  );
}
