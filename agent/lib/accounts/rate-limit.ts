import { database, transaction } from "./database";

export interface Limit {
	readonly key: string;
	readonly max: number;
	readonly minutes: number;
}

// List the narrowest limit first: counting stops at the first one exceeded, so a blocked caller never
// uses up a limit that everyone shares.
export function allowed(limits: readonly Limit[]): boolean {
	const db = database();
	const now = Date.now();

	return transaction(db, () => {
		db.prepare("DELETE FROM rate_limits WHERE resets_at <= ?").run(now);

		for (const { key, max, minutes } of limits) {
			const row = db
				.prepare(
					`INSERT INTO rate_limits (key, count, resets_at) VALUES (?, 1, ?)
					ON CONFLICT (key) DO UPDATE SET count = count + 1
					RETURNING count`,
				)
				.get(key, now + minutes * 60_000);
			if (Number(row?.count) > max) return false;
		}
		return true;
	});
}
