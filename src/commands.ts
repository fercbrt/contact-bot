import { countBlocked } from './blocked';
import { countGlobalToday, GLOBAL_DAILY_LIMIT } from './limits';

export async function statsText(db: D1Database, now: number): Promise<string> {
	const [today, blocked] = await Promise.all([countGlobalToday(db, now), countBlocked(db)]);
	return ['Stats', `Submissions (24 h): ${today}/${GLOBAL_DAILY_LIMIT}`, `Blocked IPs: ${blocked}`].join('\n');
}
