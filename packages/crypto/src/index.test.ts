import { describe, expect, test } from 'bun:test';
import { generateDek, unwrap, unwrapString, wrap, wrapString } from './index.ts';

describe('envelope crypto', () => {
  test('wrap → unwrap roundtrips arbitrary bytes', () => {
    const kek = generateDek();
    const dek = generateDek();
    const wrapped = wrap(dek, kek);
    expect(unwrap(wrapped, kek)).toEqual(dek);
  });

  test('wrapString roundtrips utf-8', () => {
    const dek = generateDek();
    const plaintext = 'sk-ant-api03-…long-anthropic-key…';
    expect(unwrapString(wrapString(plaintext, dek), dek)).toBe(plaintext);
  });

  test('wrong key fails to decrypt', () => {
    const k1 = generateDek();
    const k2 = generateDek();
    const wrapped = wrapString('secret', k1);
    expect(() => unwrapString(wrapped, k2)).toThrow();
  });
});
