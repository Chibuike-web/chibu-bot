"use client";

import { useCallback, useEffect, useState } from "react";

import { tokens, usd, type UsageLike } from "../../agent/lib/usage-format";
import { api, isRecord, SignedOutError } from "./api";
import { Avatar } from "./avatar";
import type { Member } from "./types";
import { ArrowLeftIcon, ChartColumnIcon, XIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Bar, BarChart, XAxis } from "recharts";

import { Button } from "@/components/ui/button";
import {
	ChartContainer,
	ChartTooltip,
	ChartTooltipContent,
	type ChartConfig,
} from "@/components/ui/chart";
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
	readonly days: readonly (Line & { readonly day: string })[];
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
const when = (at: string) =>
	new Date(at).toLocaleString(undefined, {
		month: "short",
		day: "numeric",
		hour: "numeric",
		minute: "2-digit",
	});
const modelName = (usage: UsageLike) => {
	const names = Object.keys(usage.models);
	return names.length === 0 ? "—" : names.length === 1 ? names[0] : `${names.length} models`;
};
const share = (part: number, whole: number) =>
	whole <= 0
		? "—"
		: part > 0 && part / whole < 0.005
			? "<1%"
			: `${Math.round((part / whole) * 100)}%`;

/*
 * The console's dialog screens (Usage, Memory, Connectors, Settings) share one
 * frame: a header with a close button, a centred column, titled sections, and
 * a note box. Exported for the other pages.
 */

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
	return <p className="m-0 px-4 py-6 text-sm text-destructive">{children}</p>;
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
			<span className="text-muted-foreground [overflow-wrap:anywhere]">
				{title}
				{note ? <span className="text-faint"> {note}</span> : null}
			</span>
			<span className="text-xl font-medium tabular-nums">{amount}</span>
			{whole > 0 ? (
				<span className="text-muted-foreground tabular-nums">
					{share(part, whole)} of the total
				</span>
			) : null}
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
const TRIGGER =
	"relative z-1 h-7 rounded-lg px-3 text-sm text-muted-foreground data-active:bg-transparent data-active:text-foreground group-data-[variant=default]/tabs-list:data-active:shadow-none dark:data-active:border-transparent dark:data-active:bg-transparent";
const INDICATOR = "rounded-lg bg-card shadow-raised dark:bg-selected dark:shadow-none";

const chartConfig = {
	value: { label: "Spend", color: "var(--brand)" },
} satisfies ChartConfig;

/**
 * The whole workspace's spend on one page: the spend over the chosen range,
 * against the one before it, with the budget under it, then by day, and all time by who, by model and by
 * job. Figures are the provider's own, so when a provider reports no price the
 * page says so instead of showing $0 as a fact.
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
	// Everything shows dollars, or tokens where no provider priced anything.
	const measure = (usage: UsageLike) =>
		unpriced ? usage.inputTokens + usage.outputTokens : usage.costUsd;
	const amount = (value: number) => (unpriced ? `${tokens(value)} tokens` : usd(value));

	const all = (report?.days ?? []).map((day) => ({
		day: day.day,
		value: measure(day.usage),
		steps: day.usage.steps,
	}));
	const inRange = range.days === null ? all : all.slice(-range.days);
	const spent =
		range.days !== null
			? inRange.reduce((sum, day) => sum + day.value, 0)
			: report === null
				? 0
				: measure(report.total);
	const steps =
		range.days === null
			? (report?.total.steps ?? 0)
			: inRange.reduce((sum, day) => sum + day.steps, 0);
	// The same length of time just before, when the ledger still has all of it.
	const before =
		range.days === null || all.length < range.days * 2
			? null
			: all.slice(-range.days * 2, -range.days).reduce((sum, day) => sum + day.value, 0);
	const change =
		before === null || before <= 0 ? null : Math.round(((spent - before) / before) * 100);
	const today = all[all.length - 1];
	const detail = [
		steps === 0 ? null : `${steps} ${steps === 1 ? "step" : "steps"}`,
		range.days !== 1 && today !== undefined && today.value > 0
			? `${amount(today.value)} today`
			: null,
	]
		.filter((part) => part !== null)
		.join(" · ");
	const daily = range.days === 1 ? all.slice(-7) : inRange;
	const peak = Math.max(0, ...daily.map((day) => day.value));
	const ticks =
		daily.length === 0
			? []
			: [daily[0]!.day, daily[Math.floor(daily.length / 2)]!.day, daily[daily.length - 1]!.day];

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
			{error ? <PageError>{error}</PageError> : null}

			{report ? (
				<PageBody>
					<section className="flex flex-col gap-4 px-1.5">
						<div className="flex items-end justify-between gap-4">
							<div className="flex flex-col gap-1">
								<b className="text-3xl font-medium tracking-tight tabular-nums">{amount(spent)}</b>
								{change === null && detail === "" ? null : (
									<span className="text-sm text-muted-foreground">
										{change === null ? null : (
											<span
												className={cn(
													change < 0 && "text-success",
													change > 0 && "text-destructive",
												)}
											>
												{change === 0
													? "Same as"
													: `${change < 0 ? "↓" : "↑"} ${Math.abs(change)}% vs`}{" "}
												{range.days === 1 ? "yesterday" : `the previous ${range.days} days`}
											</span>
										)}
										{change !== null && detail !== "" ? " · " : null}
										{detail}
									</span>
								)}
							</div>
							<div className="flex flex-none items-center gap-1.5 text-sm text-muted-foreground">
								Spent in
								<Select
									items={RANGES}
									value={range.value}
									onValueChange={(next) =>
										setRange(RANGES.find((option) => option.value === next) ?? range)
									}
								>
									<SelectTrigger size="sm" aria-label="Period">
										<SelectValue />
									</SelectTrigger>
									<SelectContent align="end">
										{RANGES.map((option) => (
											<SelectItem key={option.value} value={option.value}>
												{option.label}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
							</div>
						</div>

						{budget !== undefined && budget.limitUsd !== null ? (
							<div className="flex flex-col gap-1.5">
								<div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
									<span className="text-muted-foreground">
										{`Budget · ${budget.period}: ${usd(budget.spentUsd)} of ${usd(budget.limitUsd)}`}
									</span>
									<span className="text-faint">
										{[
											`${usd(budget.remainingUsd ?? 0)} left`,
											budget.reservedUsd > 0
												? `${usd(budget.reservedUsd)} held by ${budget.heldRuns} running ${budget.heldRuns === 1 ? "job" : "jobs"}`
												: null,
										]
											.filter((part) => part !== null)
											.join(" · ")}
									</span>
								</div>
								<span className="h-1.5 overflow-hidden rounded-full bg-secondary">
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
						<PageNote>
							The provider reported no prices, so the figures are tokens. On a custom endpoint set{" "}
							<code>BOT_MODEL_PRICES</code> (model=input/output, USD per million tokens) to see
							dollars.
						</PageNote>
					) : null}

					<div
						role="img"
						aria-label={`Daily ${unpriced ? "tokens" : "spend"}, ${range.label.toLowerCase()}`}
					>
						{peak === 0 ? (
							<p className="m-0 flex h-[120px] flex-col items-center justify-center gap-2 text-sm text-muted-foreground sm:h-[160px]">
								<ChartColumnIcon className="size-4" />
								{range.days === null
									? "No spend yet"
									: range.days === 1
										? "No spend today"
										: `No spend in the ${range.label.toLowerCase()}`}
							</p>
						) : (
							<ChartContainer
								config={chartConfig}
								className="aspect-auto h-[120px] w-full sm:h-[160px]"
							>
								<BarChart
									accessibilityLayer
									data={daily}
									margin={{ top: 4, right: 14, bottom: 0, left: 14 }}
									barCategoryGap={2}
								>
									<XAxis
										dataKey="day"
										ticks={ticks}
										interval={0}
										tickLine={false}
										axisLine={false}
										tickMargin={6}
										fontSize={11}
										tickFormatter={(day: string) => (day === ticks[2] ? "today" : shortDay(day))}
									/>
									<ChartTooltip
										cursor={false}
										content={
											<ChartTooltipContent
												hideIndicator
												labelFormatter={(_, payload) => {
													const row = payload[0]?.payload as
														| { day: string; steps: number }
														| undefined;
													return row === undefined
														? ""
														: `${shortDay(row.day)} · ${row.steps} steps`;
												}}
												formatter={(value) => amount(Number(value))}
											/>
										}
									/>
									<Bar
										dataKey="value"
										fill="var(--color-value)"
										fillOpacity={0.85}
										radius={[3, 3, 0, 0]}
										minPointSize={0}
									/>
								</BarChart>
							</ChartContainer>
						)}
					</div>

					<PageSection title="All time">
						<Tabs
							value={breakdown}
							onValueChange={(value) => setBreakdown(value as "who" | "models" | "jobs")}
							className="gap-3"
						>
							<TabsList
								aria-label="Breakdown"
								className="relative gap-0.5 rounded-xl bg-secondary p-1 group-data-horizontal/tabs:h-9"
							>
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

							<ul className="m-0 grid list-none grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-3 p-0">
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
													amount={amount(measure(row.usage))}
													part={measure(row.usage)}
													whole={measure(report.total)}
												/>
											);
										})
									: null}
								{breakdown === "models"
									? report.models.map((row) => (
											<ShareTile
												key={row.model}
												title={row.model}
												note={`${row.usage.steps} steps`}
												amount={amount(measure(row.usage))}
												part={measure(row.usage)}
												whole={measure(report.total)}
											/>
										))
									: null}
								{breakdown === "jobs"
									? report.jobs.map((job) => (
											<ShareTile
												key={job.id}
												title={job.title}
												note={job.status}
												detail={`${job.botName} · ${when(job.at)} · ${modelName(job.usage)}`}
												amount={amount(measure(job.usage))}
												part={measure(job.usage)}
												whole={measure(report.total)}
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
								label="Tokens"
								value={tokens(report.total.inputTokens + report.total.outputTokens)}
								detail={
									report.total.inputTokens + report.total.outputTokens === 0
										? undefined
										: `${tokens(report.total.inputTokens)} in · ${tokens(report.total.outputTokens)} out`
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

					<details className="max-w-[640px] px-1.5 text-sm text-muted-foreground">
						<summary className="cursor-pointer hover:text-foreground">How this is counted</summary>
						<div className="mt-2 flex flex-col gap-2">
							<p className="m-0">
								<b className="font-medium text-foreground">What&apos;s counted:</b> every AI step HQ
								and your Bots take, at the price the provider reports, plus Jev&apos;s judgements. A
								Bot&apos;s steps count toward that Bot and toward its job.
							</p>
							<p className="m-0">
								<b className="font-medium text-foreground">Not counted:</b> anything from before
								this tracking began, eve&apos;s own background calls, and other projects using the
								same AI Gateway key. That last one is why the Gateway account total is higher.
							</p>
							<p className="m-0">
								<b className="font-medium text-foreground">How long:</b> daily figures are kept for
								90 days, and totals forever.
							</p>
							{report.worker ? <WorkerNote at={report.worker.at} /> : null}
						</div>
					</details>
				</PageBody>
			) : null}
		</PageFrame>
	);
}

/**
 * The background worker (a Vercel Daemon, see agent/lib/worker.ts) passes every
 * 30 seconds; two minutes without one means it stopped, and the watchdog falls
 * back to the console and the daily cron.
 */
function WorkerNote({ at }: { at: string }) {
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
		<p className="m-0">
			<b className="font-medium text-foreground">Background worker:</b>{" "}
			{seconds <= 120
				? `running, last checked ${ago}. Scheduled work, teammates' notes and idle browsers move along without the console open.`
				: `last seen ${ago}. Until it runs again, scheduled work only moves while the console is open, or once a day.`}
		</p>
	);
}
