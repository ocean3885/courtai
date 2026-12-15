'use client';

import type { ReactNode } from 'react';

// Only open on mount or when the input becomes incomplete. A valid keystroke
// must not close the current editor or move focus away from the field.
function reveal(node: HTMLDetailsElement | null) {
  if (node) node.open = true;
}

function revealWarning(node: HTMLDetailsElement | null) {
  if (!node) return;
  node.open = true;
  const stamp = node.closest<HTMLDetailsElement>('.lc-stamp-entered');
  if (stamp) stamp.open = true;
}

export function InputFold({ title, info, amount, incomplete, warning, children }: {
  title: ReactNode;
  info?: ReactNode;
  amount?: ReactNode;
  incomplete: boolean;
  warning?: boolean;
  children: ReactNode;
}) {
  return (
    <details className="lc-fold" ref={warning ? revealWarning : incomplete ? reveal : undefined}
      data-incomplete={incomplete || undefined} data-warning={warning || undefined}>
      <summary>
        {title}
        {info && <span className="lc-fold-info">{info}</span>}
        {warning && <span className="font-semibold text-amber-800">확인 필요</span>}
        <span className="lc-fold-amount">{amount}</span>
      </summary>
      {children}
    </details>
  );
}
