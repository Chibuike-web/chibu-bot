import { randomBytes, scrypt, type ScryptOptions, timingSafeEqual } from "node:crypto";

const COST = { N: 2 ** 15, r: 8, p: 3 };
const KEY_BYTES = 32;
const MAX_AT_ONCE = 2;

let running = 0;
const waiting: (() => void)[] = [];

function derive(password: string, salt: Buffer, options: ScryptOptions): Promise<Buffer> {
	return new Promise((resolve, reject) => {
		scrypt(password, salt, KEY_BYTES, { ...options, maxmem: 64 * 1024 * 1024 }, (error, key) => {
			if (error) reject(error);
			else resolve(key);
		});
	});
}

// Each hash holds 32 MB, so the number running at once is capped.
async function limited(password: string, salt: Buffer, options: ScryptOptions): Promise<Buffer> {
	if (running < MAX_AT_ONCE) running += 1;
	else await new Promise<void>((resolve) => waiting.push(resolve));

	try {
		return await derive(password, salt, options);
	} finally {
		const next = waiting.shift();
		if (next) next();
		else running -= 1;
	}
}

export async function hashPassword(password: string): Promise<string> {
	const salt = randomBytes(16);
	const key = await limited(password, salt, COST);
	return [
		"scrypt",
		COST.N,
		COST.r,
		COST.p,
		salt.toString("base64url"),
		key.toString("base64url"),
	].join("$");
}

let unknownAccount: Promise<string> | null = null;

/** A null hash still costs one hash, so an unknown email takes as long as a wrong password. */
export async function checkPassword(password: string, stored: string | null): Promise<boolean> {
	unknownAccount ??= hashPassword(randomBytes(32).toString("base64url"));
	const [, N, r, p, salt = "", key = ""] = (stored ?? (await unknownAccount)).split("$");
	const options = { N: Number(N), r: Number(r), p: Number(p) };
	const actual = await limited(password, Buffer.from(salt, "base64url"), options);
	const matches = timingSafeEqual(actual, Buffer.from(key, "base64url"));
	return stored !== null && matches;
}
