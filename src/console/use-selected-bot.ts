"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect } from "react";
import { threadUrl } from "../../agent/lib/thread-url";

export function useSelectedBot() {
	const { thread } = useParams<{ thread?: string }>();
	const router = useRouter();
	const selectedId = thread ?? "hq";

	// Old notifications used /bot?thread=... . Replace that entry so Back skips the redirect.
	useEffect(() => {
		const url = new URL(window.location.href);
		const legacy = url.searchParams.get("thread");
		if (legacy === null && thread !== "hq") return;
		url.searchParams.delete("thread");
		router.replace(threadUrl(thread ?? legacy) + url.search + url.hash, { scroll: false });
	}, [router, thread]);

	const selectBot = (id: string) => {
		if (id === selectedId) return;
		router.push(threadUrl(id) + window.location.search + window.location.hash, { scroll: false });
	};
	return { selectedId, selectBot };
}
