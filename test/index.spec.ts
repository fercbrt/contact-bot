import { env, SELF } from 'cloudflare:test';
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { hashIp } from '../src/ip';
import { countIpSubmissions, recordSubmission } from '../src/limits';
import { blockIp, isBlocked } from '../src/blocked';

const validContact = { name: 'Ana', email: 'ana@example.com', message: 'Hello there' };
const jsonHeaders = {
	'Content-Type': 'application/json',
	'CF-Connecting-IP': '203.0.113.1',
};
const IP = '203.0.113.1';

describe('/contact', () => {
	let fetchSpy: ReturnType<typeof vi.spyOn>;

	beforeEach(async () => {
		fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ ok: true, result: {} }));
		await env.DB.prepare('DELETE FROM submissions').run();
		await env.DB.prepare('DELETE FROM blocked_ips').run();
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});
	it('uses fake Telegram credentials in tests', () => {
		expect(env.TELEGRAM_BOT_TOKEN).toBe('test-token');
	});
	it('returns 200 with { ok: true }', async () => {
		const res = await SELF.fetch('https://example.com/contact', {
			method: 'POST',
			body: JSON.stringify(validContact),
			headers: jsonHeaders,
		});
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({ ok: true });
	});

	it('returns 405 with Allow: POST and OPTIONS for non-POST methods', async () => {
		const res = await SELF.fetch('https://example.com/contact');
		expect(res.status).toBe(405);
		expect(res.headers.get('Allow')).toBe('POST, OPTIONS');
		expect(await res.json()).toEqual({ ok: false, error: 'method_not_allowed' });
	});

	it('returns 400 invalid when the body is not JSON', async () => {
		const res = await SELF.fetch('https://example.com/contact', { method: 'POST', body: 'not json', headers: jsonHeaders });
		expect(res.status).toBe(400);
		expect(await res.json()).toEqual({ ok: false, error: 'invalid' });
	});

	it('returns 400 invalid when the contact is not valid', async () => {
		const res = await SELF.fetch('https://example.com/contact', {
			method: 'POST',
			body: JSON.stringify({ ...validContact, email: 'no email' }),
			headers: jsonHeaders,
		});
		expect(res.status).toBe(400);
		expect(await res.json()).toEqual({ ok: false, error: 'invalid' });
	});

	it('returns 400 invalid when Content-Type is text/plain', async () => {
		const res = await SELF.fetch('https://example.com/contact', {
			method: 'POST',
			headers: { 'Content-Type': 'text/plain' },
			body: JSON.stringify(validContact),
		});
		expect(res.status).toBe(400);
		expect(await res.json()).toEqual({ ok: false, error: 'invalid' });
	});

	it('returns 400 invalid when Content-Type is not set', async () => {
		const res = await SELF.fetch('https://example.com/contact', {
			method: 'POST',
			body: JSON.stringify(validContact),
		});
		expect(res.status).toBe(400);
		expect(await res.json()).toEqual({ ok: false, error: 'invalid' });
	});
	it('sends the contact to Telegram', async () => {
		await SELF.fetch('https://example.com/contact', {
			method: 'POST',
			headers: jsonHeaders,
			body: JSON.stringify(validContact),
		});
		expect(fetchSpy).toHaveBeenCalledTimes(1);
		const [url, init] = fetchSpy.mock.calls[0];
		expect(url).toBe('https://api.telegram.org/bottest-token/sendMessage');
		const sent = JSON.parse(init?.body as string);
		expect(sent.chat_id).toBe('123');
		expect(sent.text).toContain('Hello');
	});

	it('does not call Telegram for an invalid contact', async () => {
		await SELF.fetch('https://example.com/contact', {
			method: 'POST',
			headers: jsonHeaders,
			body: JSON.stringify({ ...validContact, email: 'no email' }),
		});
		expect(fetchSpy).not.toHaveBeenCalled();
	});

	it('returns 502 delivery_failed when Telegram fails', async () => {
		fetchSpy.mockImplementation(async () =>
			Response.json({ ok: false, error_code: 400, description: 'Bad Request: chat not found' }, { status: 400 }),
		);
		const res = await SELF.fetch('https://example.com/contact', {
			method: 'POST',
			headers: jsonHeaders,
			body: JSON.stringify(validContact),
		});
		expect(res.status).toBe(502);
		expect(await res.json()).toEqual({ ok: false, error: 'delivery_failed' });
	});
});

describe('/contact CORS', () => {
	let fetchSpy: ReturnType<typeof vi.spyOn>;

	beforeEach(async () => {
		fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ ok: true, result: {} }));
		await env.DB.prepare('DELETE FROM submissions').run();
		await env.DB.prepare('DELETE FROM blocked_ips').run();
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});
	it('answers the preflight with 204 and CORS headers', async () => {
		const res = await SELF.fetch('https://example.com/contact', { method: 'OPTIONS' });
		expect(res.status).toBe(204);
		expect(res.headers.get('Access-Control-Allow-Origin')).toBe(env.ALLOWED_ORIGIN);
		expect(res.headers.get('Access-Control-Allow-Methods')).toBe('POST');
		expect(res.headers.get('Access-Control-Allow-Headers')).toBe('Content-Type');
		expect(res.headers.get('Access-Control-Max-Age')).toBe('7200');
	});

	it('adds the allowed origin to a successful POST', async () => {
		const res = await SELF.fetch('https://example.com/contact', {
			method: 'POST',
			body: JSON.stringify(validContact),
			headers: jsonHeaders,
		});
		expect(res.status).toBe(200);
		expect(res.headers.get('Access-Control-Allow-Origin')).toBe(env.ALLOWED_ORIGIN);
	});

	it('adds the allowed origin to a 400 response', async () => {
		const res = await SELF.fetch('https://example.com/contact', { method: 'POST', body: 'not json', headers: jsonHeaders });
		expect(res.status).toBe(400);
		expect(res.headers.get('Access-Control-Allow-Origin')).toBe(env.ALLOWED_ORIGIN);
	});

	it('adds the allowed origin to a 405 response', async () => {
		const res = await SELF.fetch('https://example.com/contact', { method: 'PUT' });
		expect(res.status).toBe(405);
		expect(res.headers.get('Access-Control-Allow-Origin')).toBe(env.ALLOWED_ORIGIN);
	});

	it('adds the allowed origin to a 502 response', async () => {
		fetchSpy.mockImplementation(async () =>
			Response.json({ ok: false, error_code: 400, description: 'Bad Request: chat not found' }, { status: 400 }),
		);
		const res = await SELF.fetch('https://example.com/contact', {
			method: 'POST',
			headers: jsonHeaders,
			body: JSON.stringify(validContact),
		});
		expect(res.status).toBe(502);
		expect(res.headers.get('Access-Control-Allow-Origin')).toBe(env.ALLOWED_ORIGIN);
	});
});

describe('/telegram CORS', () => {
	it('does not add CORS headers', async () => {
		const res = await SELF.fetch('https://example.com/telegram', {
			method: 'POST',
			headers: { 'X-Telegram-Bot-Api-Secret-Token': env.TELEGRAM_WEBHOOK_SECRET },
		});
		expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull();
	});
});

function postUpdate(update: unknown): Promise<Response> {
	return SELF.fetch('https://example.com/telegram', {
		method: 'POST',
		headers: {
			'X-Telegram-Bot-Api-Secret-Token': env.TELEGRAM_WEBHOOK_SECRET,
			'Content-Type': 'application/json',
		},
		body: JSON.stringify(update),
	});
}

const adminChat = { id: Number(env.TELEGRAM_CHAT_ID) };

describe('/telegram', () => {
	beforeEach(async () => {
		await env.DB.prepare('DELETE FROM submissions').run();
		await env.DB.prepare('DELETE FROM blocked_ips').run();
	});
	it('returns 200 with { ok: true }', async () => {
		const res = await SELF.fetch('https://example.com/telegram', {
			method: 'POST',
			headers: { 'X-Telegram-Bot-Api-Secret-Token': env.TELEGRAM_WEBHOOK_SECRET },
		});
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({ ok: true });
	});

	it('returns 405 with Allow: POST for non-POST methods', async () => {
		const res = await SELF.fetch('https://example.com/telegram');
		expect(res.status).toBe(405);
		expect(res.headers.get('Allow')).toBe('POST');
		expect(await res.json()).toEqual({ ok: false, error: 'method_not_allowed' });
	});

	it('returns 401 unauthorized without the secret header', async () => {
		const res = await SELF.fetch('https://example.com/telegram', { method: 'POST' });
		expect(res.status).toBe(401);
		expect(await res.json()).toEqual({ ok: false, error: 'unauthorized' });
	});

	it('returns 401 unauthorized with a wrong secret', async () => {
		const res = await SELF.fetch('https://example.com/telegram', {
			method: 'POST',
			headers: { 'X-Telegram-Bot-Api-Secret-Token': 'wrong secret' },
		});
		expect(res.status).toBe(401);
		expect(await res.json()).toEqual({ ok: false, error: 'unauthorized' });
	});

	it('replies to /stats from the admin chat', async () => {
		const res = await postUpdate({ update_id: 1, message: { chat: adminChat, text: '/stats' } });
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({
			method: 'sendMessage',
			chat_id: env.TELEGRAM_CHAT_ID,
			text: 'Stats\nSubmissions (24 h): 0/20\nBlocked IPs: 0',
		});
	});

	it('replies with the help text to an unknown command', async () => {
		const res = await postUpdate({ update_id: 1, message: { chat: adminChat, text: '/unknown' } });
		const body = (await res.json()) as { text: string };
		expect(body.text).toContain('Commands:');
	});

	it('ignores messages from other chats', async () => {
		const res = await postUpdate({ update_id: 1, message: { chat: { id: 999 }, text: '/stats' } });
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({ ok: true });
	});
});

describe('unknown routes', () => {
	it('returns 404 with not_found error', async () => {
		const res = await SELF.fetch('https://example.com/not-found');
		expect(res.status).toBe(404);
		expect(await res.json()).toEqual({ ok: false, error: 'not_found' });
	});

	it('returns 404 for /contact/ with trailing slash', async () => {
		const res = await SELF.fetch('https://example.com/contact/', { method: 'POST' });
		expect(res.status).toBe(404);
	});
});

function postContact(): Promise<Response> {
	return SELF.fetch('https://example.com/contact', {
		method: 'POST',
		body: JSON.stringify(validContact),
		headers: jsonHeaders,
	});
}

describe('/contact rate limits', () => {
	let fetchSpy: ReturnType<typeof vi.spyOn>;
	let ipHash: string;
	let now: number;

	beforeEach(async () => {
		fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ ok: true, result: {} }));
		await env.DB.prepare('DELETE FROM submissions').run();
		await env.DB.prepare('DELETE FROM blocked_ips').run();
		ipHash = await hashIp(IP, env.IP_HASH_KEY);
		now = Math.floor(Date.now() / 1000);
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('records a delivered submission', async () => {
		expect((await postContact()).status).toBe(200);
		expect((await countIpSubmissions(env.DB, ipHash, now)).hour).toBe(1);
	});

	it('does not record a submission when Telegram fails', async () => {
		fetchSpy.mockImplementation(async () => Response.json({ ok: false, description: 'Bad Request' }, { status: 400 }));
		expect((await postContact()).status).toBe(502);
		expect((await countIpSubmissions(env.DB, ipHash, now)).hour).toBe(0);
	});

	it('returns 403 blocked for a blocked ip without calling Telegram', async () => {
		await blockIp(env.DB, ipHash, now);
		const res = await postContact();
		expect(res.status).toBe(403);
		expect(await res.json()).toEqual({ ok: false, error: 'blocked' });
		expect(fetchSpy).not.toHaveBeenCalled();
	});

	it('returns 429 rate_limited after reaching the hourly limit', async () => {
		expect((await postContact()).status).toBe(200);
		expect((await postContact()).status).toBe(200);
		const res = await postContact();
		expect(res.status).toBe(429);
		expect(await res.json()).toEqual({ ok: false, error: 'rate_limited' });
		expect(fetchSpy).toHaveBeenCalledTimes(2);
	});

	it('blocks an ip that reached the monthly limit', async () => {
		for (let i = 0; i < 5; i++) {
			await recordSubmission(env.DB, ipHash, now - 60 * 60 * 24 * 10);
		}
		expect((await postContact()).status).toBe(403);
		expect(await isBlocked(env.DB, ipHash)).toBe(true);
	});

	it('returns 429 when the global daily limit is reached', async () => {
		for (let i = 0; i < 20; i++) {
			await recordSubmission(env.DB, `other-${i}`, now - 60);
		}
		expect((await postContact()).status).toBe(429);
	});
});
