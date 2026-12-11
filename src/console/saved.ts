import { useSyncExternalStore } from "react";

const listeners = new Set<() => void>();

export function readSaved(key: string): string | null {
	try {
		return window.localStorage.getItem(key);
	} catch {
		return null;
	}
}

export function save(key: string, value: string): void {
	try {
		window.localStorage.setItem(key, value);
	} catch {}
	for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

export function useSaved(key: string, fallback: string): string {
	return useSyncExternalStore(
		subscribe,
		() => readSaved(key) ?? fallback,
		() => fallback,
	);
}
