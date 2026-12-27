'use client';

import { Plus } from 'lucide-react';
import { useRef, useState } from 'react';
import { addProof } from './actions.ts';
import type { Run } from './review.tsx';

const TYPES = { event: 'Evento de rastreio', message: 'Mensagem', refund: 'Reembolso', shipment: 'Envio' };

export function AddProof({ id, trackings, pending, run }: { id: string; trackings: string[]; pending: boolean; run: Run }) {
  const details = useRef<HTMLDetailsElement>(null);
  const [type, setType] = useState<string>(trackings.length ? 'event' : 'shipment');
  return (
    <details ref={details} className="add">
      <summary>
        <Plus size={15} /> Adicionar prova
      </summary>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const form = event.currentTarget;
          run(
            () => addProof(id, Object.fromEntries(new FormData(form))),
            () => {
              form.reset();
              if (details.current) details.current.open = false;
            },
          );
        }}
      >
        <label>
          Tipo
          <select name="type" value={type} onChange={(event) => setType(event.target.value)}>
            {Object.entries(TYPES)
              .filter(([value]) => value !== 'event' || trackings.length)
              .map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
          </select>
        </label>
        {type === 'shipment' && (
          <>
            <label>
              Transportadora
              <input name="carrier" required />
            </label>
            <label>
              Código de rastreio
              <input name="tracking" required />
            </label>
            <label>
              Data do envio
              <input name="shippedAt" type="date" required />
            </label>
          </>
        )}
        {type === 'event' && (
          <>
            <label>
              Rastreio
              <select name="tracking" defaultValue={trackings.at(-1)}>
                {trackings.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </label>
            <label>
              O que aconteceu
              <select name="status">
                <option value="delivered">Entregue</option>
                <option value="in_transit">Em trânsito</option>
                <option value="lost">Extraviado</option>
                <option value="returned">Devolvido</option>
              </select>
            </label>
            <label>
              ZIP, se houver
              <input name="zip" pattern="[0-9]{5}" inputMode="numeric" title="Cinco números" />
            </label>
          </>
        )}
        {type === 'message' && (
          <label>
            Quem escreveu
            <select name="from">
              <option value="customer">Cliente</option>
              <option value="store">Loja</option>
            </select>
          </label>
        )}
        {type !== 'shipment' && (
          <label>
            Data
            <input name="date" type="date" required />
          </label>
        )}
        {type === 'refund' && (
          <label>
            Total devolvido, em dólares
            <input name="amount" type="number" min="0.01" step="0.01" required />
          </label>
        )}
        {(type === 'event' || type === 'message') && (
          <label className="wide">
            {type === 'event' ? 'Texto da transportadora, em inglês' : 'Mensagem, como foi escrita'}
            <textarea name="text" lang="en" rows={3} required />
          </label>
        )}
        <div className="actions wide">
          <button disabled={pending}>Adicionar e analisar de novo</button>
        </div>
      </form>
    </details>
  );
}
