"use client";

import { Drawer } from "@base-ui/react/drawer";
import { Field as FieldPrimitive } from "@base-ui/react/field";
import { Form } from "@base-ui/react/form";
import { CheckIcon, ChevronLeftIcon, CircleAlertIcon, PlusIcon } from "lucide-react";
import { cn } from "cn";
import {
	type ReactNode,
	type SubmitEvent,
	type TransitionStartFunction,
	useState,
	useTransition,
} from "react";

import { AnimatedCollapse } from "@/components/ui/animated-collapse";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldError, FieldLabel, requireText } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { useMeasure } from "@/hooks/use-measure";
import { useMediaQuery } from "@/hooks/use-media-query";

import { newId } from "../../agent/lib/ids";
import { type Hire as HireState, NOT_JOINED } from "../../agent/lib/offer";
import type { ProposedBot } from "../../agent/lib/roster";
import { suggestName, TEMPLATES } from "../../agent/lib/templates";
import { api, errorMessage, SignedOutError } from "./api";
import { Avatar } from "./avatar";

const NEED_MAX = 2_000;
export const CARD = "rounded-2xl bg-secondary px-2 py-1";

type Step = "team" | "meet" | "edit";

interface NewBot {
	readonly id: string;
	readonly name: string;
	readonly title: string;
	readonly summary: string;
	readonly role: string;
	readonly persona: string;
	readonly template?: string;
	readonly skills?: readonly string[];
}

type Hire = HireState | { readonly state: "off" };

type HiringProps = {
	busy: boolean;
	startBusy: TransitionStartFunction;
	onDone: (bot: Pick<NewBot, "id" | "name">) => Promise<void>;
};

type HireProps = {
	taken: readonly string[];
	onClose: () => void;
	onHired: (bot: Pick<NewBot, "id" | "name">) => Promise<void>;
};

async function hire(bot: NewBot): Promise<Hire> {
	try {
		const response = await api("/bot/v1/bots", {
			method: "POST",
			body: JSON.stringify({
				id: bot.id,
				name: bot.name.trim(),
				role: bot.role.trim(),
				persona: bot.persona.trim(),
				template: bot.template,
				skills: bot.skills,
			}),
		});
		if (response.ok) return { state: "done" };
		return { state: "failed", reason: await errorMessage(response, NOT_JOINED) };
	} catch {
		return { state: "failed", reason: NOT_JOINED };
	}
}

function fromProposal(bot: ProposedBot): NewBot {
	return {
		id: bot.id,
		name: bot.name,
		title: bot.title,
		summary: bot.summary,
		role: bot.role,
		persona: bot.persona,
		skills: bot.skills,
		template: bot.template === "none" ? undefined : bot.template,
	};
}

export function HireDialog({ open, ...props }: HireProps & { open: boolean }) {
	const isMobile = useMediaQuery("(width < 40rem)");
	const changeOpen = (next: boolean) => {
		if (!next) props.onClose();
	};
	if (isMobile)
		return (
			<Drawer.Root open={open} onOpenChange={changeOpen} swipeDirection="down">
				<Drawer.VirtualKeyboardProvider>
					<Drawer.Portal>
						<Drawer.Backdrop className="fixed inset-0 z-50 bg-black/30 opacity-[calc(1_-_var(--drawer-swipe-progress))] transition-opacity duration-240 data-ending-style:opacity-0 data-starting-style:opacity-0" />
						<Drawer.Viewport className="fixed inset-0 z-50 flex touch-none items-end">
							<Drawer.Popup className="flex w-full translate-y-[max(0px,var(--drawer-swipe-movement-y))] touch-none flex-col rounded-t-3xl bg-panel pb-[env(safe-area-inset-bottom)] text-sm shadow-float outline-none transition-transform duration-240 ease-[cubic-bezier(0.2,0,0,1)] data-ending-style:translate-y-full data-starting-style:translate-y-full data-swiping:select-none data-swiping:duration-0">
								<div className="flex h-4 flex-none items-center justify-center" aria-hidden>
									<span className="h-1 w-9 rounded-full bg-selected" />
								</div>
								<HireSteps {...props} />
								<Drawer.Close className="sr-only">Close</Drawer.Close>
							</Drawer.Popup>
						</Drawer.Viewport>
					</Drawer.Portal>
				</Drawer.VirtualKeyboardProvider>
			</Drawer.Root>
		);
	return (
		<Dialog open={open} onOpenChange={changeOpen}>
			<DialogContent className="sm:max-w-150">
				<HireSteps {...props} />
			</DialogContent>
		</Dialog>
	);
}

function HireSteps({ taken, onClose, onHired }: HireProps) {
	const [index, setIndex] = useState(0);
	const [step, setStep] = useState<Step>("team");
	const [templates] = useState(() =>
		TEMPLATES.map((template) => ({ ...template, botId: newId("bot") })),
	);
	const [need, setNeed] = useState("");
	const [team, setTeam] = useState<readonly NewBot[]>([]);
	const [hires, setHires] = useState<Readonly<Record<string, Hire>>>({});
	const [original, setOriginal] = useState<NewBot | null>(null);
	const [bot, setBot] = useState<NewBot | null>(null);
	const [busy, startBusy] = useTransition();
	const [viewRef, view] = useMeasure<HTMLDivElement>();

	const joined = team.filter((entry) => hires[entry.id]?.state === "done");
	const failed = team.filter((entry) => hires[entry.id]?.state === "failed");
	const wanted = team.filter((entry) => hires[entry.id]?.state !== "off");

	const openStep = (name: Step) => {
		setStep(name);
		setIndex(1);
	};
	const proposeTeam = (bots: readonly ProposedBot[]) => {
		setTeam(bots.map(fromProposal));
		setHires(Object.fromEntries(bots.map((entry) => [entry.id, { state: "picked" }])));
		openStep("team");
	};
	const meet = (chosen: NewBot) => {
		setOriginal(chosen);
		setBot(chosen);
		openStep(chosen.template === undefined ? "edit" : "meet");
	};
	const finish = async (hired: Pick<NewBot, "id" | "name">) => {
		onClose();
		await onHired(hired);
	};
	const goBack = () => {
		if (step === "edit" && bot?.template !== undefined) {
			setBot(original);
			setStep("meet");
		} else setIndex(0);
	};
	const hiring = { busy, startBusy, onDone: finish };

	let title = "Who do you need?";
	if (index === 1) {
		switch (step) {
			case "team":
				if (failed.length === 0 || joined.length + failed.length < wanted.length)
					title = "Meet your team";
				else if (joined.length === 0) title = "Nobody could join";
				else if (joined.length === 1 && failed.length === 1)
					title = `${joined[0]?.name} joined, ${failed[0]?.name} didn't`;
				else title = `${joined.length} joined, ${failed.length} didn't`;
				break;
			case "meet":
				title = `Meet ${bot?.name}`;
				break;
			case "edit":
				title = bot?.template === undefined ? "Write the job yourself" : `Change ${original?.name}`;
				break;
		}
	}

	return (
		<>
			<DialogHeader className={cn("border-b-0 pr-4 sm:pr-12", index === 1 && "pl-2")}>
				{index === 1 ? (
					<Button
						type="button"
						variant="ghost"
						size="icon"
						className="text-muted-foreground"
						aria-label="Back"
						title="Back"
						disabled={busy}
						onClick={goBack}
					>
						<ChevronLeftIcon />
					</Button>
				) : null}
				<DialogTitle className="truncate">{title}</DialogTitle>
			</DialogHeader>
			<div
				className="min-h-0 overflow-clip transition-[height] duration-250 ease-[cubic-bezier(0.2,0,0,1)] motion-reduce:transition-none"
				style={{ height: view.height || undefined }}
			>
				<div
					className="flex items-start transition-transform duration-400 ease-[cubic-bezier(0.2,0,0,1)] motion-reduce:transition-none"
					style={{ transform: `translateX(-${index * 100}%)` }}
				>
					<div
						ref={index === 0 ? viewRef : undefined}
						inert={index !== 0}
						className={cn(
							"max-h-[calc(100dvh-5rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] w-full flex-none touch-auto overflow-y-auto overscroll-contain px-4 pb-4 transition-opacity duration-400 motion-reduce:transition-none",
							index !== 0 && "opacity-0",
						)}
					>
						<StartStep
							need={need}
							templates={templates}
							taken={taken}
							onNeedChange={setNeed}
							onTeamProposed={proposeTeam}
							onChosen={meet}
						/>
					</div>
					<div
						ref={index === 1 ? viewRef : undefined}
						inert={index !== 1}
						className={cn(
							"max-h-[calc(100dvh-5rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] w-full flex-none touch-auto overflow-y-auto overscroll-contain px-4 pb-4 transition-opacity duration-400 motion-reduce:transition-none",
							index !== 1 && "opacity-0",
						)}
					>
						{step === "team" ? (
							<TeamStep
								key={team[0]?.id}
								team={team}
								hires={hires}
								onHiresChange={setHires}
								{...hiring}
							/>
						) : null}
						{step === "meet" && bot ? (
							<MeetStep key={bot.id} bot={bot} onEdit={() => setStep("edit")} {...hiring} />
						) : null}
						{step === "edit" && bot && original ? (
							<EditStep
								key={bot.id}
								bot={bot}
								original={original}
								taken={taken}
								onChange={setBot}
								{...hiring}
							/>
						) : null}
					</div>
				</div>
			</div>
		</>
	);
}

export function BusyLabel({ busy, children }: { busy: boolean; children: ReactNode }) {
	return (
		<span className="relative">
			<span className={cn(busy && "opacity-0")}>{children}</span>
			{busy ? <Spinner className="absolute inset-0 m-auto" /> : null}
		</span>
	);
}

function Face({ id }: { id: string }) {
	return <Avatar member={{ id, kind: "bot", status: "active", presence: "idle" }} size={36} />;
}

export function BotRow({
	bot,
	hire: result,
	children,
}: {
	bot: Pick<NewBot, "id" | "name" | "title" | "summary">;
	hire?: Hire;
	children?: ReactNode;
}) {
	const failure = result?.state === "failed" ? result.reason : null;
	return (
		<div className={cn("flex gap-3 px-2 py-2.5", result?.state === "off" && "opacity-50")}>
			<Face id={bot.id} />
			<div className="min-w-0 flex-1">
				<div className="wrap-anywhere">
					<span className="font-medium">{bot.name}</span>{" "}
					<span className="text-muted-foreground">{bot.title}</span>
				</div>
				<div className="grid">
					<span
						className={cn("col-start-1 row-start-1 text-muted-foreground", failure && "invisible")}
					>
						{bot.summary}
					</span>
					<AnimatedCollapse className="col-start-1 row-start-1">
						{failure ? (
							<span role="alert" className="col-start-1 row-start-1 text-destructive">
								{failure}
							</span>
						) : null}
					</AnimatedCollapse>
				</div>
			</div>
			{children}
		</div>
	);
}

export function HireMark({ hire: result, children }: { hire: Hire; children?: ReactNode }) {
	return (
		<span className="flex size-4 flex-none items-center justify-center pt-0.5">
			{children}
			{result.state === "busy" ? <Spinner className="text-muted-foreground" /> : null}
			{result.state === "done" ? (
				<CheckIcon className="size-4 text-success" aria-label="Joined" />
			) : null}
			{result.state === "failed" ? (
				<CircleAlertIcon className="size-4 text-destructive" aria-hidden="true" />
			) : null}
		</span>
	);
}

function StartStep({
	need,
	templates,
	taken,
	onNeedChange,
	onTeamProposed,
	onChosen,
}: {
	need: string;
	templates: readonly ((typeof TEMPLATES)[number] & { botId: string })[];
	taken: readonly string[];
	onNeedChange: (need: string) => void;
	onTeamProposed: (bots: readonly ProposedBot[]) => void;
	onChosen: (bot: NewBot) => void;
}) {
	const [error, setError] = useState<string | null>(null);
	const [busy, startBusy] = useTransition();
	const ready = need.trim().length >= 10;

	const propose = () => {
		if (!ready || busy) return;
		startBusy(async () => {
			setError(null);
			try {
				const response = await api("/bot/v1/bots/propose", {
					method: "POST",
					body: JSON.stringify({ need: need.trim() }),
				});
				if (!response.ok) {
					const reason = await errorMessage(response, "That didn't work.");
					setError(`${reason} Your words are still here, so try again or start with one below.`);
					return;
				}
				const { bots } = (await response.json()) as { bots: ProposedBot[] };
				if (bots.length === 0)
					setError("Your team already covers that. Try describing other work.");
				else onTeamProposed(bots);
			} catch (caught) {
				if (!(caught instanceof SignedOutError))
					setError(
						"That didn't work. Your words are still here, so try again or start with one below.",
					);
			}
		});
	};
	const submit = (event: SubmitEvent<HTMLFormElement>) => {
		event.preventDefault();
		propose();
	};
	const choose = (template: (typeof templates)[number]) =>
		onChosen({
			id: template.botId,
			name: suggestName(template, taken),
			title: template.title,
			summary: template.summary,
			role: template.role,
			persona: template.persona,
			template: template.id,
		});
	const writeOne = () =>
		onChosen({ id: newId("bot"), name: "", title: "", summary: "", role: "", persona: "" });

	return (
		<>
			<form onSubmit={submit}>
				<div className="rounded-2xl bg-secondary">
					<Textarea
						value={need}
						onChange={(event) => onNeedChange(event.target.value)}
						maxLength={NEED_MAX}
						readOnly={busy}
						aria-label="Who do you need?"
						aria-describedby="hire-need-count"
						placeholder="I run a small online shop. I lose track of customer emails and want to know what competitors charge."
						className="max-h-47 min-h-18 resize-none border-transparent px-3.5 pt-3.5 pb-0 wrap-anywhere focus-visible:border-transparent focus-visible:ring-0 dark:bg-transparent"
						onKeyDown={(event) => {
							if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) propose();
						}}
					/>
					<div className="flex items-center justify-between gap-3 p-2 pl-3.5">
						<span id="hire-need-count" className="text-muted-foreground tabular-nums">
							{need.length.toLocaleString("en")} of {NEED_MAX.toLocaleString("en")} characters
						</span>
						<Button type="submit" disabled={!ready && !busy} aria-busy={busy}>
							<BusyLabel busy={busy}>{error ? "Try again" : "Propose a team"}</BusyLabel>
						</Button>
					</div>
				</div>
				<AnimatedCollapse>
					{error ? <FieldError className="pt-3">{error}</FieldError> : null}
				</AnimatedCollapse>
			</form>
			<section inert={busy} className={cn("transition-opacity", busy && "opacity-40")}>
				<h3 className="m-0 pt-5 pb-2 text-sm font-normal text-muted-foreground">
					Or start with one
				</h3>
				<div className="-mx-3 -mb-2 grid grid-cols-1 gap-0.5 sm:grid-cols-2">
					{templates.map((template) => (
						<StartChoice
							key={template.id}
							title={template.title}
							text={template.blurb}
							onClick={() => choose(template)}
						>
							<Face id={template.botId} />
						</StartChoice>
					))}
					<StartChoice title="Someone else" text="Write the job yourself" onClick={writeOne}>
						<span className="flex size-9 flex-none items-center justify-center rounded-full bg-secondary text-muted-foreground">
							<PlusIcon className="size-4" />
						</span>
					</StartChoice>
				</div>
			</section>
		</>
	);
}

function StartChoice({
	title,
	text,
	onClick,
	children,
}: {
	title: string;
	text: string;
	onClick: () => void;
	children: ReactNode;
}) {
	return (
		<button
			type="button"
			className="flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-left outline-none hover:bg-secondary focus-visible:bg-secondary"
			onClick={onClick}
		>
			{children}
			<span className="min-w-0">
				<span className="block">{title}</span>
				<span className="block truncate text-muted-foreground">{text}</span>
			</span>
		</button>
	);
}

function TeamStep({
	team,
	hires,
	onHiresChange,
	busy,
	startBusy,
	onDone,
}: HiringProps & {
	team: readonly NewBot[];
	hires: Readonly<Record<string, Hire>>;
	onHiresChange: (
		change: (current: Readonly<Record<string, Hire>>) => Readonly<Record<string, Hire>>,
	) => void;
}) {
	const [retrying, setRetrying] = useState<readonly NewBot[]>([]);
	const inState = (...states: Hire["state"][]) =>
		team.filter((bot) => states.includes(hires[bot.id]?.state ?? "off"));
	const picked = inState("picked", "busy", "done", "failed");
	const failed = inState("failed");
	const joined = inState("done");
	const firstJoined = joined[0];
	const settled = !busy && (failed.length > 0 || joined.length > 0);
	const toRetry = busy ? retrying : failed;
	const setHire = (id: string, next: Hire) =>
		onHiresChange((current) => ({ ...current, [id]: next }));

	const hireAll = (bots: readonly NewBot[]) => {
		for (const bot of bots) setHire(bot.id, { state: "busy" });
		startBusy(async () => {
			const results = await Promise.all(
				bots.map(async (bot) => {
					const result = await hire(bot);
					setHire(bot.id, result);
					return result;
				}),
			);
			const first = firstJoined ?? bots[0];
			if (first && results.every((result) => result.state === "done")) await onDone(first);
		});
	};
	const hirePicked = () => {
		if (!busy) hireAll(picked);
	};
	const retry = () => {
		if (busy) return;
		setRetrying(failed);
		hireAll(failed);
	};

	return (
		<>
			<div className={CARD}>
				{team.map((bot) => {
					const result = hires[bot.id] ?? { state: "off" };
					return (
						<label key={bot.id} className="block">
							<BotRow bot={bot} hire={result}>
								<HireMark hire={result}>
									{!busy && !settled ? (
										<Checkbox
											checked={result.state === "picked"}
											onCheckedChange={(checked) =>
												setHire(bot.id, { state: checked ? "picked" : "off" })
											}
										/>
									) : null}
								</HireMark>
							</BotRow>
						</label>
					);
				})}
			</div>
			{settled || toRetry.length > 0 ? (
				<div className="flex flex-wrap justify-end gap-2 pt-12 *:h-10 *:flex-1 sm:*:h-8 sm:*:flex-none">
					{firstJoined ? (
						<Button
							type="button"
							variant="secondary"
							disabled={busy}
							onClick={() => onDone(firstJoined)}
						>
							{joined.length === 1
								? `Continue with ${firstJoined.name}`
								: `Continue with ${joined.length} Bots`}
						</Button>
					) : null}
					{toRetry.length > 0 ? (
						<Button type="button" aria-busy={busy} onClick={retry}>
							<BusyLabel busy={busy}>
								{toRetry.length === 1 ? `Try ${toRetry[0]?.name} again` : "Try again"}
							</BusyLabel>
						</Button>
					) : null}
				</div>
			) : (
				<div className="flex flex-col gap-3 pt-12 sm:flex-row sm:items-center sm:justify-between">
					<span className="text-muted-foreground">They ask before sending anything.</span>
					<Button
						type="button"
						className="h-10 sm:h-8"
						disabled={!busy && picked.length === 0}
						aria-busy={busy}
						onClick={hirePicked}
					>
						<BusyLabel busy={busy}>
							{picked.length === 1 ? "Hire 1 Bot" : `Hire ${picked.length} Bots`}
						</BusyLabel>
					</Button>
				</div>
			)}
		</>
	);
}

function useHireOne(bot: NewBot, { busy, startBusy, onDone }: HiringProps) {
	const [result, setResult] = useState<Hire>();
	const hireOne = () => {
		if (busy) return;
		startBusy(async () => {
			setResult(undefined);
			const next = await hire(bot);
			setResult(next);
			if (next.state === "done") await onDone(bot);
		});
	};
	return { result, hireOne };
}

function MeetStep({
	bot,
	onEdit,
	...hiring
}: HiringProps & {
	bot: NewBot;
	onEdit: () => void;
}) {
	const { busy } = hiring;
	const { result, hireOne } = useHireOne(bot, hiring);
	return (
		<>
			<div className={CARD}>
				<BotRow bot={bot} hire={result} />
			</div>
			<div className="flex flex-wrap justify-end gap-2 pt-12 *:h-10 *:flex-1 sm:*:h-8 sm:*:flex-none">
				<Button type="button" variant="secondary" disabled={busy} onClick={onEdit}>
					Edit
				</Button>
				<Button type="button" aria-busy={busy} onClick={hireOne}>
					<BusyLabel busy={busy}>Hire {bot.name}</BusyLabel>
				</Button>
			</div>
		</>
	);
}

function EditStep({
	bot,
	original,
	taken,
	onChange,
	...hiring
}: HiringProps & {
	bot: NewBot;
	original: NewBot;
	taken: readonly string[];
	onChange: (bot: NewBot) => void;
}) {
	const { busy } = hiring;
	const { result, hireOne } = useHireOne(bot, hiring);
	const clash = taken.some((other) => other.toLowerCase() === bot.name.trim().toLowerCase());
	const submit = (event: SubmitEvent<HTMLFormElement>) => {
		event.preventDefault();
		if (!clash) hireOne();
	};

	return (
		<Form onSubmit={submit}>
			<div className="flex flex-col gap-4">
				<Field validate={requireText("Enter a name.")}>
					<FieldLabel htmlFor="hire-name">Name</FieldLabel>
					<Input
						id="hire-name"
						value={bot.name}
						onChange={(event) => onChange({ ...bot, name: event.target.value })}
						maxLength={40}
						aria-required
						placeholder="Ava"
						aria-invalid={clash}
					/>
					<AnimatedCollapse gap={0.5}>
						{clash ? <FieldError>{bot.name.trim()} is already on the team.</FieldError> : null}
					</AnimatedCollapse>
				</Field>
				{bot.template === undefined ? (
					<Field validate={requireText("Enter a job.")}>
						<FieldLabel htmlFor="hire-role">Job</FieldLabel>
						<Input
							id="hire-role"
							value={bot.role}
							onChange={(event) => onChange({ ...bot, role: event.target.value })}
							maxLength={120}
							aria-required
							placeholder="Follows up with people who asked for a quote"
						/>
					</Field>
				) : null}
				<Field validate={requireText("Write at least 20 characters.", 20)}>
					<FieldLabel htmlFor="hire-persona">
						How {bot.name.trim() || "they"} should work
					</FieldLabel>
					<FieldPrimitive.Control
						id="hire-persona"
						value={bot.persona}
						onValueChange={(persona) => onChange({ ...bot, persona })}
						maxLength={4000}
						aria-required
						placeholder="Warm and brief. Never promises a discount. Drafts come to me before anything is sent."
						render={<Textarea className="max-h-60 resize-none wrap-anywhere" />}
					/>
				</Field>
				<AnimatedCollapse gap={1}>
					{result?.state === "failed" ? <FieldError>{result.reason}</FieldError> : null}
				</AnimatedCollapse>
			</div>
			<div className="flex flex-wrap justify-end gap-2 pt-12 *:h-10 *:flex-1 sm:*:h-8 sm:*:flex-none">
				{bot.template === undefined ? null : (
					<Button
						type="button"
						variant="secondary"
						disabled={busy || bot === original}
						onClick={() => onChange(original)}
					>
						Undo changes
					</Button>
				)}
				<Button type="submit" disabled={clash} aria-busy={busy}>
					<BusyLabel busy={busy}>Hire {bot.name.trim() || "Bot"}</BusyLabel>
				</Button>
			</div>
		</Form>
	);
}
