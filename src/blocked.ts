export interface BlockedIp {
	ip_hash: string;
	blocked_at: number;
}

export type UnblockResult = 'unblocked' | 'not_found' | 'ambiguous';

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
	const row = await db.prepare('SELECT COUNT(*) AS count FROM blocked_ips').first<{ count: number }>();
	if (row === null) {
		throw new Error('Blocked count query returned no row');
	}
	return row.count;
}

export async function listBlocked(db: D1Database, limit: number): Promise<BlockedIp[]> {
	const { results } = await db
		.prepare('SELECT ip_hash, blocked_at FROM blocked_ips ORDER BY blocked_at DESC LIMIT ?1')
		.bind(limit)
		.all<BlockedIp>();
	return results;
}

export async function unblockByPrefix(db: D1Database, prefix: string): Promise<UnblockResult> {
	const { results } = await db
		.prepare('SELECT ip_hash FROM blocked_ips WHERE substr(ip_hash, 1, ?2) = ?1 LIMIT 2')
		.bind(prefix, prefix.length)
		.all<{ ip_hash: string }>();

	if (results.length === 0) return 'not_found';
	if (results.length > 1) return 'ambiguous';

	const ipHash = results[0].ip_hash;
	// Delete the block and the IP's submissions together: otherwise its old
	// submissions would re-block it on its next request.
	await db.batch([
		db.prepare('DELETE FROM blocked_ips WHERE ip_hash = ?1').bind(ipHash),
		db.prepare('DELETE FROM submissions WHERE ip_hash = ?1').bind(ipHash),
	]);
	return 'unblocked';
}
