import { FileSearch, HandCoins, Scale } from 'lucide-react';
import type { Recommendation } from '../core/recommend.ts';

const ICON = { contest: Scale, gather: FileSearch, accept: HandCoins };

export function ActionIcon({ action, size }: { action: Recommendation['action']; size: number }) {
  const Icon = ICON[action];
  return <Icon size={size} />;
}
