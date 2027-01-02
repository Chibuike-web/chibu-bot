import { fromMarkdown } from "mdast-util-from-markdown";
import { toString } from "mdast-util-to-string";

import { cityOf, type Day, type Schedule } from "../../agent/lib/schedule";
import type { Presence, Routine } from "./types";

export const PRESENCE_LABEL: Readonly<Record<Presence, string>> = {
	idle: "Idle",
	thinking: "Thinking",
	working: "Working",
	waiting: "Needs you",
	blocked: "Blocked",
	done: "Done",
};

/** Feed lines saved while Bots still had an emoji start with one; the console shows faces instead. */
export const withoutEmoji = (text: string): string =>
	text.replace(/^\p{Extended_Pictographic}️?\s*/u, "");

export const sameDay = (left: Date, right: Date): boolean =>
	left.toDateString() === right.toDateString();

export const clock = (date: Date): string =>
	date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

export function plainText(markdown: string): string {
	return toString(fromMarkdown(markdown));
}

/** "7:34 PM" today, then "Yesterday", a weekday this week, and a date after that. */
export function shortWhen(iso: string | null | undefined): string {
	if (!iso) return "";
	const date = new Date(iso);
	const now = new Date();
	if (sameDay(date, now)) return clock(date);
	const yesterday = new Date(now);
	yesterday.setDate(now.getDate() - 1);
	if (sameDay(date, yesterday)) return "Yesterday";
	if (now.getTime() - date.getTime() < 6 * 86_400_000) {
		return date.toLocaleDateString([], { weekday: "long" });
	}
	return date.toLocaleDateString([], { month: "short", day: "numeric" });
}

export function libraryGroup(iso: string): string {
	const date = new Date(iso);
	const now = new Date();
	if (now.getTime() - date.getTime() < 7 * 86_400_000) return "This week";
	if (date.getFullYear() !== now.getFullYear())
		return date.toLocaleDateString([], { month: "long", year: "numeric" });
	const month = date.toLocaleDateString([], { month: "long" });
	return date.getMonth() === now.getMonth() ? `Earlier in ${month}` : month;
}

export function dividerWhen(iso: string): string {
	const date = new Date(iso);
	return sameDay(date, new Date()) ? clock(date) : `${shortWhen(iso)} ${clock(date)}`;
}

/** A time divider goes in after a half-hour gap, or when the day changes. */
export function needsDivider(previous: string | null, next: string): boolean {
	if (previous === null) return true;
	const before = new Date(previous);
	const after = new Date(next);
	return after.getTime() - before.getTime() > 30 * 60_000 || !sameDay(before, after);
}

export function runWhen(date: Date): string {
	const now = new Date();
	const tomorrow = new Date(now);
	tomorrow.setDate(now.getDate() + 1);
	let day = date.toLocaleDateString([], { month: "short", day: "numeric" });
	if (sameDay(date, now)) day = "today";
	else if (sameDay(date, tomorrow)) day = "tomorrow";
	else if (Math.abs(date.getTime() - now.getTime()) < 6 * 86_400_000)
		day = date.toLocaleDateString([], { weekday: "long" });
	return `${day} at ${clock(date)}`;
}

export const WEEK: readonly { value: Day; label: string }[] = [
	{ value: "mon", label: "Mon" },
	{ value: "tue", label: "Tue" },
	{ value: "wed", label: "Wed" },
	{ value: "thu", label: "Thu" },
	{ value: "fri", label: "Fri" },
	{ value: "sat", label: "Sat" },
	{ value: "sun", label: "Sun" },
];

export const WEEKDAYS: readonly Day[] = ["mon", "tue", "wed", "thu", "fri"];

export const localTimezone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Compare zones through this: Asia/Kolkata and Asia/Calcutta are one zone under two names. */
export const isLocalTimezone = (timezone: string): boolean =>
	Intl.DateTimeFormat([], { timeZone: timezone }).resolvedOptions().timeZone === localTimezone();

export const timeText = (hour: number, minute: number): string =>
	clock(new Date(2000, 0, 1, hour, minute));

export function timesFor(query: string): { value: string; label: string }[] {
	const typed = query.trim();
	let minutes: number[] = [];
	if (typed === "") {
		minutes = Array.from({ length: 48 }, (_, index) => index * 30);
	} else {
		const match = /^(\d{1,2})(?:[:.]?(\d{2}))?\s*(?:([ap])\.?m?\.?)?$/i.exec(typed);
		const hour = Number(match?.[1]);
		const minute = Number(match?.[2] ?? 0);
		const half = match?.[3]?.toLowerCase();
		if (match === null || hour > 23 || minute > 59) return [];
		const twelveHour = hour >= 1 && hour <= 12;
		if (!twelveHour) minutes = half === undefined ? [hour * 60 + minute] : [];
		else {
			const morning = (hour % 12) * 60 + minute;
			if (half !== "p") minutes.push(morning);
			if (half !== "a") minutes.push(morning + 720);
		}
	}
	return minutes.map((total) => {
		const hour = Math.floor(total / 60);
		const minute = total % 60;
		return {
			value: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`,
			label: timeText(hour, minute),
		};
	});
}

function clockScheduleText({ hour, minute, days = [], timezone }: Schedule): string {
	let when = WEEK.filter((day) => days.includes(day.value))
		.map((day) => day.label)
		.join(", ");
	if (days.length === 0 || days.length === 7) when = "Every day";
	else if (days.length === 5 && WEEKDAYS.every((day) => days.includes(day))) when = "Every weekday";
	const place = isLocalTimezone(timezone) ? "" : ` in ${cityOf(timezone)}`;
	return `${when} at ${timeText(hour, minute)}${place}`;
}

export function scheduleText(routine: Routine, paused: boolean): string {
	if (paused) return "Paused";
	const next = new Date(routine.nextRunAt);
	const at = clock(next);
	if (routine.schedule !== undefined) return clockScheduleText(routine.schedule);
	const every = routine.everyMinutes;
	if (every === null) return `Once, ${runWhen(next)}`;
	if (every === 1440) return `Every day at ${at}`;
	if (every === 10080) return `Every ${next.toLocaleDateString([], { weekday: "long" })} at ${at}`;
	if (every % 1440 === 0) return `Every ${every / 1440} days at ${at}`;
	if (every === 60) return "Every hour";
	if (every % 60 === 0) return `Every ${every / 60} hours`;
	return `Every ${every} minutes`;
}

export function bytes(count: number): string {
	if (count < 1024) return `${count} B`;
	if (count < 1_048_576) return `${Math.round(count / 1024)} KB`;
	return `${(count / 1_048_576).toFixed(1)} MB`;
}
