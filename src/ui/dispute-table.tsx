import type { listDisputes } from '../disputes.ts';
import { ActionIcon } from './action-icon.tsx';
import { ACTION, deadline, money } from './labels.ts';
import { StatusPill } from './pill.tsx';

export function DisputeTable({ disputes, closed = false }: { disputes: ReturnType<typeof listDisputes>; closed?: boolean }) {
  return (
    <table>
      <thead>
        <tr>
          <th>Pedido</th>
          <th className="number">Valor</th>
          {!closed && <th>Prazo</th>}
          <th>Situação</th>
          <th>Recomendação</th>
        </tr>
      </thead>
      <tbody>
        {disputes.map(({ id, order, amount, currency, dueBy, status, recommendation }) => {
          const due = deadline(dueBy);
          return (
            <tr key={id}>
              <td>
                <a href={`/disputes/${id}`}>{order?.order.product ?? 'Pedido não identificado'}</a>
                <small>{order ? `${order.order.customer}, pedido ${order.order.id}` : id}</small>
              </td>
              <td className="number">{money(amount, currency)}</td>
              {!closed && (
                <td>
                  <span className={due.close ? 'due alert' : 'due'}>{due.text}</span>
                </td>
              )}
              <td className="state">
                <StatusPill status={status} dueBy={dueBy} />
              </td>
              <td className="advice">
                {recommendation && (
                  <span className="with-icon">
                    <ActionIcon action={recommendation.action} size={15} /> {ACTION[recommendation.action]}
                  </span>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
