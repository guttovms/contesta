export type Piece = { text: string; marked: boolean };

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/['‘’]/g, "['‘’]").replace(/["“”]/g, '["“”]');

export function highlight(text: string, quotes: string[]): Piece[] {
  const marked = new Array<boolean>(text.length).fill(false);
  for (const quote of quotes) {
    const words = quote.trim().split(/\s+/).map(escape);
    for (const match of text.matchAll(new RegExp(words.join('\\s+'), 'gi'))) marked.fill(true, match.index, match.index + match[0].length);
  }
  const pieces: Piece[] = [];
  for (let i = 0; i < text.length; i++) {
    const last = pieces.at(-1);
    if (last?.marked === marked[i]) last.text += text[i];
    else pieces.push({ text: text[i], marked: marked[i] });
  }
  return pieces;
}
