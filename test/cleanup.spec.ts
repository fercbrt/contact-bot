import { createExecutionContext, createScheduledController, env, waitOnExecutionContext } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import worker from '../src/index';
import { countGlobalToday, countIpSubmissions, deleteOldSubmissions, recordSubmission } from '../src/limits';
import { blockIp, isBlocked } from '../src/blocked';

const NOW = 1_800_000_000;
const DAY = 60 * 60 * 24;

async function countAll(): Promise<number> {
	const row = await env.DB.prepare('SELECT COUNT(*) AS count FROM submissions').first<{ count: number }>();
	return row?.count ?? -1;
}

describe('deleteOldSubmissions', () => {
	beforeEach(async () => {
		await env.DB.prepare('DELETE FROM submissions').run();
		await env.DB.prepare('DELETE FROM blocked_ips').run();
	});

	it('deletes submissions at least 30 days old and keeps newer ones', async () => {
		await recordSubmission(env.DB, 'hash-a', NOW - 31 * DAY);
		await recordSubmission(env.DB, 'hash-a', NOW - 30 * DAY);
		await recordSubmission(env.DB, 'hash-a', NOW - 29 * DAY);
		await recordSubmission(env.DB, 'hash-b', NOW - 60);
		expect(await deleteOldSubmissions(env.DB, NOW)).toBe(2);
		expect(await countAll()).toBe(2);
		expect((await countIpSubmissions(env.DB, 'hash-a', NOW)).month).toBe(1);
		expect(await countGlobalToday(env.DB, NOW)).toBe(1);
	});

	it('keeps blocked ips', async () => {
		await blockIp(env.DB, 'hash-a', NOW - 90 * DAY);
		await deleteOldSubmissions(env.DB, NOW);
		expect(await isBlocked(env.DB, 'hash-a')).toBe(true);
	});
});

describe('scheduled handler', () => {
	beforeEach(async () => {
		await env.DB.prepare('DELETE FROM submissions').run();
	});

	it('runs the cleanup at the scheduled time', async () => {
		await recordSubmission(env.DB, 'hash-a', NOW - 31 * DAY);
		await recordSubmission(env.DB, 'hash-a', NOW - 60);
		const controller = createScheduledController({ scheduledTime: NOW * 1000, cron: '0 3 * * *' });
		const ctx = createExecutionContext();
		await worker.scheduled(controller, env, ctx);
		await waitOnExecutionContext(ctx);
		expect(await countAll()).toBe(1);
	});
});
