import { describe, expect, it } from 'vitest';
import { isValidSecret } from '../src/webhook';

const SECRET = 'test-webhook-secret';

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

	it.each(['', 'test', `${SECRET}x`])('...: %s', (header) => {
		expect(isValidSecret('no-secret', SECRET)).toBe(false);
	});
});
