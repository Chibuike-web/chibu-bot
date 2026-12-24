const ALPHABET = "abcdefghijkmnpqrstuvwxyz23456789";

/** Short, readable, collision-resistant ids: `bot_k3f9x2`, `job_9dq4mt`. */
export function newId(prefix: string): string {
	return idFrom(prefix, crypto.getRandomValues(new Uint8Array(6)));
}

export function idFrom(prefix: string, bytes: Uint8Array): string {
	let out = "";
	for (const byte of bytes.subarray(0, 6)) out += ALPHABET[byte % ALPHABET.length];
	return `${prefix}_${out}`;
}

/** Sortable activity keys, so the feed lists newest-last without an index. */
export function timeKey(at: string): string {
	return `${new Date(at).getTime().toString().padStart(14, "0")}-${newId("e").slice(2)}`;
}

export function slug(value: string): string {
	return value
		.toLowerCase()
		.replaceAll(/[^a-z0-9]+/g, "-")
		.replaceAll(/^-|-$/g, "")
		.slice(0, 40);
}
