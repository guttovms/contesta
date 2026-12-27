'use client';

import { useRef, useState, useTransition } from 'react';
import type { readDispute } from '../../../disputes.ts';
import { canAnalyze, isApproved } from '../../../status.ts';
import { highlight } from '../../../ui/highlight.ts';
import { ACTION, RULE } from '../../../ui/labels.ts';
import { accept, analyze, approveAndSend, edit, release } from './actions.ts';
import { AddProof } from './add-proof.tsx';

type Dispute = ReturnType<typeof readDispute>;
type Claim = Dispute['claims'][number];
type Evidence = Dispute['evidence'][number];
export type Run = (work: () => Promise<string | null>, done?: () => void) => void;

const KIND = { order: 'Pedido', shipment: 'Rastreio', refund: 'Reembolso', message: 'Mensagem' };
const title = ({ kind, from }: Evidence) => (from ? `${KIND[kind]} ${from === 'customer' ? 'do cliente' : 'da loja'}` : KIND[kind]);

const Text = ({ children }: { children: string }) => children.split(/(\d{4}-\d\d-\d\d)/).map((part, i) => (i % 2 ? <time key={i}>{part}</time> : part));

function Proof({ evidence, quotes }: { evidence: Evidence; quotes: string[] }) {
  return (
    <li id={`prova-${evidence.id}`} className={quotes.length ? 'proof cited' : 'proof'}>
      <span className="exhibit">{evidence.id}</span>
      <h3>{title(evidence)}</h3>
      <p lang="en">{highlight(evidence.text, quotes).map((p, i) => (p.marked ? <mark key={i}><Text>{p.text}</Text></mark> : <Text key={i}>{p.text}</Text>))}</p>
    </li>
  );
}

function ClaimStatus({ claim }: { claim: Claim }) {
  if (claim.status === 'ok') return <p className="verdict">Conferida com as provas</p>;
  if (claim.status === 'released') return <p className="verdict">Liberada por você. O modelo tinha dito: {claim.reason}</p>;
  return (
    <p className="verdict attention">
      Bloqueada, não será enviada: {claim.reason}
      {claim.status === 'blocked_by_code' && '. Edite a frase para corrigir.'}
    </p>
  );
}

type EditorProps = { claim: Claim; evidence: Evidence[]; pending: boolean; save: (change: { text: string; evidenceIds: string[] }) => void; cancel: () => void };

function Editor({ claim, evidence, pending, save, cancel }: EditorProps) {
  const [text, setText] = useState(claim.text);
  const [evidenceIds, setEvidenceIds] = useState(evidence.map((e) => e.id).filter((id) => claim.citations.some((c) => c.evidenceId === id)));
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        save({ text, evidenceIds });
      }}
    >
      <label htmlFor="frase">Frase em inglês, como o banco vai ler</label>
      <textarea id="frase" lang="en" rows={5} required autoFocus value={text} onChange={(event) => setText(event.target.value)} />
      <fieldset>
        <legend>Provas que sustentam a frase</legend>
        {evidence.map(({ id }) => (
          <label key={id}>
            <input
              type="checkbox"
              checked={evidenceIds.includes(id)}
              onChange={(event) => setEvidenceIds(event.target.checked ? [...evidenceIds, id] : evidenceIds.filter((other) => other !== id))}
            />
            {id}
          </label>
        ))}
      </fieldset>
      <div className="actions">
        <button disabled={pending || !evidenceIds.length}>{pending ? 'Conferindo…' : 'Salvar e conferir'}</button>
        <button type="button" className="quiet" disabled={pending} onClick={cancel}>
          Cancelar
        </button>
      </div>
    </form>
  );
}

export function Review({ dispute, trackings, hasOrder, overdue }: { dispute: Dispute; trackings: string[]; hasOrder: boolean; overdue: boolean }) {
  const { id, status, analysisId, evidence, claims, recommendation, error } = dispute;
  const [active, setActive] = useState<number | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const sending = useRef<HTMLDialogElement>(null);
  const accepting = useRef<HTMLDialogElement>(null);

  const run: Run = (work, done) =>
    startTransition(async () => {
      const failure = await work();
      setProblem(failure);
      if (!failure) done?.();
    });

  const quotes = (evidenceId: string) => claims.find((c) => c.position === active)?.citations.filter((c) => c.evidenceId === evidenceId).map((c) => c.quote) ?? [];
  const approved = claims.filter(isApproved).length;
  const reviewing = status === 'ready' && !overdue;
  const canSend = (status === 'approved' || (status === 'ready' && approved > 0 && editing === null)) && !overdue;
  const messages = dispute.file?.messages.length ?? 0;

  return (
    <>
      <div role="status">
        {overdue && status !== 'sent' && <p className="notice">O prazo desta disputa venceu. Não dá mais para responder.</p>}
        {status === 'analyzing' && <p className="notice">Lendo as provas e escrevendo a defesa. Leva cerca de 15 segundos.</p>}
        {status === 'unsupported' && <p className="notice">O Contesta só responde disputas de produto não recebido. Responda esta pelo painel do Stripe.</p>}
        {(problem ?? error) && <p className="notice">{problem ?? error}</p>}
      </div>

      <div className="columns">
        <section aria-labelledby="provas" className="side">
          <h2 id="provas">Provas</h2>
          {evidence.length ? (
            <ol className="proofs">
              {evidence.map((e) => (
                <Proof key={e.id} evidence={e} quotes={quotes(e.id)} />
              ))}
            </ol>
          ) : (
            <p className="empty">As provas aparecem aqui depois da análise.</p>
          )}
          {hasOrder && canAnalyze(status) && status !== 'analyzing' && !overdue && <AddProof id={id} trackings={trackings} pending={pending} run={run} />}
        </section>

        <section aria-labelledby="defesa">
          <h2 id="defesa">Defesa</h2>
          {!recommendation && <p className="empty">A recomendação e a defesa aparecem aqui depois da análise.</p>}
          {recommendation && (
            <div className="recommendation">
              <p>
                Recomendação: <strong>{ACTION[recommendation.action]}</strong>
              </p>
              <p>{RULE[recommendation.rule]}</p>
              {recommendation.missing.length > 0 && <p>O que ajudaria: {recommendation.missing.join('; ')}.</p>}
              {recommendation.action !== 'contest' && <p>O Contesta só escreve a defesa quando as provas sustentam uma contestação.</p>}
              <small>Vem de regras fixas aplicadas às provas. Não é uma previsão de vitória.</small>
            </div>
          )}
          <ol className="claims">
            {claims.map((claim) => (
              <li
                key={claim.position}
                className={`${isApproved(claim) ? 'claim' : 'claim blocked'}${active === claim.position ? ' active' : ''}`}
                onMouseEnter={() => setActive(claim.position)}
                onFocus={() => setActive(claim.position)}
              >
                {editing === claim.position ? (
                  <>
                    <ClaimStatus claim={claim} />
                    <Editor
                      claim={claim}
                      evidence={evidence}
                      pending={pending}
                      save={(change) => run(() => edit(id, { analysisId, position: claim.position }, change), () => setEditing(null))}
                      cancel={() => setEditing(null)}
                    />
                  </>
                ) : (
                  <>
                    <p lang="en"><Text>{claim.text}</Text></p>
                    <ClaimStatus claim={claim} />
                    <div className="actions">
                      {[...new Set(claim.citations.map((c) => c.evidenceId))].map((evidenceId) => (
                        <a key={evidenceId} href={`#prova-${evidenceId}`} className="citation" aria-label={`Ver a prova ${evidenceId}`}>
                          {evidenceId}
                        </a>
                      ))}
                      {reviewing && editing === null && (
                        <button className="quiet" disabled={pending} onClick={() => setEditing(claim.position)}>
                          Editar
                        </button>
                      )}
                      {reviewing && editing === null && claim.status === 'blocked_by_llm' && (
                        <button className="quiet" disabled={pending} onClick={() => run(() => release(id, { analysisId, position: claim.position }))}>
                          Liberar mesmo assim
                        </button>
                      )}
                    </div>
                  </>
                )}
              </li>
            ))}
          </ol>

          <div className="actions decision">
            {(status === 'approved' || claims.length > 0) && status !== 'sent' && status !== 'accepted' && (
              <button disabled={!canSend || pending} onClick={() => sending.current?.showModal()}>
                {status === 'approved' ? 'Enviar de novo' : 'Aprovar e enviar'}
              </button>
            )}
            {canAnalyze(status) && !overdue && (
              <button className="quiet" disabled={pending || editing !== null} onClick={() => run(() => analyze(id))}>
                {{ received: 'Analisar', accepted: 'Reabrir e analisar', analyzing: 'Recomeçar a análise' }[status as string] ?? 'Analisar de novo'}
              </button>
            )}
            {['received', 'ready', 'error'].includes(status) && (
              <button className="quiet" disabled={pending} onClick={() => accepting.current?.showModal()}>
                Aceitar a perda
              </button>
            )}
          </div>
        </section>
      </div>

      <dialog ref={sending} aria-labelledby="enviar">
        <h2 id="enviar">Enviar a defesa ao Stripe?</h2>
        <p>
          Vão {approved === 1 ? 'uma frase' : `${approved} frases`}, os dados de entrega
          {messages > 0 && ' e a conversa inteira com o cliente em PDF, inclusive o que for ruim para a loja'}. O envio é definitivo.
        </p>
        <div className="actions">
          <button disabled={pending} onClick={() => run(() => approveAndSend(id, analysisId).finally(() => sending.current?.close()))}>
            {pending ? 'Enviando…' : 'Aprovar e enviar'}
          </button>
          <button className="quiet" disabled={pending} onClick={() => sending.current?.close()}>
            Voltar
          </button>
        </div>
      </dialog>

      <dialog ref={accepting} aria-labelledby="aceitar">
        <h2 id="aceitar">Aceitar a perda?</h2>
        <p>A disputa sai da lista de pendentes, e nada é enviado ao Stripe. Você pode reabrir depois.</p>
        <div className="actions">
          <button disabled={pending} onClick={() => run(() => accept(id).finally(() => accepting.current?.close()))}>
            Aceitar a perda
          </button>
          <button className="quiet" disabled={pending} onClick={() => accepting.current?.close()}>
            Voltar
          </button>
        </div>
      </dialog>
    </>
  );
}
