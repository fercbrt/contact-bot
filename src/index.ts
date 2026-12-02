import { parseContact } from './contact';
import { formatContact, sendMessage } from './telegram';
import { hashIp } from './ip';
import { blockIp, isBlocked } from './blocked';
import { countGlobalToday, countIpSubmissions, decide, deleteOldSubmissions, recordSubmission } from './limits';
import { isValidSecret, parseAdminText } from './webhook';
import { handleCommand } from './commands';
import { isHoneypotFilled, readTurnstileToken, verifyTurnstile } from './antispam';

function methodNotAllowed(allowed: string): Response {
	return Response.json({ ok: false, error: 'method_not_allowed' }, { status: 405, headers: { Allow: allowed } });
}

function notFound(): Response {
	return Response.json({ ok: false, error: 'not_found' }, { status: 404 });
}

function invalid(): Response {
	return Response.json({ ok: false, error: 'invalid' }, { status: 400 });
}

function captchaFailed(): Response {
	return Response.json({ ok: false, error: 'captcha_failed' }, { status: 400 });
}

function deliveryFailed(): Response {
	return Response.json({ ok: false, error: 'delivery_failed' }, { status: 502 });
}

function blocked(): Response {
	return Response.json({ ok: false, error: 'blocked' }, { status: 403 });
}

function rateLimited(): Response {
	return Response.json({ ok: false, error: 'rate_limited' }, { status: 429 });
}

function unauthorized(): Response {
	return Response.json({ ok: false, error: 'unauthorized' }, { status: 401 });
}

function preflight(origin: string): Response {
	return new Response(null, {
		status: 204,
		headers: {
			'Access-Control-Allow-Origin': origin,
			'Access-Control-Allow-Methods': 'POST',
			'Access-Control-Allow-Headers': 'Content-Type',
			'Access-Control-Max-Age': '7200',
		},
	});
}

function withCors(response: Response, origin: string): Response {
	response.headers.set('Access-Control-Allow-Origin', origin);
	return response;
}

async function handleContact(request: Request, env: Env): Promise<Response> {
	if (request.method !== 'POST') {
		return methodNotAllowed('POST, OPTIONS');
	}
	const contentType = request.headers.get('Content-Type');
	if (contentType === null || !contentType.startsWith('application/json')) return invalid();
	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return invalid();
	}
	// Bots that fill the hidden field get a normal-looking success, so they
	// have no signal to adapt to; nothing is sent or recorded.
	if (isHoneypotFilled(body)) return Response.json({ ok: true });
	const contact = parseContact(body);
	if (contact === null) return invalid();
	const ip = request.headers.get('CF-Connecting-IP');
	if (ip === null) {
		throw new Error('Missing CF-Connecting-IP header');
	}
	const token = readTurnstileToken(body);
	if (token === null || !(await verifyTurnstile(env.TURNSTILE_SECRET_KEY, token, ip))) return captchaFailed();
	const now = Math.floor(Date.now() / 1000);
	const ipHash = await hashIp(ip, env.IP_HASH_KEY);

	if (await isBlocked(env.DB, ipHash)) return blocked();

	const [counts, globalToday] = await Promise.all([countIpSubmissions(env.DB, ipHash, now), countGlobalToday(env.DB, now)]);
	const decision = decide(counts, globalToday);
	if (decision === 'block') {
		await blockIp(env.DB, ipHash, now);
		return blocked();
	}
	if (decision === 'rate_limited') return rateLimited();
	try {
		await sendMessage(env.TELEGRAM_BOT_TOKEN, env.TELEGRAM_CHAT_ID, formatContact(contact));
	} catch (error) {
		console.error(error);
		return deliveryFailed();
	}
	try {
		await recordSubmission(env.DB, ipHash, now);
	} catch (error) {
		console.error(error);
	}
	return Response.json({ ok: true });
}

function webhookReply(chatId: string, text: string): Response {
	return Response.json({ method: 'sendMessage', chat_id: chatId, text });
}

async function handleTelegram(request: Request, env: Env): Promise<Response> {
	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return Response.json({ ok: true });
	}
	const text = parseAdminText(body, env.TELEGRAM_CHAT_ID);
	if (text === null) return Response.json({ ok: true });
	const now = Math.floor(Date.now() / 1000);
	return webhookReply(env.TELEGRAM_CHAT_ID, await handleCommand(text, env.DB, now));
}

export default {
	async fetch(request, env, ctx): Promise<Response> {
		const { pathname } = new URL(request.url);

		if (pathname === '/contact') {
			if (request.method === 'OPTIONS') return preflight(env.ALLOWED_ORIGIN);
			return withCors(await handleContact(request, env), env.ALLOWED_ORIGIN);
		}

		if (pathname === '/telegram') {
			if (request.method !== 'POST') {
				return methodNotAllowed('POST');
			}
			if (!isValidSecret(request.headers.get('X-Telegram-Bot-Api-Secret-Token'), env.TELEGRAM_WEBHOOK_SECRET)) {
				return unauthorized();
			}
			return handleTelegram(request, env);
		}

		return notFound();
	},

	async scheduled(controller, env, ctx): Promise<void> {
		const now = Math.floor(controller.scheduledTime / 1000);
		ctx.waitUntil(
			deleteOldSubmissions(env.DB, now).then((deleted) => {
				console.log(`Cleanup: deleted ${deleted} old submissions`);
			}),
		);
	},
} satisfies ExportedHandler<Env>;
