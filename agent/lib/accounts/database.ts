import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

// Add new migrations at the end. An entry that has shipped must never change.
const MIGRATIONS = [
	`
	CREATE TABLE users (
		id TEXT PRIMARY KEY,
		email TEXT NOT NULL UNIQUE,
		name TEXT,
		password_hash TEXT,
		verified_at INTEGER
	) STRICT;

	CREATE TABLE sessions (
		token_digest TEXT PRIMARY KEY,
		user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
		created_at INTEGER NOT NULL,
		last_seen_at INTEGER NOT NULL,
		expires_at INTEGER NOT NULL,
		revoked_at INTEGER
	) STRICT;

	CREATE TABLE verification_codes (
		id TEXT PRIMARY KEY,
		user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
		password_hash TEXT NOT NULL,
		name TEXT,
		code_digest TEXT NOT NULL,
		expires_at INTEGER NOT NULL,
		attempts_left INTEGER NOT NULL,
		consumed_at INTEGER
	) STRICT;

	CREATE TABLE password_resets (
		token_digest TEXT PRIMARY KEY,
		user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
		expires_at INTEGER NOT NULL,
		consumed_at INTEGER
	) STRICT;

	CREATE TABLE workspaces (
		id TEXT PRIMARY KEY,
		owner_id TEXT NOT NULL UNIQUE REFERENCES users (id)
	) STRICT;

	CREATE TABLE rate_limits (
		key TEXT PRIMARY KEY,
		count INTEGER NOT NULL,
		resets_at INTEGER NOT NULL
	) STRICT;
	`,
	`ALTER TABLE users ADD COLUMN reminder_id TEXT;
	CREATE UNIQUE INDEX users_reminder ON users(reminder_id) WHERE reminder_id IS NOT NULL;`,
	`
	CREATE TABLE connections (
		workspace_id TEXT NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
		service TEXT NOT NULL,
		provider TEXT NOT NULL,
		team_id TEXT NOT NULL,
		project_id TEXT NOT NULL,
		secret TEXT NOT NULL,
		checked_at INTEGER NOT NULL,
		PRIMARY KEY (workspace_id, service)
	) STRICT;
	`,
	`
	CREATE TABLE connections_next (
		workspace_id TEXT NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
		service TEXT NOT NULL,
		provider TEXT NOT NULL,
		team_id TEXT,
		project_id TEXT,
		secret TEXT NOT NULL,
		checked_at INTEGER NOT NULL,
		PRIMARY KEY (workspace_id, service)
	) STRICT;
	INSERT INTO connections_next
		SELECT workspace_id, service, provider, team_id, project_id, secret, checked_at FROM connections;
	DROP TABLE connections;
	ALTER TABLE connections_next RENAME TO connections;
	`,
	`
	CREATE TABLE identities (
		provider TEXT NOT NULL,
		subject TEXT NOT NULL,
		user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
		PRIMARY KEY (provider, subject)
	) STRICT;
	`,
];

let opened: { path: string; database: DatabaseSync } | null = null;

export function database(): DatabaseSync {
	const path = process.env.BOT_DATABASE ?? ".data/chibu.sqlite";
	if (opened?.path === path) return opened.database;

	mkdirSync(dirname(path), { recursive: true });
	const db = new DatabaseSync(path);
	db.exec("PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;");
	migrate(db);
	opened?.database.close();
	opened = { path, database: db };
	return db;
}

// The version is read inside the transaction: the console and the agent may open a new database at once.
function migrate(db: DatabaseSync): void {
	transaction(db, () => {
		const applied = Number(db.prepare("PRAGMA user_version").get()?.user_version);
		for (const migration of MIGRATIONS.slice(applied)) db.exec(migration);
		db.exec(`PRAGMA user_version = ${MIGRATIONS.length}`);
	});
}

// `work` must be synchronous: an await inside would let another request write into this transaction.
export function transaction<T>(db: DatabaseSync, work: () => T): T {
	db.exec("BEGIN IMMEDIATE");
	try {
		const result = work();
		db.exec("COMMIT");
		return result;
	} catch (error) {
		db.exec("ROLLBACK");
		throw error;
	}
}
