import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { unwrapList, unwrapItem, storeAuthTokens, clearTokens, apiGet } from './api';

describe('unwrapList', () => {
  it('extracts paginated items', () => {
    expect(unwrapList({ data: { items: [1, 2] } })).toEqual([1, 2]);
  });

  it('passes through array payloads', () => {
    expect(unwrapList({ data: [1, 2] })).toEqual([1, 2]);
  });

  it('returns an empty array for invalid payloads', () => {
    expect(unwrapList(null)).toEqual([]);
    expect(unwrapList('nope')).toEqual([]);
    expect(unwrapList({})).toEqual([]);
  });
});

describe('unwrapItem', () => {
  it('extracts data, user, and direct shapes', () => {
    expect(unwrapItem({ data: { id: 1 } })).toEqual({ id: 1 });
    expect(unwrapItem({ user: { id: 2 } })).toEqual({ id: 2 });
    expect(unwrapItem({ id: 3 })).toEqual({ id: 3 });
  });

  it('returns null for invalid payloads', () => {
    expect(unwrapItem(null)).toBeNull();
    expect(unwrapItem('nope')).toBeNull();
  });
});

describe('auth token storage', () => {
  beforeEach(() => sessionStorage.clear());

  it('stores and clears tokens', () => {
    storeAuthTokens({ access_token: 'a', refresh_token: 'r' });
    expect(sessionStorage.getItem('customer_token')).toBe('a');
    expect(sessionStorage.getItem('customer_refresh_token')).toBe('r');
    clearTokens();
    expect(sessionStorage.getItem('customer_token')).toBeNull();
    expect(sessionStorage.getItem('customer_refresh_token')).toBeNull();
  });

  it('accepts session_token as the access token', () => {
    storeAuthTokens({ session_token: 's' });
    expect(sessionStorage.getItem('customer_token')).toBe('s');
  });
});

describe('apiGet', () => {
  beforeEach(() => sessionStorage.clear());
  afterEach(() => vi.unstubAllGlobals());

  it('rejects with the server message and status', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: false,
      status: 400,
      json: async () => ({ message: 'Bad input' })
    }));
    await expect(apiGet('/x', { public: true })).rejects.toMatchObject({ message: 'Bad input', status: 400 });
  });

  it('resolves null for empty 2xx bodies instead of throwing', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      status: 204,
      json: async () => { throw new SyntaxError('Unexpected end of JSON input'); }
    }));
    await expect(apiGet('/x', { public: true })).resolves.toBeNull();
  });

  it('wraps network failures in a friendly error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await expect(apiGet('/x', { public: true })).rejects.toMatchObject({ status: 0 });
  });
});
