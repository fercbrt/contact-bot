import { countBlocked } from './blocked';
import { countGlobalToday, GLOBAL_DAILY_LIMIT } from './limits';

const HELP = ['Commands:', '/stats - submissions in the last 24 h and blocked IPs'].join('\n');

export async function statsText(db: D1Database, now: number): Promise<string> {
	const [today, blocked] = await Promise.all([countGlobalToday(db, now), countBlocked(db)]);
	return ['Stats', `Submissions (24 h): ${today}/${GLOBAL_DAILY_LIMIT}`, `Blocked IPs: ${blocked}`].join('\n');
}

export async function handleCommand(text: string, db: D1Database, now: number): Promise<string> {
	switch (text) {
		case '/stats':
			return statsText(db, now);
		default:
			return HELP;
	}
}
