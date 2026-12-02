import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { blockIp } from '../src/blocked';
import { statsText } from '../src/commands';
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