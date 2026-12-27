'use client';

import { Ban, CircleCheck, Hand, MessageSquareText, Package, ReceiptText, TriangleAlert, Truck } from 'lucide-react';
import { useRef, useState, useTransition } from 'react';
import type { readDispute } from '../../../disputes.ts';
import { canAnalyze, isApproved } from '../../../status.ts';
import { ActionIcon } from '../../../ui/action-icon.tsx';
import { highlight } from '../../../ui/highlight.ts';
import { ACTION, RULE } from '../../../ui/labels.ts';
import { accept, analyze, approveAndSend, edit, release } from './actions.ts';
import { AddProof } from './add-proof.tsx';

type Dispute = ReturnType<typeof readDispute>;
type Claim = Dispute['claims'][number];
type Evidence = Dispute['evidence'][number];
export type Run = (work: () => Promise<string | null>, done?: () => void) => void;

const KIND = { order: 'Pedido', shipment: 'Rastreio', refund: 'Reembolso', message: 'Mensagem' };
const KIND_ICON = { order: Package, shipment: Truck, refund: ReceiptText, message: MessageSquareText };
const title = ({ kind, from }: Evidence) => (from ? `${KIND[kind]} ${from === 'customer' ? 'do cliente' : 'da loja'}` : KIND[kind]);

const Text = ({ children }: { children: string }) => children.split(/(\d{4}-\d\d-\d\d)/).map((part, i) => (i % 2 ? <time key={i}>{part}</time> : part));

function Proof({ evidence, quotes }: { evidence: Evidence; quotes: string[] }) {
  const Icon = KIND_ICON[evidence.kind];
  return (
    <li id={`prova-${evidence.id}`} className={quotes.length ? 'proof cited' : 'proof'}>
      <header>
        <span className="exhibit">{evidence.id}</span>
        <Icon size={15} />
        <h3>{title(evidence)}</h3>
        <time>{evidence.date}</time>
      </header>
      <p lang="en">{highlight(evidence.text, quotes).map((p, i) => (p.marked ? <mark key={i}><Text>{p.text}</Text></mark> : <Text key={i}>{p.text}</Text>))}</p>
    </li>
  );
}

function Reason({ claim }: { claim: Claim }) {
  if (claim.status === 'ok') return null;
  if (claim.status === 'released') return <p className="reason calm">Liberada por você. O modelo tinha dito: {claim.reason}</p>;
  return (
    <p className="reason">
      Não será enviada: {claim.reason}
      {claim.status === 'blocked_by_code' && '. Edite a frase para corrigir.'}
    </p>
  );
}

const Mark = ({ status }: { status: Claim['status'] }) =>
  status === 'ok' ? <CircleCheck size={16} aria-label="Conferida" /> : status === 'released' ? <Hand size={16} aria-label="Liberada por você" /> : <Ban size={16} aria-label="Bloqueada" />;

const Notice = ({ children }: { children: string }) => (
  <p className="notice">
    <TriangleAlert size={16} /> <span>{children}</span>
  </p>
);

type EditorProps = { claim: Claim; evidence: Evidence[]; pending: boolean; save: (change: { text: string; evidenceIds: string[] }) => void; cancel: () => void };

function Editor({ claim, evidence, pending, save, cancel }: EditorProps) {
  const [text, setText] = useState(claim.text);
  const [evidenceIds, setEvidenceIds] = useState(evidence.map((e) => e.id).filter((id) => claim.citations.some((c) => c.evidenceId === id)));
  return (
    <form
      className="editor"
      onSubmit={(event) => {
        event.preventDefault();
        save({ text, evidenceIds });
      }}
    >
      <label>
        Frase em inglês, como o banco vai ler
        <textarea id="frase" lang="en" rows={5} required autoFocus value={text} onChange={(event) => setText(event.target.value)} />
      </label>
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
  const { id, status, analysisId, evidence, claims, recommendation, error, history } = dispute;
  const [active, setActive] = useState<number | null>(null);
  const [editor, setEditor] = useState<{ analysisId: string | null; position: number } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const sending = useRef<HTMLDialogElement>(null);
  const accepting = useRef<HTMLDialogElement>(null);

  const run: Run = (work, done) =>
    startTransition(async () => {
      const failure = await work().catch(() => 'O Contesta não respondeu. Confira se ele está ligado e tente de novo.');
      setProblem(failure);
      if (!failure) done?.();
    });

  const quotes = (evidenceId: string) => claims.find((c) => c.position === active)?.citations.filter((c) => c.evidenceId === evidenceId).map((c) => c.quote) ?? [];
  const editing = editor?.analysisId === analysisId ? editor.position : null;
  const approved = claims.filter(isApproved).length;
  const reviewing = status === 'ready' && !overdue;
  const canSend = status === 'approved' || (reviewing && approved > 0 && editing === null);
  const last = (event: string) => history.findLastIndex((h) => h.event === event);
  const unreadProof = status === 'error' && last('evidence_added') > last('analyzed');
  const messages = dispute.file?.messages.length ?? 0;

  return (
    <>
      <div role="status">
        {overdue && status !== 'sent' && (
          <Notice>
            {status === 'approved'
              ? 'O prazo desta disputa venceu. "Enviar de novo" só confere se a defesa chegou ao Stripe a tempo.'
              : 'O prazo desta disputa venceu. Não dá mais para responder.'}
          </Notice>
        )}
        {status === 'analyzing' && <Notice>Lendo as provas e escrevendo a defesa. Pode levar até 30 segundos.</Notice>}
        {status === 'unsupported' && <Notice>O Contesta só responde disputas de produto não recebido. Responda esta pelo painel do Stripe.</Notice>}
        {(problem ?? error) && <Notice>{problem ?? error ?? ''}</Notice>}
        {unreadProof && <Notice>A prova que você adicionou está salva e entra na próxima análise.</Notice>}
      </div>

      <div className="columns">
        <section aria-labelledby="provas" className="side">
          <div className="panel">
            <div className="heading">
              <h2 id="provas">Provas</h2>
              {evidence.length > 0 && <span className="count">{evidence.length}</span>}
            </div>
            {evidence.length ? (
              <ol>
                {evidence.map((e) => (
                  <Proof key={e.id} evidence={e} quotes={quotes(e.id)} />
                ))}
              </ol>
            ) : (
              <p className="empty">As provas aparecem aqui depois da análise.</p>
            )}
            {hasOrder && canAnalyze(status) && status !== 'analyzing' && !overdue && <AddProof id={id} trackings={trackings} pending={pending || editing !== null} run={run} />}
          </div>
        </section>

        <section aria-labelledby="defesa">
          {recommendation && (
            <div className="panel recommendation">
              <span className="badge">
                <ActionIcon action={recommendation.action} size={18} />
              </span>
              <div>
                <h2>{ACTION[recommendation.action]}</h2>
                <p>{RULE[recommendation.rule]}</p>
                {recommendation.missing.length > 0 && <p>O que ajudaria: {recommendation.missing.join('; ')}.</p>}
                <small>Regras fixas aplicadas às provas, não uma previsão de vitória.</small>
              </div>
            </div>
          )}
          <div className="panel">
            <div className="heading">
              <h2 id="defesa">Defesa</h2>
              {claims.length > 0 && <span className="count">{claims.length} frases</span>}
            </div>
            {!claims.length && (
              <p className="empty">
                {recommendation ? 'O Contesta só escreve a defesa quando as provas sustentam uma contestação.' : 'A defesa aparece aqui depois da análise.'}
              </p>
            )}
            <ol>
              {claims.map((claim) => (
                <li
                  key={claim.position}
                  className={`${isApproved(claim) ? 'claim' : 'claim blocked'}${active === claim.position ? ' active' : ''}`}
                  onMouseEnter={() => setActive(claim.position)}
                  onFocus={() => setActive(claim.position)}
                >
                  <Mark status={claim.status} />
                  {editing === claim.position ? (
                    <div>
                      <Reason claim={claim} />
                      <Editor
                        claim={claim}
                        evidence={evidence}
                        pending={pending}
                        save={(change) => run(() => edit(id, { analysisId, position: claim.position }, change))}
                        cancel={() => setEditor(null)}
                      />
                    </div>
                  ) : (
                    <div>
                      <p lang="en">
                        <Text>{claim.text}</Text>
                      </p>
                      <Reason claim={claim} />
                      <div className="actions">
                        {[...new Set(claim.citations.map((c) => c.evidenceId))].map((evidenceId) => (
                          <a key={evidenceId} href={`#prova-${evidenceId}`} className="exhibit" aria-label={`Ver a prova ${evidenceId}`}>
                            {evidenceId}
                          </a>
                        ))}
                        {reviewing && editing === null && (
                          <button className="quiet" disabled={pending} onClick={() => setEditor({ analysisId, position: claim.position })}>
                            Editar
                          </button>
                        )}
                        {reviewing && editing === null && claim.status === 'blocked_by_llm' && (
                          <button className="quiet" disabled={pending} onClick={() => run(() => release(id, { analysisId, position: claim.position }))}>
                            Liberar mesmo assim
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </li>
              ))}
            </ol>
            {status !== 'sent' && status !== 'unsupported' && (
              <div className="actions decision">
                {claims.length > 0 && status !== 'accepted' && (
                  <p>
                    Vão {approved} de {claims.length} frases
                  </p>
                )}
                {['received', 'ready', 'error'].includes(status) && (
                  <button className="quiet" disabled={pending} onClick={() => accepting.current?.showModal()}>
                    Aceitar a perda
                  </button>
                )}
                {canAnalyze(status) && !overdue && (
                  <button className="quiet" disabled={pending || editing !== null} onClick={() => run(() => analyze(id))}>
                    {{ received: 'Analisar', accepted: 'Reabrir e analisar', analyzing: 'Recomeçar a análise' }[status as string] ?? 'Analisar de novo'}
                  </button>
                )}
                {(status === 'approved' || claims.length > 0) && status !== 'accepted' && (
                  <button disabled={!canSend || pending} onClick={() => sending.current?.showModal()}>
                    {status === 'approved' ? 'Enviar de novo' : 'Aprovar e enviar'}
                  </button>
                )}
              </div>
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
          <button className="quiet" disabled={pending} onClick={() => sending.current?.close()}>
            Voltar
          </button>
          <button disabled={pending} onClick={() => run(() => approveAndSend(id, analysisId).finally(() => sending.current?.close()))}>
            {pending ? 'Enviando…' : 'Aprovar e enviar'}
          </button>
        </div>
      </dialog>

      <dialog ref={accepting} aria-labelledby="aceitar">
        <h2 id="aceitar">Aceitar a perda?</h2>
        <p>A disputa sai da lista de pendentes, e nada é enviado ao Stripe. Você pode reabrir depois.</p>
        <div className="actions">
          <button className="quiet" disabled={pending} onClick={() => accepting.current?.close()}>
            Voltar
          </button>
          <button disabled={pending} onClick={() => run(() => accept(id).finally(() => accepting.current?.close()))}>
            Aceitar a perda
          </button>
        </div>
      </dialog>
    </>
  );
}
