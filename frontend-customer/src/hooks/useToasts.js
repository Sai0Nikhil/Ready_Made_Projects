import { useCallback, useRef, useState } from 'react';

/**
 * Auto-expiring toast notifications. Returns the current stack and a
 * stable `addToast(message)` callback suitable for passing to children.
 */
export function useToasts(durationMs = 4000) {
  const [toasts, setToasts] = useState([]);
  const nextId = useRef(0);

  const addToast = useCallback((message) => {
    nextId.current += 1;
    const id = nextId.current;
    setToasts(prev => [...prev, { id, message }]);
    setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== id));
    }, durationMs);
  }, [durationMs]);

  return { toasts, addToast };
}
