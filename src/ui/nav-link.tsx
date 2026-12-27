'use client';

import { usePathname, useSearchParams } from 'next/navigation.js';
import type { ReactNode } from 'react';

export function NavLink({ href, children }: { href: string; children: ReactNode }) {
  const search = useSearchParams().toString();
  const here = usePathname() + (search && `?${search}`);
  return (
    <a href={href} className="item" aria-current={here === href ? 'page' : undefined}>
      {children}
    </a>
  );
}
