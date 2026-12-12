"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { threadSegment, threadUrl } from "../../agent/lib/thread-url";
import type { Member } from "./types";

export function useSelectedBot(members: readonly Member[]) {
	const { thread } = useParams<{ thread?: string }>();
	const router = useRouter();
	const segment = thread ? decodeURIComponent(thread).toLowerCase() : "hq";

	const [last, setLast] = useState<{ segment: string; id: string } | null>(null);
	const member =
		members.find((entry) => threadSegment(entry.name) === segment) ??
		(last?.segment === segment ? members.find((entry) => entry.id === last.id) : undefined);
	if (member && (last?.segment !== segment || last.id !== member.id)) {
		setLast({ segment, id: member.id });
	}
	const path = threadUrl(member?.name ?? null);
	useEffect(() => {
		if (!members.length || window.location.pathname === path) return;
		router.replace(path + window.location.search + window.location.hash, { scroll: false });
	}, [members.length, path, router, thread]);

	const selectBot = (name: string) => {
		const next = threadUrl(name);
		if (next === window.location.pathname) return;
		router.push(next + window.location.search + window.location.hash, { scroll: false });
	};
	return { member, selectBot };
}
