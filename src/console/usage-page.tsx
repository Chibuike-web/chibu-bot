"use client";

import { useCallback, useEffect, useState } from "react";

import { tokens, usd, type UsageLike } from "../../agent/lib/usage-format";
import { api, isRecord, SignedOutError } from "./api";
import { Avatar } from "./avatar";
import type { Member } from "./types";
import {
	ArrowLeftIcon,
	ChartColumnIcon,
	ChevronLeftIcon,
	ChevronRightIcon,
	XIcon,
} from "lucide-react";
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from "react";
import {
	Bar,
	BarChart,
	CartesianGrid,
	Rectangle,
	XAxis,
	YAxis,
	type BarShapeProps,
	type MouseHandlerDataParam,
} from "recharts";

import { AnimatedCollapse } from "@/components/ui/animated-collapse";
import { Button } from "@/components/ui/button";
import { ChartContainer, type ChartConfig } from "@/components/ui/chart";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsIndicator, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";

interface Line {
	readonly usage: UsageLike;
}

interface Day extends Line {
	readonly day: string;
}

interface Report {
	readonly worker?: { readonly at: string } | null;
	readonly total: UsageLike;
	readonly hq: UsageLike;
	readonly jev: UsageLike;
	readonly memory: UsageLike;
	readonly account: {
		readonly balanceUsd: number;
		readonly totalUsedUsd: number;
		readonly at: string;
	} | null;
	readonly bots: readonly (Line & {
		readonly botId: string;
		readonly name: string;
		readonly retired: boolean;
	})[];
	readonly models: readonly (Line & { readonly model: string })[];
	readonly days: readonly Day[];
	readonly jobs: readonly (Line & {
		readonly id: string;
		readonly title: string;
		readonly botId: string;
		readonly botName: string;
		readonly status: string;
		readonly at: string;
	})[];
	/** This month's workspace budget; absent from servers older than it. */
	readonly budget?: {
		readonly period: string;
		readonly limitUsd: number | null;
		readonly spentUsd: number;
		readonly reservedUsd: number;
		readonly remainingUsd: number | null;
		readonly unknownCostCount: number;
		readonly heldRuns: number;
	};
	readonly updatedAt: string;
}

const shortDay = (day: string) =>
	new Date(`${day}T12:00:00Z`).toLocaleDateString(undefined, {
		month: "short",
		day: "numeric",
	});
const weekday = (day: string) =>
	new Date(`${day}T12:00:00Z`).toLocaleDateString(undefined, {
		weekday: "short",
		month: "short",
		day: "numeric",
	});
const when = (at: string) =>
	new Date(at).toLocaleString(undefined, {
		month: "short",
		day: "numeric",
		hour: "numeric",
		minute: "2-digit",
	});
const monthName = (period: string) =>
	new Date(`${period}-15T12:00:00Z`).toLocaleDateString(undefined, { month: "long" });
const share = (part: number, whole: number) =>
	whole <= 0
		? "—"
		: part > 0 && part / whole < 0.005
			? "<1%"
			: `${Math.round((part / whole) * 100)}%`;

/** A page in the console's dialog: header, then a scrolling body. */
export function PageFrame({
	title,
	label,
	onClose,
	onBack,
	backLabel,
	actions,
	children,
}: {
	title: ReactNode;
	label: string;
	onClose: () => void;
	onBack?: () => void;
	backLabel?: string;
	/** Whatever sits between the title and the close button. */
	actions?: ReactNode;
	children: ReactNode;
}) {
	return (
		<div
			className="flex min-h-0 flex-1 flex-col bg-background text-foreground"
			role="region"
			aria-label={label}
		>
			<header
				className={cn(
					"flex h-12 flex-none items-center gap-1 border-b pr-2",
					onBack === undefined ? "pl-4" : "pl-2",
				)}
			>
				{onBack ? (
					<Button
						variant="ghost"
						size="icon"
						className="text-muted-foreground"
						aria-label={backLabel}
						title="Back"
						onClick={onBack}
					>
						<ArrowLeftIcon />
					</Button>
				) : null}
				<h1 className="m-0 truncate text-sm leading-6 font-medium">{title}</h1>
				<div className="flex min-w-0 flex-1 items-center gap-2">{actions}</div>
				<Button
					variant="ghost"
					size="icon"
					className="text-muted-foreground"
					aria-label={`Close ${label}`}
					title="Close"
					onClick={onClose}
				>
					<XIcon />
				</Button>
			</header>
			<div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
		</div>
	);
}

export function PageBody({ className, children }: { className?: string; children: ReactNode }) {
	return (
		<div
			className={cn(
				"mx-auto flex w-full max-w-[1040px] flex-col gap-6 px-4 pt-6 pb-10 sm:px-5",
				className,
			)}
		>
			{children}
		</div>
	);
}

/** A titled part of a page. */
export function PageSection({
	title,
	className,
	children,
}: {
	title: ReactNode;
	className?: string;
	children: ReactNode;
}) {
	return (
		<section className={cn("flex min-w-0 flex-col gap-2", className)}>
			<h2 className="m-0 px-1.5 text-xs font-medium text-faint">{title}</h2>
			{children}
		</section>
	);
}

export function PageHeading({ title, children }: { title: string; children?: ReactNode }) {
	return (
		<header className="flex flex-col gap-1 px-1.5">
			<h2 className="m-0 text-base font-medium">{title}</h2>
			{children ? (
				<p className="m-0 text-sm text-muted-foreground [&_code]:font-mono [&_code]:text-sm">
					{children}
				</p>
			) : null}
		</header>
	);
}

/** A boxed notice on a page. */
export function PageNote({ className, children }: { className?: string; children: ReactNode }) {
	return (
		<p
			className={cn(
				"m-0 rounded-lg border border-input bg-card px-3 py-2.5 text-sm text-muted-foreground [&_code]:font-mono [&_code]:text-sm",
				className,
			)}
		>
			{children}
		</p>
	);
}

/** Small, quiet text: hints, counts, empty states. */
export function Faint({ className, children }: { className?: string; children: ReactNode }) {
	return <p className={cn("m-0 text-sm text-faint", className)}>{children}</p>;
}

export function PageError({ children }: { children: ReactNode }) {
	return (
		<AnimatedCollapse>
			{children ? (
				<p role="alert" className="m-0 px-4 py-6 text-sm text-destructive">
					{children}
				</p>
			) : null}
		</AnimatedCollapse>
	);
}

type Measure = "cost" | "tokens" | "steps";

const MEASURES: readonly { readonly value: Measure; readonly label: string }[] = [
	{ value: "cost", label: "Cost" },
	{ value: "tokens", label: "Tokens" },
	{ value: "steps", label: "Steps" },
];

const measured = (usage: UsageLike, measure: Measure) => {
	switch (measure) {
		case "cost":
			return usage.costUsd;
		case "tokens":
			return usage.inputTokens + usage.outputTokens;
		case "steps":
			return usage.steps;
	}
};

const amount = (value: number, measure: Measure) => {
	switch (measure) {
		case "cost":
			return usd(value);
		case "tokens":
			return `${tokens(value)} tokens`;
		case "steps":
			return `${value.toLocaleString()} ${value === 1 ? "step" : "steps"}`;
	}
};

const axisLabel = (value: number, measure: Measure) => {
	switch (measure) {
		case "cost":
			return value >= 0.01 ? usd(value) : `$${Number(value.toPrecision(2))}`;
		case "tokens":
			return tokens(value);
		case "steps":
			return value.toLocaleString();
	}
};

function Total({ label, value, detail }: { label: string; value: string; detail?: string }) {
	return (
		<li className="flex min-w-0 flex-col gap-0.5 border-border p-3 last:odd:col-span-2 even:border-l nth-[n+3]:border-t sm:px-4 sm:py-3.5 sm:not-first:border-l sm:last:odd:col-span-1 sm:nth-[n+3]:border-t-0">
			<span className="text-muted-foreground">{label}</span>
			<span className="text-xl font-medium tabular-nums">{value}</span>
			{detail ? <span className="text-muted-foreground tabular-nums">{detail}</span> : null}
		</li>
	);
}

/** One figure in Details. */
function Stat({ label, value, detail }: { label: ReactNode; value: ReactNode; detail?: string }) {
	return (
		<li className="flex min-w-0 flex-col gap-0.5 rounded-xl border border-border bg-card px-4 py-3 text-sm">
			<span className="text-muted-foreground">{label}</span>
			<span className="text-xl font-medium tabular-nums">{value}</span>
			{detail ? <span className="text-muted-foreground">{detail}</span> : null}
		</li>
	);
}

/** One tile of a breakdown: what it is, what it cost, and its share as a bar. */
function ShareTile({
	title,
	note,
	detail,
	amount,
	part,
	whole,
}: {
	title: ReactNode;
	note?: ReactNode;
	detail?: ReactNode;
	amount: string;
	part: number;
	whole: number;
}) {
	return (
		<li className="flex min-w-0 flex-col gap-0.5 rounded-xl border border-border bg-card px-4 py-3 text-sm">
			<span className="flex items-baseline gap-3 text-muted-foreground">
				<span className="min-w-0 flex-1 truncate">
					{title}
					{note ? <span className="text-faint"> {note}</span> : null}
				</span>
				{whole > 0 ? <span className="tabular-nums">{share(part, whole)}</span> : null}
			</span>
			<span className="text-xl font-medium tabular-nums">{amount}</span>
			{detail ? <span className="truncate text-muted-foreground">{detail}</span> : null}
			{whole > 0 ? (
				<span className="mt-2.5 h-1 overflow-hidden rounded-full bg-secondary">
					<span
						className="block h-full rounded-full bg-brand"
						style={{ width: `${Math.min(100, (part / whole) * 100)}%` }}
					/>
				</span>
			) : null}
		</li>
	);
}

/** The periods the headline can cover; `days` is null for all time. */
interface Range {
	readonly value: string;
	readonly label: string;
	readonly days: number | null;
}
const LAST_30_DAYS: Range = { value: "30", label: "Last 30 days", days: 30 };
const RANGES: readonly Range[] = [
	{ value: "today", label: "Today", days: 1 },
	{ value: "7", label: "Last 7 days", days: 7 },
	LAST_30_DAYS,
	{ value: "90", label: "Last 90 days", days: 90 },
	{ value: "all", label: "All time", days: null },
];

const quiet = "text-sm text-faint";
const TABS = "relative gap-0.5 rounded-xl bg-secondary p-1 group-data-horizontal/tabs:h-9";
const TRIGGER =
	"relative z-1 h-7 rounded-lg px-3 text-sm text-muted-foreground data-active:bg-transparent data-active:text-foreground group-data-[variant=default]/tabs-list:data-active:shadow-none dark:data-active:border-transparent dark:data-active:bg-transparent";
const INDICATOR = "rounded-lg bg-card shadow-raised dark:bg-selected dark:shadow-none";

const chartConfig = {
	value: { color: "var(--brand)" },
} satisfies ChartConfig;

function DailyChart({ days, measure }: { days: readonly Day[]; measure: Measure }) {
	const [picked, setPicked] = useState<string | null>(null);
	const [hovered, setHovered] = useState<string | null>(null);

	const shown =
		days.find((day) => day.day === hovered) ??
		days.find((day) => day.day === picked) ??
		days.findLast((day) => day.usage.steps > 0);
	if (shown === undefined) return null;

	const index = days.indexOf(shown);
	const goTo = (next: number) => {
		const day = days[next];
		if (day === undefined) return;
		setPicked(day.day);
		setHovered(null);
	};
	const onArrowKey = (event: ReactKeyboardEvent) => {
		if (event.key === "ArrowLeft") goTo(index - 1);
		if (event.key === "ArrowRight") goTo(index + 1);
	};
	const onHover = (state: MouseHandlerDataParam) =>
		setHovered(state.activeLabel === undefined ? null : String(state.activeLabel));
	const onPick = (state: MouseHandlerDataParam) => {
		if (state.activeLabel !== undefined) setPicked(String(state.activeLabel));
	};

	const [topModel] = Object.entries(shown.usage.models).sort((a, b) => b[1] - a[1]);
	const modelCount = Object.keys(shown.usage.models).length;
	const lastDay = days[days.length - 1]?.day;

	return (
		<section className="flex flex-col gap-3" aria-label="Day by day">
			<ChartContainer
				config={chartConfig}
				className="aspect-auto h-[172px] w-full sm:h-[212px] [&_.recharts-cartesian-axis-tick_text]:fill-faint"
			>
				<BarChart
					accessibilityLayer={false}
					data={days}
					margin={{ top: 8, right: 0, bottom: 0, left: 0 }}
					barCategoryGap="15%"
					onMouseMove={onHover}
					onMouseLeave={() => setHovered(null)}
					onClick={onPick}
				>
					<CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 4" />
					<YAxis
						width="auto"
						tickCount={3}
						allowDecimals={measure === "cost"}
						tickLine={false}
						axisLine={false}
						tickFormatter={(value: number) => axisLabel(value, measure)}
					/>
					<XAxis
						dataKey="day"
						interval="preserveStartEnd"
						minTickGap={48}
						tickLine={false}
						axisLine={false}
						tickFormatter={(day: string) => (day === lastDay ? "Today" : shortDay(day))}
					/>
					<Bar
						dataKey={(day: Day) => measured(day.usage, measure)}
						fill="var(--color-value)"
						radius={[4, 4, 0, 0]}
						maxBarSize={48}
						isAnimationActive={false}
						shape={(bar: BarShapeProps) => (
							<Rectangle {...bar} fillOpacity={bar.index === index ? 1 : 0.5} />
						)}
					/>
				</BarChart>
			</ChartContainer>

			<div className="flex flex-col gap-1 text-sm sm:flex-row sm:items-center sm:gap-4">
				<div
					role="group"
					aria-label="Day"
					className="flex items-center justify-between sm:justify-start sm:gap-1"
					onKeyDown={onArrowKey}
				>
					<Button
						variant="ghost"
						size="icon-sm"
						className="size-9 text-muted-foreground data-disabled:opacity-50 sm:size-7"
						aria-label="Previous day"
						focusableWhenDisabled
						disabled={index === 0}
						onClick={() => goTo(index - 1)}
					>
						<ChevronLeftIcon />
					</Button>
					<b className="text-center font-medium tabular-nums sm:min-w-24">{weekday(shown.day)}</b>
					<Button
						variant="ghost"
						size="icon-sm"
						className="size-9 text-muted-foreground data-disabled:opacity-50 sm:size-7"
						aria-label="Next day"
						focusableWhenDisabled
						disabled={index === days.length - 1}
						onClick={() => goTo(index + 1)}
					>
						<ChevronRightIcon />
					</Button>
				</div>
				<p
					className="m-0 flex min-w-0 flex-wrap justify-center gap-x-4 text-muted-foreground tabular-nums"
					aria-live="polite"
				>
					{shown.usage.steps === 0 ? (
						"Nothing ran"
					) : (
						<>
							{shown.usage.costUsd > 0 ? (
								<span className="text-foreground">{usd(shown.usage.costUsd)}</span>
							) : null}
							<span>{amount(measured(shown.usage, "tokens"), "tokens")}</span>
							<span>{amount(shown.usage.steps, "steps")}</span>
							{topModel === undefined ? null : (
								<span className="hidden truncate sm:inline">
									{modelCount === 1 ? topModel[0] : `Mostly ${topModel[0]}`}
								</span>
							)}
						</>
					)}
				</p>
			</div>
		</section>
	);
}

/**
 * The whole workspace's usage on one page: the chosen period's totals with the
 * month's budget under them, then day by day, and all time by who, by model and
 * by job. Figures are the provider's own, so when a provider reports no price
 * the page says so instead of showing $0 as a fact.
 */
export function UsagePage({
	onClose,
	members,
}: {
	onClose: () => void;
	members: readonly Member[];
}) {
	const [report, setReport] = useState<Report | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [range, setRange] = useState<Range>(LAST_30_DAYS);
	const [pickedMeasure, setPickedMeasure] = useState<Measure>("cost");
	const [breakdown, setBreakdown] = useState<"who" | "models" | "jobs">("who");

	const load = useCallback(async () => {
		try {
			const response = await api("/bot/v1/usage");
			const body: unknown = await response.json().catch(() => null);
			if (response.ok && isRecord(body) && isRecord(body.total)) {
				setReport(body as unknown as Report);
				setError(null);
			} else setError("Could not load usage.");
		} catch (caught) {
			if (!(caught instanceof SignedOutError)) setError("Could not load usage.");
		}
	}, []);

	useEffect(() => {
		void load();
		const timer = window.setInterval(() => void load(), 15_000);
		return () => window.clearInterval(timer);
	}, [load]);

	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (event.key === "Escape") onClose();
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [onClose]);

	const total = report?.total;
	const unpriced = total !== undefined && total.steps > 0 && total.costUsd === 0;
	const measure = unpriced && pickedMeasure === "cost" ? "tokens" : pickedMeasure;
	const measures = unpriced ? MEASURES.filter((option) => option.value !== "cost") : MEASURES;

	const all = report?.days ?? [];
	const inRange = range.days === null ? all : all.slice(-range.days);
	const sum = (days: readonly Day[], read: (usage: UsageLike) => number) =>
		days.reduce((added, day) => added + read(day.usage), 0);
	const period = (read: (usage: UsageLike) => number) =>
		range.days === null && total !== undefined ? read(total) : sum(inRange, read);
	const spent = period((usage) => usage.costUsd);
	const tokensIn = period((usage) => usage.inputTokens);
	const tokensOut = period((usage) => usage.outputTokens);
	const steps = period((usage) => usage.steps);

	// The same length of time just before, when the ledger still has all of it.
	const before =
		range.days === null || all.length < range.days * 2
			? 0
			: sum(all.slice(-range.days * 2, -range.days), (usage) => usage.costUsd);
	const change = before > 0 ? Math.round(((spent - before) / before) * 100) : null;
	const today = all[all.length - 1];
	const spentDetail = () => {
		if (unpriced) return "No prices reported";
		if (change === 0) return `Same as before, ${usd(before)}`;
		if (change !== null)
			return `${change < 0 ? "Down" : "Up"} ${Math.abs(change)}% from ${usd(before)}`;
		if (range.days !== 1 && today !== undefined && today.usage.costUsd > 0)
			return `${usd(today.usage.costUsd)} today`;
		return undefined;
	};

	const activeDays = inRange.filter((day) => day.usage.steps > 0);
	const [busiest] = activeDays.toSorted(
		(a, b) => measured(b.usage, measure) - measured(a.usage, measure),
	);
	const activeDetail = () => {
		if (range.days === null) return `In the last ${inRange.length} days`;
		if (busiest !== undefined) return `Busiest was ${shortDay(busiest.day)}`;
		return undefined;
	};
	const daily = range.days === 1 ? all.slice(-7) : inRange;

	const who = (
		report === null
			? []
			: [
					{ key: "hq", name: "HQ", note: "", usage: report.hq },
					{ key: "jev", name: "Jev", note: "", usage: report.jev },
					{ key: "memory", name: "Memory", note: "", usage: report.memory },
					...report.bots.map((bot) => ({
						key: bot.botId,
						name: bot.name,
						note: bot.retired ? "retired" : "",
						usage: bot.usage,
					})),
				]
	).filter((row) => row.key === "hq" || row.usage.steps > 0);

	const budget = report?.budget;
	const budgetShare =
		budget === undefined || budget.limitUsd === null || budget.limitUsd <= 0
			? null
			: Math.min(1, budget.spentUsd / budget.limitUsd);

	return (
		<PageFrame
			title="Usage"
			label="Usage"
			onClose={onClose}
			actions={
				<span className={cn(quiet, "ml-auto")}>
					{report === null || report.updatedAt === "" ? "" : `Updated ${when(report.updatedAt)}`}
				</span>
			}
		>
			<PageError>{error}</PageError>

			{report ? (
				<PageBody>
					<div className="flex flex-wrap items-center justify-between gap-3">
						<div className="flex items-center gap-3">
							<Select
								items={RANGES}
								value={range.value}
								onValueChange={(next) =>
									setRange(RANGES.find((option) => option.value === next) ?? range)
								}
							>
								<SelectTrigger aria-label="Period" className="h-9 w-36 sm:w-fit">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									{RANGES.map((option) => (
										<SelectItem key={option.value} value={option.value}>
											{option.label}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
							{range.days !== null && range.days > 1 && inRange[0] && today ? (
								<span className={cn(quiet, "hidden sm:inline")}>
									{shortDay(inRange[0].day)} to {shortDay(today.day)}
								</span>
							) : null}
						</div>
						<Tabs value={measure} onValueChange={(value) => setPickedMeasure(value as Measure)}>
							<TabsList aria-label="Show" className={TABS}>
								{measures.map((option) => (
									<TabsTrigger key={option.value} value={option.value} className={TRIGGER}>
										{option.label}
									</TabsTrigger>
								))}
								<TabsIndicator className={INDICATOR} />
							</TabsList>
						</Tabs>
					</div>

					<section
						aria-label={`Totals, ${range.label.toLowerCase()}`}
						className="flex flex-col gap-4 text-sm"
					>
						<ul className="m-0 grid list-none grid-cols-2 rounded-xl border border-border bg-card p-0 sm:auto-cols-fr sm:grid-flow-col sm:grid-cols-none">
							<Total label="Spent" value={unpriced ? "—" : usd(spent)} detail={spentDetail()} />
							<Total
								label="Tokens"
								value={tokens(tokensIn + tokensOut)}
								detail={
									steps === 0 ? undefined : `${tokens(tokensIn)} in, ${tokens(tokensOut)} out`
								}
							/>
							<Total
								label="Steps"
								value={steps.toLocaleString()}
								detail={
									range.days === null || range.days === 1 || activeDays.length === 0
										? undefined
										: `${Math.round(steps / activeDays.length).toLocaleString()} on an active day`
								}
							/>
							{range.days === 1 ? null : (
								<Total
									label="Active days"
									value={`${activeDays.length} of ${inRange.length}`}
									detail={activeDetail()}
								/>
							)}
						</ul>
						{budget !== undefined && budget.limitUsd !== null ? (
							<div className="flex flex-col gap-2">
								<div className="flex flex-wrap items-baseline justify-between gap-x-4 tabular-nums">
									<span className="text-muted-foreground">
										{monthName(budget.period)} budget{" "}
										<b className="font-medium text-foreground">
											{usd(budget.spentUsd)} of {usd(budget.limitUsd)}
										</b>
									</span>
									<span className="text-muted-foreground">
										{usd(budget.remainingUsd ?? 0)} left
										{budget.reservedUsd > 0
											? `, ${usd(budget.reservedUsd)} held by ${budget.heldRuns} running ${budget.heldRuns === 1 ? "job" : "jobs"}`
											: null}
									</span>
								</div>
								<span className="h-1 overflow-hidden rounded-full bg-secondary">
									<span
										className={cn(
											"block h-full rounded-full",
											(budgetShare ?? 0) >= 0.9 ? "bg-destructive" : "bg-brand",
										)}
										style={{ width: `${(budgetShare ?? 0) * 100}%` }}
									/>
								</span>
							</div>
						) : null}
					</section>

					{unpriced ? (
						<PageNote>AI Gateway did not report prices, so usage is shown in tokens.</PageNote>
					) : null}

					{daily.some((day) => measured(day.usage, measure) > 0) ? (
						<DailyChart days={daily} measure={measure} />
					) : (
						<p className="m-0 flex h-[172px] flex-col items-center justify-center gap-2 text-sm text-muted-foreground sm:h-[212px]">
							<ChartColumnIcon className="size-4" />
							{measure === "cost" ? "No spend" : "Nothing ran"} in the last {daily.length} days
						</p>
					)}

					<PageSection title="All time">
						<Tabs
							value={breakdown}
							onValueChange={(value) => setBreakdown(value as "who" | "models" | "jobs")}
							className="gap-3"
						>
							<TabsList aria-label="Breakdown" className={TABS}>
								<TabsTrigger value="who" className={TRIGGER}>
									By Bot
								</TabsTrigger>
								<TabsTrigger value="models" className={TRIGGER}>
									By model
								</TabsTrigger>
								<TabsTrigger value="jobs" className={TRIGGER}>
									By job
								</TabsTrigger>
								<TabsIndicator className={INDICATOR} />
							</TabsList>

							<ul className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-3 p-0">
								{breakdown === "who" && report.total.steps === 0 ? (
									<li className="px-1.5 text-sm text-muted-foreground">No spend yet.</li>
								) : null}
								{breakdown === "models" && report.models.length === 0 ? (
									<li className="px-1.5 text-sm text-muted-foreground">No models yet.</li>
								) : null}
								{breakdown === "jobs" && report.jobs.length === 0 ? (
									<li className="px-1.5 text-sm text-muted-foreground">No jobs yet.</li>
								) : null}
								{breakdown === "who" && report.total.steps > 0
									? who.map((row) => {
											const member = members.find((entry) => entry.id === row.key);
											return (
												<ShareTile
													key={row.key}
													title={
														<>
															{member ? (
																<Avatar member={member} size={16} className="mr-2 align-middle" />
															) : null}
															{row.name}
														</>
													}
													note={row.note}
													amount={amount(measured(row.usage, measure), measure)}
													part={measured(row.usage, measure)}
													whole={measured(report.total, measure)}
												/>
											);
										})
									: null}
								{breakdown === "models"
									? report.models.map((row) => (
											<ShareTile
												key={row.model}
												title={row.model}
												amount={amount(measured(row.usage, measure), measure)}
												part={measured(row.usage, measure)}
												whole={measured(report.total, measure)}
											/>
										))
									: null}
								{breakdown === "jobs"
									? report.jobs.map((job) => (
											<ShareTile
												key={job.id}
												title={job.title}
												detail={`${job.botName} · ${new Date(job.at).toLocaleDateString(undefined, { month: "short", day: "numeric" })}`}
												amount={amount(measured(job.usage, measure), measure)}
												part={measured(job.usage, measure)}
												whole={measured(report.total, measure)}
											/>
										))
									: null}
							</ul>
						</Tabs>
					</PageSection>

					<PageSection title="Details">
						<ul className="m-0 grid list-none grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-3 p-0">
							<Stat
								label="All time"
								value={usd(report.total.costUsd)}
								detail={
									report.total.steps === 0
										? undefined
										: `${report.total.steps} model ${report.total.steps === 1 ? "step" : "steps"}`
								}
							/>
							<Stat
								label="Prompt cache"
								value={tokens(report.total.cacheReadTokens)}
								detail={
									report.total.cacheReadTokens + (report.total.cacheWriteTokens ?? 0) === 0
										? undefined
										: `${tokens(report.total.cacheReadTokens)} read · ${tokens(report.total.cacheWriteTokens ?? 0)} written`
								}
							/>
							{report.account ? (
								<Stat
									label="Gateway account"
									value={usd(report.account.totalUsedUsd)}
									detail={`${usd(report.account.balanceUsd)} credit left`}
								/>
							) : null}
						</ul>
						{budget !== undefined && budget.limitUsd === null ? (
							<Faint className="px-1.5">
								No monthly budget is set. Set one in Settings, Spend.
							</Faint>
						) : null}
					</PageSection>

					<details className="group text-sm text-muted-foreground">
						<summary className="flex w-fit cursor-pointer list-none items-center gap-1 px-1.5 group-open:text-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">
							How this is counted
							<ChevronRightIcon className="size-4 transition-transform group-open:rotate-90" />
						</summary>
						<dl className="m-0 mt-3">
							<CountedRow label="Counted">
								Every AI step HQ and your Bots take, at the price the provider reports, plus
								Jev&apos;s judgements. A Bot&apos;s steps count toward that Bot and toward its job.
							</CountedRow>
							<CountedRow label="Not counted">
								Anything from before tracking began, eve&apos;s own background calls, and other
								projects using the same AI Gateway key. Those projects make the Gateway account
								total higher.
							</CountedRow>
							<CountedRow label="Kept for">Daily figures for 90 days, totals forever.</CountedRow>
							{report.worker ? <WorkerRow at={report.worker.at} /> : null}
						</dl>
					</details>
				</PageBody>
			) : null}
		</PageFrame>
	);
}

function CountedRow({ label, children }: { label: string; children: ReactNode }) {
	return (
		<div className="flex flex-col gap-1 border-t border-border px-1.5 py-3 sm:flex-row sm:gap-0">
			<dt className="shrink-0 font-medium text-foreground sm:w-66">{label}</dt>
			<dd className="m-0 max-w-[640px]">{children}</dd>
		</div>
	);
}

/**
 * The background worker (a Vercel Daemon, see agent/lib/worker.ts) passes every
 * 30 seconds; two minutes without one means it stopped, and the watchdog falls
 * back to the console and the daily cron.
 */
function WorkerRow({ at }: { at: string }) {
	const seconds = Math.max(0, Math.round((Date.now() - Date.parse(at)) / 1000));
	const ago =
		seconds < 90
			? `${seconds} seconds ago`
			: seconds < 5_400
				? `${Math.round(seconds / 60)} minutes ago`
				: seconds < 129_600
					? `${Math.round(seconds / 3_600)} hours ago`
					: `${Math.round(seconds / 86_400)} days ago`;
	return (
		<CountedRow label="Background worker">
			{seconds <= 120
				? `Running, last checked ${ago}. It keeps scheduled work, teammates' notes and idle browsers moving while the console is closed.`
				: `Last seen ${ago}. Until it runs again, scheduled work only moves while the console is open, or once a day.`}
		</CountedRow>
	);
}
