import { Ban, Check, CircleAlert, CircleDot, Clock, LoaderCircle, Send } from 'lucide-react';
import { isOverdue, type Status } from '../status.ts';
import { situation } from './labels.ts';

const ICON = { received: Clock, analyzing: LoaderCircle, ready: CircleDot, approved: Send, sent: Check, accepted: Check, error: CircleAlert, unsupported: Ban };

export function StatusPill({ status, dueBy }: { status: Status; dueBy: string | null }) {
  const text = situation(status, dueBy);
  const Icon = text === 'Prazo vencido' ? Clock : ICON[status];
  const alert = (status === 'error' || status === 'approved') && !isOverdue(dueBy);
  return (
    <span className={`pill${alert ? ' alert' : ''}${status === 'analyzing' ? ' busy' : ''}`}>
      <Icon size={13} /> {text}
    </span>
  );
}
