import { createHash } from 'node:crypto';
import { providerSignature } from './provider-signature.js';

const md5 = (s: string) => createHash('md5').update(s).digest('hex');

describe('providerSignature', () => {
  it('matches the worked example in the provider spec', () => {
    expect(providerSignature({ foo: 1, bar: 2, foo_bar: 3, foobar: 4, sign: 'x' }, 'S')).toBe(
      md5('Sbar2foo1foo_bar3foobar4S'),
    );
  });

  it('flattens nested objects with dot paths and skips null or empty values', () => {
    expect(providerSignature({ data: { orderInfo: { iccid: '89', qrCode: '' }, note: null }, code: '0000' }, 'S')).toBe(
      md5('Scode0000data.orderInfo.iccid89S'),
    );
  });

  it('flattens arrays using the index as the path segment', () => {
    expect(providerSignature({ data: { data: [{ iccid: '1' }, { iccid: '2' }], list: ['a'] } }, 'S')).toBe(
      md5('Sdata.data.0.iccid1data.data.1.iccid2data.list.0aS'),
    );
  });
});
