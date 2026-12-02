import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { blockIp, countBlocked, isBlocked } from '../src/blocked';

const NOW = 1_800_000_000;
const IP = 'hash-a';

describe('blocked ips', () => {
	beforeEach(async () => {
		await env.DB.prepare('DELETE FROM blocked_ips').run();
	});

	it('reports an ip as not blocked by default', async () => {
		expect(await isBlocked(env.DB, IP)).toBe(false);
	});

	it('reports an ip as blocked after blocking it', async () => {
		await blockIp(env.DB, IP, NOW);
		expect(await isBlocked(env.DB, IP)).toBe(true);
	});

	it('does not block other ips', async () => {
		await blockIp(env.DB, 'hash-b', NOW);
		expect(await isBlocked(env.DB, IP)).toBe(false);
	});

	it('keeps the first block time when blocking twice', async () => {
		await blockIp(env.DB, IP, NOW);
		await blockIp(env.DB, IP, NOW + NOW);
		const row = await env.DB.prepare('SELECT blocked_at FROM blocked_ips WHERE ip_hash = ?1').bind(IP).first<{ blocked_at: number }>();
		expect(row?.blocked_at).toBe(NOW);
	});

	it('counts blocked ips', async () => {
        await blockIp(env.DB, 'hash-a', NOW);
        await blockIp(env.DB, 'hash-b', NOW);
        expect(await countBlocked(env.DB)).toBe(2);
});
});
