"use client";

import { type ReactNode, useId, useState } from "react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
	Dialog,
	DialogBody,
	DialogContent,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";

import { api, errorMessage, SignedOutError } from "./api";
import type { Routine } from "./types";

const DAYS = [
	["mon", "Mon"],
	["tue", "Tue"],
	["wed", "Wed"],
	["thu", "Thu"],
	["fri", "Fri"],
	["sat", "Sat"],
	["sun", "Sun"],
] as const;

type Day = (typeof DAYS)[number][0];

/** The browser's own timezone, which is almost always the operator's. */
const localTimezone = (): string => {
	try {
		return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
	} catch {
		return "UTC";
	}
};

/** Reads "every weekday at 09:00 (America/New_York)"-style text back into fields, best effort. */
function parseSchedule(
	text: string | undefined,
): { time: string; days: Day[]; timezone: string } | null {
	if (text === undefined) return null;
	const time = /(\d{1,2}):(\d{2})/.exec(text);
	if (time === null) return null;
	const hh = time[1]!.padStart(2, "0");
	const timezone = /\(([A-Za-z_]+\/[A-Za-z_+\-0-9]+)\)/.exec(text)?.[1] ?? localTimezone();
	const lower = text.toLowerCase();
	const days: Day[] = lower.includes("weekday")
		? ["mon", "tue", "wed", "thu", "fri"]
		: DAYS.filter(([key]) => lower.includes(key)).map(([key]) => key);
	return { time: `${hh}:${time[2]}`, days, timezone };
}

/** A form field: its label over the control, in the dialog's quiet type. */
function FieldRow({
	label,
	htmlFor,
	children,
}: {
	label: string;
	htmlFor?: string;
	children: ReactNode;
}) {
	return (
		<div className="flex flex-col gap-1.5">
			<Label htmlFor={htmlFor} className="text-sm font-normal text-muted-foreground">
				{label}
			</Label>
			{children}
		</div>
	);
}

const MODES = [
	{ value: "interval", label: "every so many minutes" },
	{ value: "clock", label: "at a time of day" },
] as const;

function RoutineForm({
	routine,
	onClose,
	onChanged,
}: {
	routine: Routine;
	onClose: () => void;
	onChanged: () => Promise<void>;
}) {
	const clock = parseSchedule(routine.schedule);
	const [title, setTitle] = useState(routine.title);
	const [mode, setMode] = useState<"interval" | "clock">(clock ? "clock" : "interval");
	const [every, setEvery] = useState(routine.everyMinutes ?? 60);
	const [time, setTime] = useState(clock?.time ?? "09:00");
	const [days, setDays] = useState<Day[]>(clock?.days ?? []);
	const [timezone, setTimezone] = useState(clock?.timezone ?? localTimezone());
	const [error, setError] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);
	const fieldId = useId();

	const run = async (request: () => Promise<Response>, fallback: string) => {
		setBusy(true);
		setError(null);
		try {
			const response = await request();
			if (!response.ok) {
				setError(await errorMessage(response, fallback));
				return;
			}
			await onChanged();
			onClose();
		} catch (caught) {
			if (!(caught instanceof SignedOutError)) setError(fallback);
		} finally {
			setBusy(false);
		}
	};

	const id = encodeURIComponent(routine.jobId);

	return (
		<form
			className="flex min-h-0 flex-col"
			onSubmit={(event) => {
				event.preventDefault();
				const body =
					mode === "clock"
						? { title, dailyAt: time, onDays: days, timezone }
						: { title, dailyAt: null, everyMinutes: Math.max(5, Math.round(every)) };
				void run(
					() => api(`/bot/v1/jobs/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
					"Could not change the routine.",
				);
			}}
		>
			<DialogHeader>
				<DialogTitle>Routine</DialogTitle>
			</DialogHeader>
			<DialogBody>
				<FieldRow label="Name" htmlFor={`${fieldId}-name`}>
					<Input
						id={`${fieldId}-name`}
						value={title}
						onChange={(event) => setTitle(event.target.value)}
						maxLength={120}
						required
					/>
				</FieldRow>
				<FieldRow label="Runs">
					<Select
						items={MODES}
						value={mode}
						onValueChange={(value) => setMode(value === "clock" ? "clock" : "interval")}
					>
						<SelectTrigger className="w-full">
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							{MODES.map((entry) => (
								<SelectItem key={entry.value} value={entry.value}>
									{entry.label}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
				</FieldRow>
				{mode === "interval" ? (
					<FieldRow label="Every (minutes)" htmlFor={`${fieldId}-every`}>
						<Input
							id={`${fieldId}-every`}
							type="number"
							min={5}
							max={525_600}
							value={every}
							onChange={(event) => setEvery(Number(event.target.value))}
							required
						/>
					</FieldRow>
				) : (
					<>
						<FieldRow label="At" htmlFor={`${fieldId}-at`}>
							<Input
								id={`${fieldId}-at`}
								type="time"
								value={time}
								onChange={(event) => setTime(event.target.value)}
								required
							/>
						</FieldRow>
						<div className="flex flex-wrap gap-x-2.5 gap-y-1.5" role="group" aria-label="Days">
							{DAYS.map(([key, label]) => (
								<Label key={key} className="gap-1 text-sm font-normal">
									<Checkbox
										checked={days.includes(key)}
										onCheckedChange={(checked) =>
											setDays((current) =>
												checked ? [...current, key] : current.filter((day) => day !== key),
											)
										}
									/>
									{label}
								</Label>
							))}
						</div>
						<p className="m-0 text-sm text-faint">No days ticked means every day.</p>
						<FieldRow label="Timezone" htmlFor={`${fieldId}-tz`}>
							<Input
								id={`${fieldId}-tz`}
								value={timezone}
								onChange={(event) => setTimezone(event.target.value)}
								placeholder="America/New_York"
								required
							/>
						</FieldRow>
					</>
				)}
				{error ? <p className="m-0 text-sm text-destructive">{error}</p> : null}
			</DialogBody>
			<DialogFooter>
				<Button
					type="button"
					variant="destructive"
					className="sm:mr-auto"
					disabled={busy}
					onClick={() =>
						void run(
							() => api(`/bot/v1/jobs/${id}`, { method: "DELETE" }),
							"Could not stop the routine.",
						)
					}
				>
					Stop routine
				</Button>
				<Button type="button" variant="secondary" onClick={onClose} disabled={busy}>
					Cancel
				</Button>
				<Button type="submit" disabled={busy}>
					Save
				</Button>
			</DialogFooter>
		</form>
	);
}

/**
 * Change or stop a routine from the console: how often it runs, or at what
 * time on which days, and its name. Stopping cancels the job; what it already
 * delivered stays.
 */
export function RoutineDialog({
	routine,
	onClose,
	onChanged,
}: {
	routine: Routine | null;
	onClose: () => void;
	onChanged: () => Promise<void>;
}) {
	return (
		<Dialog
			open={routine !== null}
			onOpenChange={(open) => {
				if (!open) onClose();
			}}
		>
			<DialogContent>
				{routine ? (
					<RoutineForm
						key={routine.jobId}
						routine={routine}
						onClose={onClose}
						onChanged={onChanged}
					/>
				) : null}
			</DialogContent>
		</Dialog>
	);
}
