import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { runWhen, scheduleText, timesFor, timeText } from "../src/console/format";
import type { Schedule } from "../agent/lib/schedule";
import type { Routine } from "../src/console/types";

const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const routine = (schedule: Schedule): Routine => ({
	jobId: "job_1",
	title: "Morning inbox sweep",
	everyMinutes: null,
	schedule,
	nextRunAt: "2026-12-24T08:30:00.000Z",
	status: "scheduled",
	lastRunAt: null,
});

describe("scheduleText", () => {
	const at = timeText(8, 30);

	it("names the days a clock routine runs", () => {
		const text = (days?: Schedule["days"]) =>
			scheduleText(routine({ hour: 8, minute: 30, days, timezone }), false);
		expect(text()).toBe(`Every day at ${at}`);
		expect(text(["mon", "tue", "wed", "thu", "fri"])).toBe(`Every weekday at ${at}`);
		expect(text(["fri", "mon"])).toBe(`Mon, Fri at ${at}`);
	});

	it("names the city only when it is not the viewer's own timezone", () => {
		const away = timezone === "Asia/Tokyo" ? "America/New_York" : "Asia/Tokyo";
		const city = away === "Asia/Tokyo" ? "Tokyo" : "New York";
		expect(scheduleText(routine({ hour: 8, minute: 30, timezone: away }), false)).toBe(
			`Every day at ${at} in ${city}`,
		);
	});
});

describe("timesFor", () => {
	const values = (query: string) => timesFor(query).map((option) => option.value);

	it("offers every half hour before anything is typed", () => {
		expect(values("")).toHaveLength(48);
	});

	it("offers the morning and the evening for a bare time", () => {
		expect(values("7:45")).toEqual(["07:45", "19:45"]);
		expect(values("745")).toEqual(["07:45", "19:45"]);
		expect(values("12")).toEqual(["00:00", "12:00"]);
	});

	it("takes am, pm and 24-hour times at their word", () => {
		expect(values("7:45 pm")).toEqual(["19:45"]);
		expect(values("12am")).toEqual(["00:00"]);
		expect(values("19:45")).toEqual(["19:45"]);
	});

	it("offers nothing for what is not a time", () => {
		for (const query of ["25", "7:75", "13pm", "noon"]) expect(values(query)).toEqual([]);
	});
});

describe("runWhen", () => {
	beforeEach(() => void vi.useFakeTimers({ now: new Date(2026, 11, 23, 12, 0) }));
	afterEach(() => void vi.useRealTimers());

	it("dates a one-time routine that is more than a week away", () => {
		const once = {
			...routine({ hour: 0, minute: 0, timezone }),
			schedule: undefined,
			nextRunAt: new Date(2027, 0, 5, 15, 0).toISOString(),
		};
		expect(scheduleText(once, false)).toMatch(/^Once, .*5.* at /);
	});

	it("says today, tomorrow, the weekday, then the date", () => {
		const at = timeText(15, 0);
		expect(runWhen(new Date(2026, 11, 23, 15, 0))).toBe(`today at ${at}`);
		expect(runWhen(new Date(2026, 11, 24, 15, 0))).toBe(`tomorrow at ${at}`);
		expect(runWhen(new Date(2026, 11, 26, 15, 0))).toMatch(/^Saturday at /);
		expect(runWhen(new Date(2027, 0, 5, 15, 0))).toMatch(/5.* at /);
	});
});
