import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { blockIp } from '../src/blocked';
import { handleCommand, statsText } from '../src/commands';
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
});
