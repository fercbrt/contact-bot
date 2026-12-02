import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { blockIp } from '../src/blocked';
import { blockedText, handleCommand, statsText } from '../src/commands';
import { recordSubmission } from '../src/limits';

const NOW = 1_800_000_000;

describe('statsText', () => {
	beforeEach(async () => {
		await env.DB.prepare('DELETE FROM submissions').run();
		await env.DB.prepare('DELETE FROM blocked_ips').run();
	});

	it('shows submissions in the last day and blocked ips', async () => {
		await recordSubmission(env.DB, 'hash-a', NOW - 60);
		await recordSubmission(env.DB, 'hash-b', NOW - 60);
		await recordSubmission(env.DB, 'hash-c', NOW - 60 * 60 * 24 * 2); // 2 days ago
		await blockIp(env.DB, 'hash-d', NOW);
		expect(await statsText(env.DB, NOW)).toBe('Stats\nSubmissions (24 h): 2/20\nBlocked IPs: 1');
	});
});

describe('handleCommand', () => {
	beforeEach(async () => {
		await env.DB.prepare('DELETE FROM submissions').run();
		await env.DB.prepare('DELETE FROM blocked_ips').run();
	});

	it('answers /stats with the stats text', async () => {
		expect(await handleCommand('/stats', env.DB, NOW)).toBe(await statsText(env.DB, NOW));
	});

	it.each(['/unknown', 'hello', ''])('answers %s with the help text', async (text) => {
		expect(await handleCommand(text, env.DB, NOW)).toContain(
			['Commands:', '/stats - submissions in the last 24 h and blocked IPs'].join('\n'),
		);
	});

	it('answers /blocked with the blocked list', async () => {
		expect(await handleCommand('/blocked', env.DB, NOW)).toBe(await blockedText(env.DB));
	});
});

describe('blockedText', () => {
	beforeEach(async () => {
		await env.DB.prepare('DELETE FROM blocked_ips').run();
	});

	it('says there are no blocked ips when the list is empty', async () => {
		expect(await blockedText(env.DB)).toBe('No blocked IPs');
	});

	it('lists the newest first with a short id and the date', async () => {
		await blockIp(env.DB, 'a'.repeat(64), NOW - 60 * 60 * 24);
		await blockIp(env.DB, 'b'.repeat(64), NOW);
		expect(await blockedText(env.DB)).toBe('Blocked IPs (2):\nbbbbbbbb  2027-01-15\naaaaaaaa  2027-01-14');
	});

	it('shows the total but lists at most 20', async () => {
		for (let i = 0; i < 25; i++) {
			await blockIp(env.DB, `hash-${i}`, NOW + i);
		}
		const lines = (await blockedText(env.DB)).split('\n');
		expect(lines[0]).toBe('Blocked IPs (25):');
		expect(lines).toHaveLength(21);
	});
});

describe('unblockText', () => {
	beforeEach(async () => {
		await env.DB.prepare('DELETE FROM blocked_ips').run();
	});

	it('unblocks by id and confirms it', async () => {
		await blockIp(env.DB, 'a'.repeat(64), NOW);
		expect(await handleCommand('/unblock aaaaaaaa', env.DB, NOW)).toBe('Unblocked aaaaaaaa');
		expect(await blockedText(env.DB)).toBe('No blocked IPs');
	});

	it('accepts an uppercase id', async () => {
		await blockIp(env.DB, 'a'.repeat(64), NOW);
		expect(await handleCommand('/unblock AAAAAAAA', env.DB, NOW)).toBe('Unblocked aaaaaaaa');
	});

	it('reports an unknown id', async () => {
		expect(await handleCommand('/unblock bbbbbbbb', env.DB, NOW)).toBe('No blocked IP with id bbbbbbbb');
	});

	it.each(['/unblock', '/unblock abc', '/unblock aaaaaaaaa', '/unblock %%%%%%%%', '/unblock zzzzzzzz'])(
		'answers %s with the usage text',
		async (text) => {
			expect(await handleCommand(text, env.DB, NOW)).toContain('Usage: /unblock <id>');
		},
	);
});
