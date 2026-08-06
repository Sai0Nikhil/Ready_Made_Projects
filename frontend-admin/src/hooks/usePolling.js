import { useEffect, useRef } from 'react';

/**
 * Interval polling that is kind to the server and the battery:
 * - pauses while the tab is hidden (Page Visibility API) and refreshes on return
 * - never overlaps in-flight requests (slow responses cannot stack up)
 * - always invokes the latest callback (no stale closures)
 * - cleans up the timer and listeners on unmount
 */
export function usePolling(callback, intervalMs, { enabled = true } = {}) {
  const savedCallback = useRef(callback);

  useEffect(() => {
    savedCallback.current = callback;
  }, [callback]);

  useEffect(() => {
    if (!enabled || intervalMs == null) return undefined;

    let stopped = false;
    let inFlight = false;

    const tick = async () => {
      if (stopped || inFlight || document.hidden) return;
      inFlight = true;
      try {
        await savedCallback.current();
      } catch (err) {
        console.error('Polling error:', err);
      } finally {
        inFlight = false;
      }
    };

    const timer = setInterval(tick, intervalMs);
    const handleVisibility = () => {
      if (!document.hidden) tick();
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [intervalMs, enabled]);
}
