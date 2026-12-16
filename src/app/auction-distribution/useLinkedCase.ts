import { useEffect, useEffectEvent, useRef } from 'react';

// Only open a linked record after the current user's list is available.
// A delayed list response must never replace a draft the user has started.
export function useLinkedCase(
  ready: boolean,
  records: { id: number }[],
  blocked: boolean,
  loadCase: (id: number) => Promise<void>,
) {
  const handled = useRef(false);
  const open = useEffectEvent((id: number) => {
    if (!blocked) void loadCase(id);
  });
  useEffect(() => {
    if (!ready || handled.current) return;
    handled.current = true;
    const id = new URLSearchParams(window.location.search).get('case');
    if (id && records.some((record) => String(record.id) === id)) open(Number(id));
  }, [ready, records]);
}
