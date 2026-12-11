import { describe, expect, it } from 'vitest';
import { checkBearer } from '../src/auth';

const req = (auth?: string) =>
  new Request('https://x/', auth === undefined ? {} : { headers: { Authorization: auth } });

describe('checkBearer', () => {
  it('accepts the exact token', async () => {
    expect(await checkBearer(req('Bearer abc'), 'abc')).toBe(true);
  });

  it('rejects a different token', async () => {
    expect(await checkBearer(req('Bearer abd'), 'abc')).toBe(false);
    expect(await checkBearer(req('Bearer abcd'), 'abc')).toBe(false);
  });

  it('never matches when the configured token is empty', async () => {
    expect(await checkBearer(req(''), '')).toBe(false);
    expect(await checkBearer(req('Bearer '), '')).toBe(false);
  });

  it('rejects missing or non-bearer headers', async () => {
    expect(await checkBearer(req(), 'abc')).toBe(false);
    expect(await checkBearer(req('Basic abc'), 'abc')).toBe(false);
  });
});
