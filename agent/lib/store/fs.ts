import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, relative, sep } from "node:path";
import { setTimeout } from "node:timers/promises";

import { KvConflictError, type Kv, type KvPutOptions } from "./kv";

/** `encodeURIComponent` leaves ".." alone, and an id a model made up would then read files outside its folder. */
const encodeSegment = (segment: string) =>
	segment === "." || segment === ".."
		? segment.replaceAll(".", "%2E")
		: encodeURIComponent(segment);
const encode = (key: string) => key.split("/").map(encodeSegment).join(sep);
const decode = (path: string) => path.split(sep).map(decodeURIComponent).join("/");
const hash = (value: string) => createHash("sha256").update(value).digest("hex").slice(0, 32);

const REPLACE_ATTEMPTS = 100;

/** Windows refuses to replace a file while anything has it open, even to read it. A read is over in milliseconds, so try again after a random wait: an even one can keep landing on the next read. */
async function replaceFile(staging: string, path: string): Promise<void> {
	for (let attempt = 1; ; attempt += 1) {
		try {
			await rename(staging, path);
			return;
		} catch (error) {
			const code = (error as NodeJS.ErrnoException).code;
			const inUse = code === "EPERM" || code === "EACCES" || code === "EBUSY";
			if (!inUse || attempt === REPLACE_ATTEMPTS) throw error;
			await setTimeout(Math.random() * 50);
		}
	}
}

async function writeAtomic(path: string, value: string | Uint8Array) {
	await mkdir(dirname(path), { recursive: true });
	// Each writer owns its staging file, even when binary writes overlap.
	const staging = `${path}.${randomUUID()}.tmp`;
	try {
		await writeFile(staging, value);
		await replaceFile(staging, path);
	} catch (error) {
		// Preserve the original write error if cleanup also fails.
		await rm(staging, { force: true }).catch(() => undefined);
		throw error;
	}
}

/**
 * Runs one key's writes one at a time. A conditional put reads the version and
 * then writes; without this, two writers that both read the same version both
 * pass the check and the later one silently overwrites the earlier one. That
 * lost the model's memory saves when it saved two things in one step. Blob
 * checks the version on the server; on disk this queue is the check.
 */
function perKey() {
	const tails = new Map<string, Promise<void>>();
	return async function serial<T>(key: string, work: () => Promise<T>): Promise<T> {
		const previous = tails.get(key) ?? Promise.resolve();
		let release: () => void = () => undefined;
		const tail = new Promise<void>((resolve) => {
			release = resolve;
		});
		tails.set(key, tail);
		await previous;
		try {
			return await work();
		} finally {
			release();
			if (tails.get(key) === tail) tails.delete(key);
		}
	};
}

/**
 * Local-disk storage for `eve dev`, so a roster of bots and their job history
 * survive a restart without any cloud dependency.
 */
export function fileKv(root: string): Kv {
	const pathFor = (key: string) => join(root, encode(key));
	const serial = perKey();

	return {
		name: `fs(${root})`,
		async get(key) {
			try {
				const value = await readFile(pathFor(key), "utf8");
				return { value, version: hash(value) };
			} catch (error) {
				if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
				throw error;
			}
		},
		put(key, value, options: KvPutOptions = {}) {
			return serial(key, async () => {
				const path = pathFor(key);
				if (options.expectedVersion !== undefined) {
					const current = await this.get(key);
					const matches =
						options.expectedVersion === null
							? current === null
							: current?.version === options.expectedVersion;
					if (!matches) throw new KvConflictError(key);
				}
				await writeAtomic(path, value);
				return hash(value);
			});
		},
		delete(key) {
			return serial(key, () => rm(pathFor(key), { force: true }));
		},
		putBytes(key, bytes) {
			return writeAtomic(pathFor(key), bytes);
		},
		async getBytes(key) {
			try {
				return new Uint8Array(await readFile(pathFor(key)));
			} catch (error) {
				if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
				throw error;
			}
		},
		async list(prefix) {
			// Walk only the directory the prefix names, not the whole store: the tick
			// lists the open-job index on every run and must not pay for history.
			const cut = prefix.lastIndexOf("/");
			const base = cut < 0 ? root : join(root, encode(prefix.slice(0, cut)));
			const keys: string[] = [];
			await walk(root, base, keys);
			return keys.filter((key) => key.startsWith(prefix)).sort();
		},
	};
}

async function walk(root: string, dir: string, out: string[]): Promise<void> {
	let entries;
	try {
		entries = await readdir(dir, { withFileTypes: true });
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
		throw error;
	}
	for (const entry of entries) {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) {
			await walk(root, path, out);
		} else if (!entry.name.endsWith(".tmp")) {
			out.push(decode(relative(root, path)));
		}
	}
}
