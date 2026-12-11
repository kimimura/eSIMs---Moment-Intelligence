import { createHash } from 'node:crypto';

// Arrays are flattened like objects, using the index as the path segment (data.data.0.iccid).
export function providerSignature(body: Record<string, unknown>, secret: string) {
  const parts: string[] = [];
  const walk = (value: unknown, path: string) => {
    if (value === null || value === undefined || value === '') return;
    if (typeof value === 'object') {
      for (const [key, child] of Object.entries(value)) walk(child, `${path}.${key}`);
      return;
    }
    parts.push(path + String(value as string | number | boolean));
  };
  for (const [key, value] of Object.entries(body)) if (key !== 'sign') walk(value, key);
  return createHash('md5')
    .update(secret + parts.sort().join('') + secret)
    .digest('hex');
}
