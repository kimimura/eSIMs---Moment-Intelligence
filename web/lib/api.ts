import 'server-only';

type Caller = 'admin' | 'website';

const KEYS: Record<Caller, [string, string | undefined]> = {
  admin: ['x-admin-key', process.env.ADMIN_API_KEY],
  website: ['x-website-key', process.env.WEBSITE_API_KEY],
};

export class ApiError extends Error {}

export async function api<T>(path: string, options: { as?: Caller; method?: string; body?: unknown } = {}): Promise<T> {
  const [header, key] = KEYS[options.as ?? 'admin'];
  const res = await fetch(`${process.env.API_URL}${path}`, {
    method: options.method ?? 'GET',
    headers: { 'content-type': 'application/json', [header]: key ?? '' },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    cache: 'no-store',
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    const message = (json as { message?: unknown } | null)?.message;
    throw new ApiError(Array.isArray(message) ? message.join('; ') : String(message ?? `${res.status} ${res.statusText}`));
  }
  return json as T;
}
