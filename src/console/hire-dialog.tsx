"use client";

import {
	ActivityIcon,
	ChevronLeftIcon,
	ChevronRightIcon,
	FlaskConicalIcon,
	HandshakeIcon,
	InboxIcon,
	type LucideIcon,
	PencilLineIcon,
	SearchIcon,
	ShuffleIcon,
} from "lucide-react";
import { cn } from "cn";
import { useState, useTransition, type SubmitEvent } from "react";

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
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useMeasure } from "@/hooks/use-measure";

import type { ProposedBot } from "../../agent/lib/roster";
import { type BotTemplate, suggestName, TEMPLATES } from "../../agent/lib/templates";
import { api, errorMessage, SignedOutError } from "./api";

const ICONS: Readonly<Record<string, LucideIcon>> = {
	researcher: SearchIcon,
	inbox: InboxIcon,
	sales: HandshakeIcon,
	qa: FlaskConicalIcon,
	ops: ActivityIcon,
};

const CHOICE =
	"flex min-h-14 w-full cursor-pointer items-center gap-3 border-t border-border py-2 px-4 text-left first:border-t-0 hover:bg-secondary focus-visible:bg-secondary focus-visible:outline-none";

type HiredBot = { id: string; name: string };

type HireProps = {
	taken: readonly string[];
	onClose: () => void;
	onHired: (bot: HiredBot) => Promise<void>;
};

export function HireDialog({ open, ...props }: HireProps & { open: boolean }) {
	return (
		<Dialog open={open} onOpenChange={(next) => (next ? undefined : props.onClose())}>
			<DialogContent>
				<HireSteps {...props} />
			</DialogContent>
		</Dialog>
	);
}

function HireSteps({ taken, onClose, onHired }: HireProps) {
	const [step, setStep] = useState<"start" | "bot" | "team">("start");
	const [need, setNeed] = useState("");
	const [proposed, setProposed] = useState<readonly ProposedBot[]>([]);
	const [template, setTemplate] = useState<BotTemplate | null>(null);
	const [teamRound, setTeamRound] = useState(0);
	const [botRound, setBotRound] = useState(0);
	const [viewRef, view] = useMeasure<HTMLDivElement>();

	const proposeTeam = (bots: ProposedBot[]) => {
		setProposed(bots);
		setTeamRound(teamRound + 1);
		setStep("team");
	};
	const chooseTemplate = (chosen: BotTemplate | null) => {
		setTemplate(chosen);
		setBotRound(botRound + 1);
		setStep("bot");
	};

	let title: string;
	let index: number;
	switch (step) {
		case "start":
			title = "New Bot";
			index = 0;
			break;
		case "team":
			title = "Your proposed team";
			index = 1;
			break;
		case "bot":
			title = template === null ? "New Bot" : `New ${template.title.toLowerCase()}`;
			index = 2;
			break;
	}

	return (
		<>
			<DialogHeader className={step === "start" ? undefined : "pl-2"}>
				{step === "start" ? null : (
					<Button
						type="button"
						variant="ghost"
						size="icon"
						className="text-muted-foreground"
						aria-label="Back"
						title="Back"
						onClick={() => setStep("start")}
					>
						<ChevronLeftIcon />
					</Button>
				)}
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
						ref={step === "start" ? viewRef : undefined}
						inert={step !== "start"}
						className={cn(
							"flex max-h-[calc(100dvh-5rem)] w-full flex-none flex-col transition-opacity duration-400",
							step !== "start" && "opacity-0",
						)}
					>
						<StartStep
							need={need}
							onNeedChange={setNeed}
							onClose={onClose}
							onTeamProposed={proposeTeam}
							onTemplateChosen={chooseTemplate}
						/>
					</div>
					<div
						ref={step === "team" ? viewRef : undefined}
						inert={step !== "team"}
						className={cn(
							"flex max-h-[calc(100dvh-5rem)] w-full flex-none flex-col transition-opacity duration-400",
							step !== "team" && "opacity-0",
						)}
					>
						<TeamStep key={teamRound} proposed={proposed} onClose={onClose} onHired={onHired} />
					</div>
					<div
						ref={step === "bot" ? viewRef : undefined}
						inert={step !== "bot"}
						className={cn(
							"flex max-h-[calc(100dvh-5rem)] w-full flex-none flex-col transition-opacity duration-400",
							step !== "bot" && "opacity-0",
						)}
					>
						<BotStep
							key={botRound}
							template={template}
							taken={taken}
							onClose={onClose}
							onHired={onHired}
						/>
					</div>
				</div>
			</div>
		</>
	);
}

function StartStep({
	need,
	onNeedChange,
	onClose,
	onTeamProposed,
	onTemplateChosen,
}: {
	need: string;
	onNeedChange: (need: string) => void;
	onClose: () => void;
	onTeamProposed: (bots: ProposedBot[]) => void;
	onTemplateChosen: (template: BotTemplate | null) => void;
}) {
	const [error, setError] = useState<string | null>(null);
	const [busy, startBusy] = useTransition();

	const propose = () =>
		startBusy(async () => {
			setError(null);
			try {
				const response = await api("/bot/v1/bots/propose", {
					method: "POST",
					body: JSON.stringify({ need: need.trim() }),
				});
				if (!response.ok) {
					setError(await errorMessage(response, "Could not propose a team."));
					return;
				}
				const { bots } = (await response.json()) as { bots: ProposedBot[] };
				onTeamProposed(bots);
			} catch (caught) {
				if (!(caught instanceof SignedOutError)) setError("Could not propose a team.");
			}
		});

	return (
		<form
			className="flex min-h-0 flex-col"
			onSubmit={(event) => {
				event.preventDefault();
				if (need.trim().length >= 10) propose();
			}}
		>
			<DialogBody>
				<Field>
					<FieldLabel htmlFor="hire-need">Describe your team</FieldLabel>
					<Textarea
						id="hire-need"
						value={need}
						onChange={(event) => onNeedChange(event.target.value)}
						rows={3}
						maxLength={2000}
						placeholder="I run a small online shop. I lose track of customer emails and want to know what competitors charge."
						onKeyDown={(event) => {
							if (
								event.key === "Enter" &&
								(event.metaKey || event.ctrlKey) &&
								need.trim().length >= 10
							)
								propose();
						}}
					/>
					{error ? <FieldError>{error}</FieldError> : null}
				</Field>
				<section className="flex flex-col gap-2">
					<h3 className="m-0 text-sm font-medium">Or start from one</h3>
					<div className="overflow-hidden rounded-2xl border border-border bg-card">
						{TEMPLATES.map((entry) => {
							const Icon = ICONS[entry.id] ?? SearchIcon;
							return (
								<button
									key={entry.id}
									type="button"
									className={CHOICE}
									onClick={() => onTemplateChosen(entry)}
								>
									<span className="flex size-8 flex-none items-center justify-center rounded-full bg-secondary text-muted-foreground">
										<Icon className="size-4" />
									</span>
									<span className="flex min-w-0 flex-1 flex-col">
										<span className="text-sm">{entry.title}</span>
										<span className="truncate text-sm text-muted-foreground">{entry.blurb}</span>
									</span>
									<ChevronRightIcon className="size-4 flex-none text-muted-foreground" />
								</button>
							);
						})}
						<button type="button" className={CHOICE} onClick={() => onTemplateChosen(null)}>
							<span className="flex size-8 flex-none items-center justify-center rounded-full bg-secondary text-muted-foreground">
								<PencilLineIcon className="size-4" />
							</span>
							<span className="flex min-w-0 flex-1 flex-col">
								<span className="text-sm">Start from scratch</span>
								<span className="truncate text-sm text-muted-foreground">
									Write its job and how it works yourself.
								</span>
							</span>
							<ChevronRightIcon className="size-4 flex-none text-muted-foreground" />
						</button>
					</div>
				</section>
			</DialogBody>
			<DialogFooter>
				<Button type="button" variant="secondary" onClick={onClose}>
					Cancel
				</Button>
				<Button type="submit" disabled={busy || need.trim().length < 10}>
					{busy ? "Thinking…" : "Propose a team"}
				</Button>
			</DialogFooter>
		</form>
	);
}

function TeamStep({
	proposed,
	onClose,
	onHired,
}: {
	proposed: readonly ProposedBot[];
	onClose: () => void;
	onHired: (bot: HiredBot) => Promise<void>;
}) {
	const [keep, setKeep] = useState<ReadonlySet<number>>(new Set(proposed.map((_, index) => index)));
	const [error, setError] = useState<string | null>(null);
	const [busy, startBusy] = useTransition();

	const hireTeam = () =>
		startBusy(async () => {
			setError(null);
			try {
				const bots = proposed
					.filter((_, index) => keep.has(index))
					.map((bot) => ({
						...bot,
						...(bot.template === "none" ? {} : { template: bot.template }),
					}));
				const response = await api("/bot/v1/bots/batch", {
					method: "POST",
					body: JSON.stringify({ bots }),
				});
				const result = (await response.json().catch(() => null)) as {
					hired?: HiredBot[];
					skipped?: { name: string; error: string }[];
				} | null;
				const first = result?.hired?.[0];
				if (first === undefined) {
					setError(result?.skipped?.[0]?.error ?? "Could not hire the team.");
					return;
				}
				onClose();
				await onHired(first);
			} catch (caught) {
				if (!(caught instanceof SignedOutError)) setError("Could not hire the team.");
			}
		});

	return (
		<div className="flex min-h-0 flex-col">
			<DialogBody>
				<div className="overflow-hidden rounded-2xl border border-border bg-card">
					{proposed.map((bot, index) => (
						<label key={bot.name} className={CHOICE}>
							<Checkbox
								checked={keep.has(index)}
								onCheckedChange={(checked) =>
									setKeep((current) => {
										const next = new Set(current);
										if (checked) next.add(index);
										else next.delete(index);
										return next;
									})
								}
							/>
							<span className="flex min-w-0 flex-1 flex-col py-1">
								<span className="text-sm">
									{bot.name} <span className="text-muted-foreground">· {bot.role}</span>
								</span>
								<span className="text-sm text-muted-foreground">{bot.why}</span>
							</span>
						</label>
					))}
				</div>
				{error ? <FieldError>{error}</FieldError> : null}
			</DialogBody>
			<DialogFooter>
				<Button type="button" variant="secondary" onClick={onClose}>
					Cancel
				</Button>
				<Button type="button" disabled={busy || keep.size === 0} onClick={hireTeam}>
					{keep.size === 1 ? "Hire 1 Bot" : `Hire ${keep.size} Bots`}
				</Button>
			</DialogFooter>
		</div>
	);
}

function BotStep({
	template,
	taken,
	onClose,
	onHired,
}: {
	template: BotTemplate | null;
	taken: readonly string[];
	onClose: () => void;
	onHired: (bot: HiredBot) => Promise<void>;
}) {
	const [name, setName] = useState(template === null ? "" : suggestName(template, taken));
	const [role, setRole] = useState(template?.role ?? "");
	const [persona, setPersona] = useState(template?.persona ?? "");
	const [skip, setSkip] = useState(0);
	const [error, setError] = useState<string | null>(null);
	const [busy, startBusy] = useTransition();

	const clash = taken.some((other) => other.toLowerCase() === name.trim().toLowerCase());

	const create = (event: SubmitEvent<HTMLFormElement>) => {
		event.preventDefault();
		if (clash) return;
		startBusy(async () => {
			setError(null);
			try {
				const response = await api("/bot/v1/bots", {
					method: "POST",
					body: JSON.stringify({
						name: name.trim(),
						role: role.trim(),
						persona: persona.trim(),
						...(template === null ? {} : { template: template.id }),
					}),
				});
				if (!response.ok) {
					setError(await errorMessage(response, "Could not create the Bot."));
					return;
				}
				const created = (await response.json()) as { bot: HiredBot };
				onClose();
				await onHired(created.bot);
			} catch (caught) {
				if (!(caught instanceof SignedOutError)) setError("Could not create the Bot.");
			}
		});
	};

	return (
		<form className="flex min-h-0 flex-col" onSubmit={create}>
			<DialogBody>
				<FieldGroup className="gap-4">
					<Field>
						<FieldLabel htmlFor="hire-name">Name</FieldLabel>
						<div className="flex gap-2">
							<Input
								id="hire-name"
								value={name}
								onChange={(event) => setName(event.target.value)}
								maxLength={40}
								required
								placeholder="Ava"
								aria-invalid={clash}
								autoFocus
							/>
							{template ? (
								<Button
									type="button"
									variant="secondary"
									size="icon"
									className="size-8 rounded-lg"
									aria-label="Suggest another name"
									title="Suggest another name"
									onClick={() => {
										const next = skip + 1;
										setSkip(next);
										setName(suggestName(template, taken, next));
									}}
								>
									<ShuffleIcon />
								</Button>
							) : null}
						</div>
						{clash ? <FieldError>{name.trim()} is already on the team.</FieldError> : null}
					</Field>
					<Field>
						<FieldLabel htmlFor="hire-role">Job</FieldLabel>
						<Input
							id="hire-role"
							value={role}
							onChange={(event) => setRole(event.target.value)}
							maxLength={120}
							required
							placeholder="Handles inbound sales follow-up"
						/>
					</Field>
					<Field>
						<FieldLabel htmlFor="hire-persona">How it should work</FieldLabel>
						<Textarea
							id="hire-persona"
							value={persona}
							onChange={(event) => setPersona(event.target.value)}
							rows={6}
							minLength={20}
							maxLength={4000}
							required
							placeholder="Warm and brief. Never promises a discount. Drafts come to me before anything is sent."
							onKeyDown={(event) => {
								if (event.key === "Enter" && (event.metaKey || event.ctrlKey))
									event.currentTarget.form?.requestSubmit();
							}}
						/>
						{persona.trim().length > 0 && persona.trim().length < 20 ? (
							<p className="m-0 text-sm text-muted-foreground">
								{20 - persona.trim().length} more characters: say how it should sound and what it
								must never do.
							</p>
						) : null}
					</Field>
					{error ? <FieldError>{error}</FieldError> : null}
				</FieldGroup>
			</DialogBody>
			<DialogFooter>
				<Button type="button" variant="secondary" onClick={onClose}>
					Cancel
				</Button>
				<Button type="submit" disabled={busy || clash}>
					Create Bot
				</Button>
			</DialogFooter>
		</form>
	);
}
