export async function isBlocked(db: D1Database, ipHash: string): Promise<boolean> {
	const row = await db.prepare('SELECT 1 FROM blocked_ips WHERE ip_hash = ?1').bind(ipHash).first();
	return row !== null;
}

export async function blockIp(db: D1Database, ipHash: string, now: number): Promise<void> {
	await db
		.prepare('INSERT INTO blocked_ips (ip_hash, blocked_at) VALUES (?1, ?2) ON CONFLICT (ip_hash) DO NOTHING')
		.bind(ipHash, now)
		.run();
}

export async function countBlocked(db: D1Database): Promise<number> {
	const row = await db
		.prepare(
			`SELECT
                    COUNT(*) AS count
                    FROM blocked_ips`,
		)
		.first<{ count: number }>();
	if (row === null) {
		throw new Error('Blocked count query returned no row');
	}
	return row.count;
}
