import { countBlocked, listBlocked } from './blocked';
import { countGlobalToday, GLOBAL_DAILY_LIMIT } from './limits';

export const ID_LENGTH = 8;

const BLOCKED_LIST_LIMIT = 20;
const HELP = ['Commands:', '/stats - submissions in the last 24 h and blocked IPs', '/blocked - list blocked IPs'].join('\n');

function formatDate(seconds: number): string {
	return new Date(seconds * 1000).toISOString().slice(0, 10);
}

export async function statsText(db: D1Database, now: number): Promise<string> {
	const [today, blocked] = await Promise.all([countGlobalToday(db, now), countBlocked(db)]);
	return ['Stats', `Submissions (24 h): ${today}/${GLOBAL_DAILY_LIMIT}`, `Blocked IPs: ${blocked}`].join('\n');
}

export async function handleCommand(text: string, db: D1Database, now: number): Promise<string> {
	switch (text) {
		case '/stats':
			return statsText(db, now);
		case '/blocked':
			return blockedText(db);
		default:
			return HELP;
	}
}

export async function blockedText(db: D1Database): Promise<string> {
	const [total, rows] = await Promise.all([countBlocked(db), listBlocked(db, BLOCKED_LIST_LIMIT)]);
	if (total === 0) return 'No blocked IPs';
	const lines = rows.map((row) => `${row.ip_hash.slice(0, ID_LENGTH)}  ${formatDate(row.blocked_at)}`);
	return [`Blocked IPs (${total}):`, ...lines].join('\n');
}
