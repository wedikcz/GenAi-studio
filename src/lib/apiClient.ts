// Memory-only RS256 access token client for /api/v10/*
// Refresh token is stored exclusively in an HttpOnly; Secure; SameSite=None; Partitioned cookie.

export interface NexusUserProfile {
  uid: string;
  username: string;
  email: string;
  roles: string[];
  scopes: string[];
  sid?: string;
  exp?: number;
}

export interface NexusAuthState {
  accessToken: string | null;
  kid: string | null;
  sessionId: string | null;
  familyId: string | null;
  user: NexusUserProfile | null;
}

let inMemoryState: NexusAuthState = {
  accessToken: null,
  kid: null,
  sessionId: null,
  familyId: null,
  user: null,
};

export function getNexusAuthState(): NexusAuthState {
  return inMemoryState;
}

export function setNexusAuthState(next: Partial<NexusAuthState>): NexusAuthState {
  inMemoryState = { ...inMemoryState, ...next };
  return inMemoryState;
}

export function clearNexusAuthState(): NexusAuthState {
  inMemoryState = {
    accessToken: null,
    kid: null,
    sessionId: null,
    familyId: null,
    user: null,
  };
  return inMemoryState;
}

export async function nexusFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('X-Requested-With', 'XMLHttpRequest');
  if (inMemoryState.accessToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${inMemoryState.accessToken}`);
  }
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(input, {
    ...init,
    headers,
    credentials: 'include',
  });
}

export async function tryRefreshNexusSession(): Promise<boolean> {
  try {
    const resp = await fetch('/api/v10/auth/refresh', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({}),
    });
    if (!resp.ok) {
      clearNexusAuthState();
      return false;
    }
    const data = (await resp.json()) as {
      accessToken: string;
      kid: string;
      sessionId: string;
      familyId: string;
      user: NexusUserProfile;
    };
    setNexusAuthState({
      accessToken: data.accessToken,
      kid: data.kid,
      sessionId: data.sessionId,
      familyId: data.familyId,
      user: data.user,
    });
    return true;
  } catch {
    return false;
  }
}
