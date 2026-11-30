import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { countGlobalToday, countIpSubmissions, decide, recordSubmission, type IpCounts } from '../src/limits';

const NOW = 1_800_000_000;
const IP = 'hash-a';

async function insertSubmission(ipHash: string, createdAt: number): Promise<void> {
	await env.DB.prepare('INSERT INTO submissions (ip_hash, created_at) VALUES (?1, ?2)').bind(ipHash, createdAt).run();
}

describe('countIpSubmissions', () => {
	beforeEach(async () => {
		await env.DB.prepare('DELETE FROM SUBMISSIONS').run();
	});
	it('returns zeros when the ip has no submissions', async () => {
		expect(await countIpSubmissions(env.DB, IP, NOW)).toEqual({ hour: 0, day: 0, week: 0, month: 0 });
	});

	it('counts a recent submission in every window', async () => {
		await insertSubmission(IP, NOW - 60);
		expect(await countIpSubmissions(env.DB, IP, NOW)).toEqual({ hour: 1, day: 1, week: 1, month: 1 });
	});

	it('counts each submission only in the windows that contain it', async () => {
		await insertSubmission(IP, NOW - 60); // 1 minute ago
		await insertSubmission(IP, NOW - 60 * 60 * 2); // 2 hours ago
		await insertSubmission(IP, NOW - 60 * 60 * 24 * 2); // 2 days ago
		await insertSubmission(IP, NOW - 60 * 60 * 24 * 10); // 10 days ago
		await insertSubmission(IP, NOW - 60 * 60 * 24 * 31); // 31 days ago
		expect(await countIpSubmissions(env.DB, IP, NOW)).toEqual({ hour: 1, day: 2, week: 3, month: 4 });
	});

	it('excludes a submission exactly one hour old from the hour window', async () => {
		await insertSubmission(IP, NOW - 60 * 60);
		expect(await countIpSubmissions(env.DB, IP, NOW)).toEqual({ hour: 0, day: 1, week: 1, month: 1 });
	});

	it('ignores submissions from other ips', async () => {
		await insertSubmission('hash-b', NOW - 60);
		expect(await countIpSubmissions(env.DB, IP, NOW)).toEqual({ hour: 0, day: 0, week: 0, month: 0 });
	});
});

// Each count is one below its limit
const BELOW_LIMITS: IpCounts = { hour: 1, day: 2, week: 3, month: 4 };

describe('decide', () => {
	it('allows when every count is below its limit', () => {
		expect(decide(BELOW_LIMITS, 19)).toBe('allow');
	});

	it.each([
		['hour', { ...BELOW_LIMITS, hour: 2 }],
		['day', { ...BELOW_LIMITS, day: 3 }],
		['week', { ...BELOW_LIMITS, week: 4 }],
	])('rate limits when the %s limit is reached', (_window, counts) => {
		expect(decide(counts, 0)).toBe('rate_limited');
	});

	it('blocks when the month limit is reached', () => {
		expect(decide({ ...BELOW_LIMITS, month: 5 }, 0)).toBe('block');
	});

	it('rate limits when the global daily limit is reached', () => {
		expect(decide(BELOW_LIMITS, 20)).toBe('rate_limited');
	});

	it('blocks before any other limit', () => {
		expect(decide({ hour: 2, day: 3, week: 4, month: 5 }, 20)).toBe('block');
	});
});

describe('countGlobalToday', () => {
	beforeEach(async () => {
		await env.DB.prepare('DELETE FROM submissions').run();
	});

	it('returns 0 when there are no submissions', async () => {
		expect(await countGlobalToday(env.DB, NOW)).toBe(0);
	});

	it('counts submissions from every ip in the last day', async () => {
		await insertSubmission('hash-a', NOW - 60);
		await insertSubmission('hash-b', NOW - 60 * 60);
		await insertSubmission('hash-c', NOW - 60 * 60 * 24 * 2); // 2 days ago
		expect(await countGlobalToday(env.DB, NOW)).toBe(2);
	});

	it('excludes a submission exactly one day old', async () => {
		await insertSubmission(IP, NOW - 60 * 60 * 24);
		expect(await countGlobalToday(env.DB, NOW)).toBe(0);
	});
});

describe('recordSubmission', () => {
	beforeEach(async () => {
		await env.DB.prepare('DELETE FROM submissions').run();
	});

	it('records a submission that the counters see', async () => {
		await recordSubmission(env.DB, IP, NOW - 60);
		expect(await countIpSubmissions(env.DB, IP, NOW)).toEqual({ hour: 1, day: 1, week: 1, month: 1 });
		expect(await countGlobalToday(env.DB, NOW)).toBe(1);
	});
});
