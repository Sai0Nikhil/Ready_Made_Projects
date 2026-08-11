const API_BASE = import.meta.env.VITE_API_BASE || 'http://localhost:8000/api';
const ACCESS_KEY = 'admin_token';
const REFRESH_KEY = 'admin_refresh_token';

async function request(path, options = {}) {
  const url = `${API_BASE}${path}`;
  const token = options.public ? null : sessionStorage.getItem(ACCESS_KEY);

  // Multipart uploads (FormData) must NOT get a manual Content-Type: the
  // browser sets it with the multipart boundary, and overriding it breaks the
  // request. Everything else stays JSON.
  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;
  const headers = {
    ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
    ...(options.headers)
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  let res;
  try {
    res = await fetch(url, {
      ...options,
      headers,
      body: options.body
    });
  } catch {
    const error = new Error('Network error. Check your connection and try again.');
    error.status = 0;
    throw error;
  }

  // Some endpoints return 204/empty bodies; res.json() would throw a SyntaxError.
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok) {
    if (res.status === 401 && !options._noRefresh && token) {
      const refreshed = await tryRefreshToken();
      if (refreshed) {
        return request(path, { ...options, _noRefresh: true });
      }
    }
    const message = data?.message || data?.detail || `Request failed (${res.status})`;
    const error = new Error(message);
    error.status = res.status;
    error.data = data;
    throw error;
  }

  return data;
}

async function tryRefreshToken() {
  const refreshToken = sessionStorage.getItem(REFRESH_KEY);
  if (!refreshToken) return false;

  try {
    const res = await fetch(`${API_BASE}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: refreshToken })
    });
    const data = await res.json();
    if (res.ok) {
      sessionStorage.setItem(ACCESS_KEY, data.session_token || data.access_token);
      if (data.refresh_token) {
        sessionStorage.setItem(REFRESH_KEY, data.refresh_token);
      }
      return true;
    }
  } catch (e) {
    console.error('Token refresh failed:', e);
  }
  sessionStorage.removeItem(ACCESS_KEY);
  sessionStorage.removeItem(REFRESH_KEY);
  return false;
}

export function apiGet(path, options = {}) {
  return request(path, { ...options, method: 'GET' });
}

export function apiPost(path, body, options = {}) {
  return request(path, { ...options, method: 'POST', body: JSON.stringify(body) });
}

export function apiPostForm(path, formData, options = {}) {
  return request(path, { ...options, method: 'POST', body: formData });
}

export function apiDelete(path, options = {}) {
  return request(path, { ...options, method: 'DELETE' });
}

export function unwrapList(data) {
  if (!data || typeof data !== 'object') return [];
  return data.data?.items || data.data || [];
}

export function unwrapItem(data) {
  if (!data || typeof data !== 'object') return null;
  return data.data || data.user || data;
}

export function storeAuthTokens(data) {
  const accessToken = data?.access_token || data?.session_token;
  if (accessToken) {
    sessionStorage.setItem(ACCESS_KEY, accessToken);
  }
  if (data?.refresh_token) {
    sessionStorage.setItem(REFRESH_KEY, data.refresh_token);
  }
}

export function clearTokens() {
  sessionStorage.removeItem(ACCESS_KEY);
  sessionStorage.removeItem(REFRESH_KEY);
}

export default API_BASE;
