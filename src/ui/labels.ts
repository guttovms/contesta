import type { Recommendation } from '../core/recommend.ts';
import { isOverdue, type Status } from '../status.ts';

const STATUS: Record<Status, string> = {
  received: 'Recebida',
  analyzing: 'Analisando',
  ready: 'Pronta para revisar',
  approved: 'Aprovada, falta enviar',
  sent: 'Enviada',
  accepted: 'Perda aceita',
  error: 'Erro',
  unsupported: 'Motivo não suportado',
};

const FINISHED: Status[] = ['sent', 'accepted'];

export const isClosed = (status: Status, dueBy: string | null) => FINISHED.includes(status) || isOverdue(dueBy);

export const situation = (status: Status, dueBy: string | null) =>
  isOverdue(dueBy) && !FINISHED.includes(status) && status !== 'unsupported' ? 'Prazo vencido' : STATUS[status];

export const MODEL = { sonnet: 'Claude Sonnet', haiku: 'Claude Haiku' };

const WAITING: Status[] = ['received', 'ready', 'approved', 'error', 'unsupported'];

export const needsYou = (status: Status) => WAITING.includes(status);

export const ACTION: Record<Recommendation['action'], string> = { contest: 'Contestar', gather: 'Buscar mais provas', accept: 'Aceitar a perda' };

export const RULE: Record<number, string> = {
  1: 'O valor já foi devolvido por inteiro, ou o cliente desistiu da disputa por escrito.',
  2: 'O cliente confirma que recebeu, mas o rastreio diz que o pacote não chegou.',
  3: 'O cliente confirma por escrito que recebeu.',
  4: 'O pacote foi entregue no mesmo ZIP do pedido.',
  5: 'O pacote foi entregue, mas em outro ZIP ou sem ZIP registrado.',
  6: 'O pacote foi extraviado, devolvido ou nunca enviado.',
  7: 'O pacote está a caminho, e a data prometida ainda não passou.',
  8: 'As provas atuais não bastam para contestar.',
};

export const EVENT: Record<string, string> = {
  received: 'Disputa recebida do Stripe',
  analysis_started: 'Análise iniciada',
  order_found: 'Pedido encontrado',
  analyzed: 'Análise concluída',
  analysis_failed: 'A análise falhou',
  evidence_added: 'Prova adicionada',
  claim_edited: 'Frase editada',
  claim_released: 'Frase liberada',
  approved: 'Defesa aprovada',
  sent: 'Defesa enviada ao Stripe',
  send_failed: 'O envio falhou',
  loss_accepted: 'Perda aceita',
};

export const money = (cents: number, currency: string) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency }).format(cents / 100);

export const dateTime = (iso: string) => new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(iso));

const DAY = 86_400_000;

export function deadline(dueBy: string | null, now = new Date()): { text: string; left: string; close: boolean } {
  if (!dueBy) return { text: 'Sem prazo', left: '', close: false };
  const due = new Date(dueBy);
  const day = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'short' }).format(due);
  if (isOverdue(dueBy, now)) return { text: `Venceu em ${day}`, left: 'Venceu', close: true };
  const days = Math.floor((due.getTime() - now.getTime()) / DAY);
  const left = days === 0 ? 'Menos de 1 dia' : days === 1 ? '1 dia' : `${days} dias`;
  return { text: `${left}, ${day}`, left, close: days < 3 };
}
