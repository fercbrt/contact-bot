import { describe, expect, it } from 'vitest';
import { isValidSecret, parseAdminText } from '../src/webhook';

const SECRET = 'test-webhook-secret';
const ADMIN = '123';

function update(message: unknown) {
	return { update_id: 1, message };
}

describe('parseAdminText', () => {
	it('returns the trimmed text of a message from the admin chat', () => {
		expect(parseAdminText(update({ chat: { id: 123 }, text: ' /stats ' }), ADMIN)).toBe('/stats');
	});

	it('ignores messages from other chats', () => {
		expect(parseAdminText(update({ chat: { id: 999 }, text: '/stats' }), ADMIN)).toBe(null);
	});

	it.each([
		['null body', null],
		['string body', 'hello'],
		['no message', { update_id: 1 }],
		['edited message', { update_id: 1, edited_message: { chat: { id: 123 }, text: '/stats' } }],
		['null message', update(null)],
		['no chat', update({ text: '/stats' })],
		['string chat id', update({ chat: { id: '123' }, text: '/stats' })],
		['no text (e.g. a photo)', update({ chat: { id: 123 } })],
		['non-string text', update({ chat: { id: 123 }, text: 42 })],
	])('returns null for %s', (_case, body) => {
		expect(parseAdminText(body, ADMIN)).toBe(null);
	});
});

describe('isValidSecret', () => {
	it('accepts the exact secret', () => {
		expect(isValidSecret(SECRET, SECRET)).toBe(true);
	});

	it('rejects a missing header', () => {
		expect(isValidSecret(null, SECRET)).toBe(false);
	});

	it('rejects a wrong secret of the same length', () => {
		expect(isValidSecret('test-webhook-secrek', SECRET)).toBe(false);
	});

	it.each(['', 'test', `${SECRET}x`])('rejects a secret of a different length: %s', (header) => {
		expect(isValidSecret(header, SECRET)).toBe(false);
	});
});
