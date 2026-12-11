import 'server-only';
import { createHash } from 'node:crypto';

// Plays the provider: signs an event the way the provider spec (§7.5) describes and posts it to our webhook.
export async function sendProviderEvent(data: Record<string, unknown>, code = '0000') {
  const body = { code, msg: code === '0000' ? 'success' : 'failed', timestamp: new Date().toISOString().slice(0, 19) + 'Z', data };
  const parts: string[] = [];
  const walk = (value: unknown, path: string) => {
    if (value === null || value === undefined || value === '') return;
    if (typeof value === 'object') {
      for (const [key, child] of Object.entries(value)) walk(child, `${path}.${key}`);
      return;
    }
    parts.push(path + String(value as string | number | boolean));
  };
  for (const [key, value] of Object.entries(body)) walk(value, key);
  const secret = process.env.PROVIDER_WEBHOOK_SECRET ?? '';
  const sign = createHash('md5').update(secret + parts.sort().join('') + secret).digest('hex');

  const res = await fetch(`${process.env.API_URL}/webhooks/provider`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...body, sign }),
  });
  if (!res.ok) throw new Error(`Provider webhook rejected: ${res.status} ${await res.text()}`);
}
