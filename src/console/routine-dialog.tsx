"use client";

import { Drawer } from "@base-ui/react/drawer";
import { Command as CommandPrimitive } from "cmdk";
import { ChevronDownIcon, XIcon } from "lucide-react";
import { type ReactNode, useRef, useState, type SubmitEvent } from "react";

import { AnimatedCollapse } from "@/components/ui/animated-collapse";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandItem, CommandList } from "@/components/ui/command";
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogDescription,
	DialogTitle,
} from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useMediaQuery } from "@/hooks/use-media-query";
import { cn } from "@/lib/utils";

import { cityOf, type Day, nextRun } from "../../agent/lib/schedule";
import { api, SignedOutError } from "./api";
import { Avatar } from "./avatar";
import {
	isLocalTimezone,
	localTimezone,
	runWhen,
	timeText,
	timesFor,
	WEEK,
	WEEKDAYS,
} from "./format";
import type { Member, Routine } from "./types";

type Repeats = "once" | "daily" | "weekdays" | "days" | "interval";

const REPEATS: readonly { value: Repeats; label: string }[] = [
	{ value: "daily", label: "Every day" },
	{ value: "weekdays", label: "Weekdays" },
	{ value: "days", label: "On chosen days" },
	{ value: "interval", label: "At an interval" },
];

const PICKER =
	"flex h-8 items-center gap-2 rounded-lg border-transparent bg-transparent px-2 text-sm text-foreground outline-none hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring data-popup-open:border-transparent data-popup-open:bg-selected data-popup-open:ring-0 dark:bg-transparent dark:hover:bg-secondary dark:data-popup-open:bg-selected";

function repeatsOf(routine: Routine): Repeats {
	if (routine.schedule === undefined) return routine.everyMinutes === null ? "once" : "interval";
	const days = routine.schedule.days ?? [];
	if (days.length === 0 || days.length === 7) return "daily";
	if (days.length === 5 && WEEKDAYS.every((day) => days.includes(day))) return "weekdays";
	return "days";
}

function Row({ label, children }: { label: string; children: ReactNode }) {
	return (
		<div className="flex h-12 items-center justify-between gap-3 px-3.5 text-muted-foreground">
			{label}
			{children}
		</div>
	);
}

function BusyLabel({ busy, children }: { busy: boolean; children: ReactNode }) {
	return (
		<span className="relative">
			<span className={cn(busy && "opacity-0")}>{children}</span>
			{busy ? <Spinner className="absolute inset-0 m-auto" /> : null}
		</span>
	);
}

function SearchPicker({
	label,
	value,
	text,
	placeholder,
	empty,
	search,
	onPick,
}: {
	label: string;
	value: string;
	text: string;
	placeholder: string;
	empty: string;
	search: (query: string) => readonly { value: string; label: string }[];
	onPick: (value: string) => void;
}) {
	const [open, setOpen] = useState(false);
	const [query, setQuery] = useState("");
	const changeOpen = (next: boolean) => {
		setOpen(next);
		if (next) setQuery("");
	};
	const pick = (picked: string) => {
		onPick(picked);
		setOpen(false);
	};
	return (
		<Popover open={open} onOpenChange={changeOpen}>
			<PopoverTrigger type="button" className={PICKER} aria-label={`${label}: ${text}`}>
				{text}
				<ChevronDownIcon className="size-4 text-faint" />
			</PopoverTrigger>
			<PopoverContent align="end" className="w-60 rounded-xl p-1">
				<Command shouldFilter={false} defaultValue={value} className="bg-transparent p-0">
					<CommandPrimitive.Input
						value={query}
						onValueChange={setQuery}
						placeholder={placeholder}
						aria-label={placeholder}
						className="mb-1 h-8 w-full flex-none rounded-lg bg-secondary px-2 text-sm outline-none placeholder:text-faint"
					/>
					<CommandList className="max-h-40 scroll-py-0">
						<CommandEmpty className="px-2 py-1.5 text-left text-muted-foreground">
							{empty}
						</CommandEmpty>
						{search(query).map((option) => (
							<CommandItem
								key={option.value}
								value={option.value}
								data-checked={option.value === value}
								onSelect={pick}
								className="justify-between"
							>
								{option.label}
							</CommandItem>
						))}
					</CommandList>
				</Command>
			</PopoverContent>
		</Popover>
	);
}

const RENAMED_CITIES = [
	"America/Nuuk",
	"Asia/Ho_Chi_Minh",
	"Asia/Kathmandu",
	"Asia/Kolkata",
	"Asia/Yangon",
	"Europe/Kyiv",
];

function searchCities(current: string, query: string) {
	const wanted = ` ${query.trim().toLowerCase()}`;
	const timezones = new Set([
		...Intl.supportedValuesOf("timeZone"),
		...RENAMED_CITIES,
		"UTC",
		localTimezone(),
		current,
	]);
	return [...timezones]
		.map((timezone) => ({ value: timezone, label: cityOf(timezone) }))
		.filter((city) => ` ${city.label.toLowerCase()}`.includes(wanted))
		.sort((left, right) => left.label.localeCompare(right.label));
}

function RoutineForm({
	routine,
	member,
	onClose,
	onChanged,
}: {
	routine: Routine;
	member: Member;
	onClose: () => void;
	onChanged: () => Promise<void>;
}) {
	const initial = repeatsOf(routine);
	const every = routine.everyMinutes ?? 60;
	let initialUnit = 1;
	if (every % 60 === 0) initialUnit = 60;
	if (every % 1440 === 0) initialUnit = 1440;
	const [title, setTitle] = useState(routine.title);
	const [repeats, setRepeats] = useState(initial);
	const [days, setDays] = useState<readonly string[]>(
		initial === "days" ? (routine.schedule?.days ?? []) : WEEKDAYS,
	);
	const [time, setTime] = useState(
		routine.schedule === undefined
			? "09:00"
			: `${String(routine.schedule.hour).padStart(2, "0")}:${String(routine.schedule.minute).padStart(2, "0")}`,
	);
	const [timezone, setTimezone] = useState(routine.schedule?.timezone ?? localTimezone());
	const [unit, setUnit] = useState(initialUnit);
	const [count, setCount] = useState(String(every / initialUnit));
	const isMobile = useMediaQuery("(width < 40rem)");
	const [stopping, setStopping] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);

	const minutes = Number(count) * unit;
	const plural = count === "1" ? "" : "s";
	const units = [
		{ value: 1, label: `minute${plural}` },
		{ value: 60, label: `hour${plural}` },
		{ value: 1440, label: `day${plural}` },
	];
	const [hour = 0, minute = 0] = time.split(":").map(Number);
	let onDays: readonly Day[] = [];
	if (repeats === "weekdays") onDays = WEEKDAYS;
	if (repeats === "days") onDays = WEEK.map((day) => day.value).filter((day) => days.includes(day));

	let badSchedule: string | null = null;
	if (repeats === "days" && days.length === 0) badSchedule = "Pick at least one day.";
	if (repeats === "interval" && minutes < 5) badSchedule = "The shortest is 5 minutes.";
	if (repeats === "interval" && minutes > 525_600) badSchedule = "The longest is a year.";
	const problem = title.trim() === "" ? "Give the routine a name." : badSchedule;

	let cadence = {};
	if (repeats === "interval") cadence = { everyMinutes: minutes };
	else if (repeats !== "once") cadence = { dailyAt: time, onDays, timezone };
	const choices = JSON.stringify(cadence);
	const [savedChoices] = useState(choices);
	const changed = choices !== savedChoices;

	const nextText = () => {
		if (member.status === "paused") return `Won't run while ${member.name} is paused`;
		if (badSchedule !== null) return "No next run yet";
		if (routine.status === "blocked") return `${member.name} needs your help first`;
		const now = new Date();
		let next = new Date(routine.nextRunAt);
		if (!changed) {
			if (routine.status === "running" || routine.status === "dispatched") return "Running now";
			if (next <= now) return "Due now";
			if (repeats === "once") return `Runs once, ${runWhen(next)}`;
		} else if (repeats === "interval") {
			next = new Date(now.getTime() + minutes * 60_000);
		} else {
			next = nextRun({ hour, minute, days: onDays, timezone }, now);
		}
		const away = repeats !== "interval" && !isLocalTimezone(timezone);
		return `Next run ${runWhen(next)}${away ? ", your time" : ""}`;
	};

	const send = async (method: "PATCH" | "DELETE", body: object | undefined, failed: string) => {
		setBusy(true);
		setError(null);
		try {
			const response = await api(`/bot/v1/jobs/${encodeURIComponent(routine.jobId)}`, {
				method,
				body: body === undefined ? undefined : JSON.stringify(body),
			});
			if (response.ok) {
				await onChanged();
				onClose();
			} else {
				setError(response.status === 422 ? "This routine has already ended." : failed);
			}
		} catch (caught) {
			if (!(caught instanceof SignedOutError)) setError(failed);
		} finally {
			setBusy(false);
		}
	};

	const save = (event: SubmitEvent<HTMLFormElement>) => {
		event.preventDefault();
		const body = changed ? { title, ...cadence } : { title };
		void send("PATCH", body, "Couldn't save your changes. Try again.");
	};
	const stop = () =>
		void send(
			"DELETE",
			undefined,
			"Couldn't stop it, so it's still running on schedule. Try again.",
		);
	const showStop = (next: boolean) => {
		setError(null);
		setStopping(next);
	};

	const confirmation = (
		<div className="p-5">
			<DialogTitle className="text-base">Stop this routine?</DialogTitle>
			<DialogDescription className="mt-1 wrap-break-word">
				{member.name} won't run “{routine.title}” again. Everything it has already done stays. To
				bring it back, you'll need to ask {member.name} to set it up again.
			</DialogDescription>
			<AnimatedCollapse>
				{error ? (
					<p role="alert" className="mt-3 text-destructive">
						{error}
					</p>
				) : null}
			</AnimatedCollapse>
			<div className="mt-12 flex flex-col-reverse gap-2 *:h-10 sm:flex-row sm:justify-end sm:*:h-8">
				<Button autoFocus variant="secondary" disabled={busy} onClick={() => showStop(false)}>
					Keep it
				</Button>
				<Button
					variant="destructive"
					disabled={busy}
					className={cn(busy && "disabled:opacity-100")}
					onClick={stop}
				>
					<BusyLabel busy={busy}>Stop routine</BusyLabel>
				</Button>
			</div>
		</div>
	);
	if (stopping && !isMobile) return confirmation;

	return (
		<form className="min-h-0 touch-auto overflow-y-auto overscroll-contain p-5" onSubmit={save}>
			<DialogTitle className="sr-only">Change routine</DialogTitle>
			<div inert={busy} className={cn(busy && "opacity-50")}>
				<div className="flex items-center gap-3">
					<Avatar member={member} size={36} />
					<div className="min-w-0 flex-1">
						<input
							aria-label="Routine name"
							aria-invalid={title.trim() === ""}
							value={title}
							onChange={(event) => setTitle(event.target.value)}
							placeholder="Routine name"
							maxLength={120}
							className="-ml-1.5 block field-sizing-content max-w-full rounded-md px-1.5 text-base/6 font-medium outline-none placeholder:font-normal placeholder:text-faint hover:bg-secondary focus:bg-secondary focus:ring-2 focus:ring-brand aria-invalid:ring-2 aria-invalid:ring-destructive"
						/>
						<p className="text-muted-foreground">{nextText()}</p>
					</div>
					<DialogClose
						aria-label="Close"
						render={
							<Button
								variant="ghost"
								size="icon"
								className="-mt-2 -mr-2 self-start text-muted-foreground"
							/>
						}
					>
						<XIcon />
					</DialogClose>
				</div>

				<div className="mt-5 divide-y divide-border rounded-xl bg-secondary">
					<div>
						<Row label="Repeats">
							<Select
								items={
									initial === "once" ? [{ value: "once", label: "Once only" }, ...REPEATS] : REPEATS
								}
								value={repeats}
								onValueChange={(value) => setRepeats(value as Repeats)}
							>
								<SelectTrigger aria-label="Repeats" className={cn(PICKER, "w-40 sm:w-fit")}>
									<SelectValue />
								</SelectTrigger>
								<SelectContent align="end" sideOffset={4}>
									{initial === "once" ? <SelectItem value="once">Once only</SelectItem> : null}
									{REPEATS.map((entry) => (
										<SelectItem key={entry.value} value={entry.value}>
											{entry.label}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</Row>
						{repeats === "days" ? (
							<ToggleGroup
								multiple
								aria-label="Days"
								value={days}
								onValueChange={setDays}
								spacing={1}
								className="w-full px-3.5 pb-2"
							>
								{WEEK.map((day) => (
									<ToggleGroupItem
										key={day.value}
										value={day.value}
										className="min-w-0 flex-1 px-0 font-normal text-muted-foreground aria-pressed:bg-brand/15 aria-pressed:text-brand"
									>
										{day.label}
									</ToggleGroupItem>
								))}
							</ToggleGroup>
						) : null}
					</div>
					{repeats === "interval" ? (
						<Row label="Every">
							<div className="flex items-center gap-1">
								<input
									aria-label="How many"
									aria-invalid={badSchedule !== null}
									inputMode="numeric"
									value={count}
									onChange={(event) => setCount(event.target.value.replace(/\D/g, ""))}
									maxLength={6}
									className="h-8 w-14 rounded-lg bg-secondary text-center text-foreground tabular-nums outline-none focus:ring-2 focus:ring-brand aria-invalid:ring-2 aria-invalid:ring-destructive"
								/>
								<Select
									items={units}
									value={unit}
									onValueChange={(value) => setUnit(Number(value))}
								>
									<SelectTrigger aria-label="Unit" className={cn(PICKER, "w-28 sm:w-fit")}>
										<SelectValue />
									</SelectTrigger>
									<SelectContent align="end" sideOffset={4}>
										{units.map((entry) => (
											<SelectItem key={entry.value} value={entry.value}>
												{entry.label}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
							</div>
						</Row>
					) : null}
					{repeats === "daily" || repeats === "weekdays" || repeats === "days" ? (
						<>
							<Row label="Time">
								<SearchPicker
									label="Time"
									value={time}
									text={timeText(hour, minute)}
									placeholder="Type a time"
									empty="Type a time like 7:45."
									search={timesFor}
									onPick={setTime}
								/>
							</Row>
							<Row label="Timezone">
								<SearchPicker
									label="Timezone"
									value={timezone}
									text={cityOf(timezone)}
									placeholder="Search a city"
									empty="No city found. Try a bigger one nearby."
									search={(query) => searchCities(timezone, query)}
									onPick={setTimezone}
								/>
							</Row>
						</>
					) : null}
				</div>
			</div>

			<AnimatedCollapse>
				{problem || (error && !stopping) ? (
					<p role="alert" className="mt-3 text-destructive">
						{problem ?? error}
					</p>
				) : null}
			</AnimatedCollapse>
			<div className="mt-12 flex flex-col-reverse gap-2 *:h-10 sm:flex-row sm:items-center sm:*:h-8">
				<Button
					type="button"
					variant="destructive"
					className="sm:mr-auto"
					disabled={busy}
					onClick={() => showStop(true)}
				>
					Stop routine
				</Button>
				<Button type="button" variant="secondary" disabled={busy} onClick={onClose}>
					Cancel
				</Button>
				<Button
					type="submit"
					disabled={busy || problem !== null}
					className={cn(busy && "disabled:opacity-100")}
				>
					<BusyLabel busy={busy}>Save</BusyLabel>
				</Button>
			</div>
			<Dialog open={stopping} onOpenChange={showStop}>
				<DialogContent showCloseButton={false}>{confirmation}</DialogContent>
			</Dialog>
		</form>
	);
}

/**
 * Change or stop a routine from the console: its name, how often it runs, or
 * at what time on which days. Stopping cancels the job; what it already
 * delivered stays.
 */
export function RoutineDialog({
	open,
	routine,
	member,
	onClose,
	onChanged,
}: {
	open: boolean;
	routine: Routine | null;
	member: Member;
	onClose: () => void;
	onChanged: () => Promise<void>;
}) {
	const isMobile = useMediaQuery("(width < 40rem)");
	const popup = useRef<HTMLDivElement>(null);
	const changeOpen = (next: boolean) => {
		if (!next) onClose();
	};
	const form = routine ? (
		<RoutineForm
			key={routine.jobId}
			routine={routine}
			member={member}
			onClose={onClose}
			onChanged={onChanged}
		/>
	) : null;

	if (isMobile)
		return (
			<Drawer.Root open={open} onOpenChange={changeOpen} swipeDirection="down">
				<Drawer.VirtualKeyboardProvider>
					<Drawer.Portal>
						<Drawer.Backdrop
							forceRender
							className="fixed inset-0 z-50 bg-black/30 opacity-[calc(1_-_var(--drawer-swipe-progress))] transition-opacity duration-240 data-ending-style:opacity-0 data-starting-style:opacity-0"
						/>
						<Drawer.Viewport className="fixed inset-0 z-50 flex touch-none items-end">
							<Drawer.Popup
								ref={popup}
								initialFocus={popup}
								className="flex max-h-[calc(100dvh-2rem-env(safe-area-inset-top))] w-full translate-y-[max(0px,var(--drawer-swipe-movement-y))] touch-none flex-col rounded-t-3xl bg-panel pb-[env(safe-area-inset-bottom)] text-sm shadow-float outline-none transition-transform duration-240 ease-[cubic-bezier(0.2,0,0,1)] data-ending-style:translate-y-full data-starting-style:translate-y-full data-swiping:select-none data-swiping:duration-0"
							>
								<div className="flex h-4 flex-none items-center justify-center" aria-hidden>
									<span className="h-1 w-9 rounded-full bg-selected" />
								</div>
								{form}
							</Drawer.Popup>
						</Drawer.Viewport>
					</Drawer.Portal>
				</Drawer.VirtualKeyboardProvider>
			</Drawer.Root>
		);
	return (
		<Dialog open={open} onOpenChange={changeOpen}>
			<DialogContent
				ref={popup}
				initialFocus={popup}
				showCloseButton={false}
				className="sm:max-w-110"
			>
				{form}
			</DialogContent>
		</Dialog>
	);
}
