export type User = { id: string; email: string; role?: 'user' | 'admin' };

async function jsonFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { credentials: 'include', ...init });
  if (!res.ok) {
    let msg = `${res.status}`;
    try {
      const j = await res.json();
      msg = (j && (j.message || j.error)) || msg;
    } catch {}
    throw new Error(msg);
  }
  return res.json();
}

export function me(): Promise<User> {
  return jsonFetch('/api/auth/me');
}

export function login(email: string, password: string): Promise<User> {
  return jsonFetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
}

export function register(email: string, password: string): Promise<User> {
  return jsonFetch('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
}

export function logout(): Promise<{ ok: boolean }> {
  return jsonFetch('/api/auth/logout', { method: 'POST' });
}
