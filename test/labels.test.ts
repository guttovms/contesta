import { describe, expect, it } from 'vitest';
import { STATUSES } from '../src/status.ts';
import { highlight } from '../src/ui/highlight.ts';
import { deadline, isClosed, needsYou, situation } from '../src/ui/labels.ts';

const marked = (text: string, quotes: string[]) => highlight(text, quotes).map((p) => (p.marked ? `[${p.text}]` : p.text)).join('');

describe('highlight', () => {
  it('marks the quote with the same tolerance as the check: case, spaces and quotation marks', () => {
    expect(marked('It’s here.\nLeft at  door', ["it's HERE. left at door"])).toBe('[It’s here.\nLeft at  door]');
  });

  it('joins quotes that overlap and treats symbols as plain text', () => {
    expect(marked('USD 89.00 (paid)', ['USD 89.00', '89.00 (paid)'])).toBe('[USD 89.00 (paid)]');
    expect(marked('USD 89x00', ['89.00'])).toBe('USD 89x00');
  });
});

describe('deadline', () => {
  const now = new Date('2026-12-15T12:00:00');
  it.each([
    [null, 'Sem prazo', '', false],
    ['2026-12-15T11:00:00', 'Venceu em 15 de dez.', 'Venceu', true],
    ['2026-12-16T11:00:00', 'Menos de 1 dia, 16 de dez.', 'Menos de 1 dia', true],
    ['2026-12-16T13:00:00', '1 dia, 16 de dez.', '1 dia', true],
    ['2026-12-18T13:00:00', '3 dias, 18 de dez.', '3 dias', false],
  ])('%s: %s', (dueBy, text, left, close) => {
    expect(deadline(dueBy, now)).toEqual({ text, left, close });
  });
});

describe('situation', () => {
  const past = '2000-01-01T00:00:00.000Z';
  it('closes what was finished here or can no longer be answered', () => {
    expect([isClosed('sent', null), isClosed('accepted', null), isClosed('ready', past)]).toEqual([true, true, true]);
    expect([isClosed('ready', null), isClosed('unsupported', null)]).toEqual([false, false]);
  });

  it('waits for a person in every open situation, except while analyzing', () => {
    expect(STATUSES.filter(needsYou)).toEqual(['received', 'ready', 'approved', 'error', 'unsupported']);
  });

  it('says when the deadline passed, except for what was finished', () => {
    expect([situation('ready', past), situation('sent', past), situation('ready', null)]).toEqual(['Prazo vencido', 'Enviada', 'Pronta para revisar']);
  });
});
