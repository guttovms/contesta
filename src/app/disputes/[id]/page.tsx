import { notFound } from 'next/navigation.js';
import { connection } from 'next/server.js';
import { readDispute, readOrder, UnknownDisputeError } from '../../../disputes.ts';
import { getServer } from '../../../server.ts';
import { isOverdue } from '../../../status.ts';
import { AutoRefresh } from '../../../ui/auto-refresh.tsx';
import { dateTime, deadline, EVENT, isClosed, money, situation } from '../../../ui/labels.ts';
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
      <a href="/" className="back">
        Todas as disputas
      </a>
      <div className="title">
        <h1>{order?.order.product ?? 'Pedido não identificado'}</h1>
        <p>
          {order && `${order.order.customer}, pedido ${order.order.id}. `}
          {money(amount, currency)}. {!isClosed(status, dueBy) && (due.close ? <strong className="attention">{due.text}</strong> : due.text)}
        </p>
        <span className="status">{situation(status, dueBy)}</span>
      </div>
      <Review dispute={dispute} trackings={order?.shipments.map((s) => s.tracking) ?? []} hasOrder={order !== null} overdue={isOverdue(dueBy)} />
      <details className="history">
        <summary>Histórico</summary>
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
