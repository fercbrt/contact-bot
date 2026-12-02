// Hidden form field that people never see; bots that fill every field do.
export const HONEYPOT_FIELD = 'website';
export const TURNSTILE_FIELD = 'turnstileToken';

export const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const MAX_TOKEN_LENGTH = 2048;

function field(body: unknown, name: string): unknown {
	if (typeof body !== 'object' || body === null) return undefined;
	return (body as Record<string, unknown>)[name];
}

export function isHoneypotFilled(body: unknown): boolean {
	const value = field(body, HONEYPOT_FIELD);
	return value !== undefined && value !== null && value !== '';
}

export function readTurnstileToken(body: unknown): string | null {
	const token = field(body, TURNSTILE_FIELD);
	if (typeof token !== 'string' || token.length === 0 || token.length > MAX_TOKEN_LENGTH) return null;
	return token;
}

// Throws if siteverify itself fails (network or 5xx): the Worker answers 500
// instead of letting the message through unverified.
export async function verifyTurnstile(secret: string, token: string, ip: string): Promise<boolean> {
	const res = await fetch(SITEVERIFY_URL, {
		method: 'POST',
		body: new URLSearchParams({ secret, response: token, remoteip: ip }),
	});
	if (!res.ok) {
		throw new Error(`Turnstile siteverify failed: ${res.status}`);
	}
	const data = (await res.json()) as { success?: boolean };
	return data.success === true;
}
