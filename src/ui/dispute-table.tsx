import type { listDisputes } from '../disputes.ts';
import { ACTION, deadline, money, situation } from './labels.ts';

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
              {!closed && <td>{due.close ? <strong className="attention">{due.text}</strong> : due.text}</td>}
              <td>{situation(status, dueBy)}</td>
              <td>{recommendation && ACTION[recommendation.action]}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
