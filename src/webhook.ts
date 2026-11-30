const encoder = new TextEncoder();

export function isValidSecret(header: string | null, secret: string): boolean {
	if (header === null) return false;
	const a = encoder.encode(header);
	const b = encoder.encode(secret);
	if (a.byteLength !== b.byteLength) return false;
	return crypto.subtle.timingSafeEqual(a, b);
}

export function parseAdminText(body: unknown, adminChatId: string): string | null {
	if (typeof body !== 'object' || body === null) return null;
	const message = (body as Record<string, unknown>).message;
	if (typeof message !== 'object' || message === null) return null;

	const { chat, text } = message as Record<string, unknown>;
	if (typeof chat !== 'object' || chat === null) return null;
	const chatId = (chat as Record<string, unknown>).id;

	if (typeof chatId !== 'number' || String(chatId) !== adminChatId) return null;
	if (typeof text !== 'string') return null;
	return text.trim();
}
