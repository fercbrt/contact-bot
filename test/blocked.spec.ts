import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { blockIp, countBlocked, isBlocked, unblockByPrefix } from '../src/blocked';
import { countIpSubmissions, recordSubmission } from '../src/limits';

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

describe('unblockByPrefix', () => {
	const HASH_A = 'a'.repeat(64);

	beforeEach(async () => {
		await env.DB.prepare('DELETE FROM blocked_ips').run();
		await env.DB.prepare('DELETE FROM submissions').run();
	});

	it('unblocks the ip whose hash starts with the prefix', async () => {
		await blockIp(env.DB, HASH_A, NOW);
		expect(await unblockByPrefix(env.DB, 'aaaaaaaa')).toBe('unblocked');
		expect(await isBlocked(env.DB, HASH_A)).toBe(false);
	});

	it('deletes the submissions of the unblocked ip so it is not blocked again', async () => {
		await blockIp(env.DB, HASH_A, NOW);
		await recordSubmission(env.DB, HASH_A, NOW - 60);
		await recordSubmission(env.DB, 'b'.repeat(64), NOW - 60);
		await unblockByPrefix(env.DB, 'aaaaaaaa');
		expect((await countIpSubmissions(env.DB, HASH_A, NOW)).month).toBe(0);
		expect((await countIpSubmissions(env.DB, 'b'.repeat(64), NOW)).month).toBe(1);
	});

	it('returns not_found when no hash starts with the prefix', async () => {
		await blockIp(env.DB, HASH_A, NOW);
		expect(await unblockByPrefix(env.DB, 'bbbbbbbb')).toBe('not_found');
		expect(await isBlocked(env.DB, HASH_A)).toBe(true);
	});

	it('returns ambiguous and unblocks nothing when several hashes share the prefix', async () => {
		await blockIp(env.DB, `aaaaaaaa1${'0'.repeat(55)}`, NOW);
		await blockIp(env.DB, `aaaaaaaa2${'0'.repeat(55)}`, NOW);
		expect(await unblockByPrefix(env.DB, 'aaaaaaaa')).toBe('ambiguous');
		expect(await countBlocked(env.DB)).toBe(2);
	});
});
