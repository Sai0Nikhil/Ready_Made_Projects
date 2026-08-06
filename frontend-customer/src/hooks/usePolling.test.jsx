import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { usePolling } from './usePolling';

const setHidden = (value) => {
  Object.defineProperty(document, 'hidden', { value, configurable: true, writable: true });
};

describe('usePolling', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    setHidden(false);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('invokes the callback on each interval', async () => {
    const cb = vi.fn().mockResolvedValue(undefined);
    renderHook(() => usePolling(cb, 1000));
    await vi.advanceTimersByTimeAsync(3000);
    expect(cb).toHaveBeenCalledTimes(3);
  });

  it('stops polling after unmount', async () => {
    const cb = vi.fn().mockResolvedValue(undefined);
    const { unmount } = renderHook(() => usePolling(cb, 1000));
    unmount();
    await vi.advanceTimersByTimeAsync(3000);
    expect(cb).not.toHaveBeenCalled();
  });

  it('does not poll while the tab is hidden', async () => {
    setHidden(true);
    const cb = vi.fn().mockResolvedValue(undefined);
    renderHook(() => usePolling(cb, 1000));
    await vi.advanceTimersByTimeAsync(3000);
    expect(cb).not.toHaveBeenCalled();
  });

  it('does not overlap in-flight calls', async () => {
    let resolve;
    const cb = vi.fn(() => new Promise(r => { resolve = r; }));
    renderHook(() => usePolling(cb, 1000));
    await vi.advanceTimersByTimeAsync(5000);
    expect(cb).toHaveBeenCalledTimes(1);
    resolve();
  });

  it('stays idle when disabled', async () => {
    const cb = vi.fn().mockResolvedValue(undefined);
    renderHook(() => usePolling(cb, 1000, { enabled: false }));
    await vi.advanceTimersByTimeAsync(3000);
    expect(cb).not.toHaveBeenCalled();
  });

  it('keeps polling after a callback failure', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const cb = vi.fn()
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValue(undefined);
    renderHook(() => usePolling(cb, 1000));
    await vi.advanceTimersByTimeAsync(2000);
    expect(cb).toHaveBeenCalledTimes(2);
    err.mockRestore();
  });
});
