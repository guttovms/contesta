export const STATUSES = ['received', 'analyzing', 'ready', 'approved', 'sent', 'accepted', 'error', 'unsupported'] as const;
export type Status = (typeof STATUSES)[number];

export const canAnalyze = (status: Status) => ['received', 'analyzing', 'ready', 'error', 'accepted'].includes(status);

export const isOverdue = (dueBy: string | null, now = new Date()) => dueBy !== null && new Date(dueBy) <= now;

export const isApproved = (claim: { status: string }) => claim.status === 'ok' || claim.status === 'released';
