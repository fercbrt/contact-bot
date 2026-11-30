const encoder = new TextEncoder();

export function isValidSecret(header: string | null, secret: string): boolean {
	if (header === null) return false;
	const a = encoder.encode(header);
	const b = encoder.encode(secret);
	if (a.byteLength !== b.byteLength) return false;
	return crypto.subtle.timingSafeEqual(a, b);
}
