import { afterEach, describe, expect, it, vi } from 'vitest';
import { isHoneypotFilled, readTurnstileToken, SITEVERIFY_URL, verifyTurnstile } from '../src/antispam';

describe('isHoneypotFilled', () => {
	it.each([
		['no field', {}],
		['empty string', { website: '' }],
		['null', { website: null }],
		['non-object body', 'hello'],
	])('is false for %s', (_case, body) => {
		expect(isHoneypotFilled(body)).toBe(false);
	});

	it.each([
		['a url', { website: 'https://spam.example' }],
		['whitespace', { website: ' ' }],
		['a non-string value', { website: 1 }],
	])('is true for %s', (_case, body) => {
		expect(isHoneypotFilled(body)).toBe(true);
	});
});

describe('readTurnstileToken', () => {
	it('returns the token', () => {
		expect(readTurnstileToken({ turnstileToken: 'abc' })).toBe('abc');
	});

	it.each([
		['no field', {}],
		['empty string', { turnstileToken: '' }],
		['non-string', { turnstileToken: 123 }],
		['too long', { turnstileToken: 'a'.repeat(2049) }],
		['null body', null],
	])('returns null for %s', (_case, body) => {
		expect(readTurnstileToken(body)).toBeNull();
	});
});

describe('verifyTurnstile', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('posts secret, token and ip to siteverify', async () => {
		const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ success: true }));
		await verifyTurnstile('secret', 'token', '203.0.113.1');
		expect(fetchSpy).toHaveBeenCalledTimes(1);
		const [url, init] = fetchSpy.mock.calls[0];
		expect(url).toBe(SITEVERIFY_URL);
		expect(init?.method).toBe('POST');
		const params = new URLSearchParams(init?.body as URLSearchParams);
		expect(Object.fromEntries(params)).toEqual({ secret: 'secret', response: 'token', remoteip: '203.0.113.1' });
	});

	it('returns true when siteverify reports success', async () => {
		vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ success: true }));
		expect(await verifyTurnstile('secret', 'token', '203.0.113.1')).toBe(true);
	});

	it('returns false when siteverify rejects the token', async () => {
		vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
			Response.json({ success: false, 'error-codes': ['invalid-input-response'] }),
		);
		expect(await verifyTurnstile('secret', 'token', '203.0.113.1')).toBe(false);
	});

	it('throws when siteverify itself fails', async () => {
		vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('down', { status: 503 }));
		await expect(verifyTurnstile('secret', 'token', '203.0.113.1')).rejects.toThrow('503');
	});
});
