"use client";

import { CheckIcon, ChevronRightIcon, MinusIcon, XIcon } from "lucide-react";
import { Fragment, startTransition, useEffect, useState, useTransition } from "react";

import { api } from "./api";
import type { InputOption, InputRequest, InputResolution } from "./asks";

import { AnimatedCollapse } from "@/components/ui/animated-collapse";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FieldError } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

import { hasBrand } from "./brands";
import { requestFields } from "../../agent/lib/request-fields";
import { BusyLabel } from "./hire-dialog";
import { humanTool } from "./room-store";
import { allowSite } from "./work-sites";

const APPROVAL_OPTIONS: readonly InputOption[] = [
	{ id: "approve", label: "Approve", style: "primary" },
	{ id: "deny", label: "Deny" },
];

const RECOMMENDED = / \(Recommended\)$/;

const optionsFor = (request: InputRequest): readonly InputOption[] =>
	request.options !== undefined && request.options.length > 0
		? request.options.map((option) => ({
				...option,
				label: option.label.replace(RECOMMENDED, ""),
			}))
		: request.kind === "tool-approval"
			? APPROVAL_OPTIONS
			: [];

const isEmail = (request: InputRequest): boolean =>
	request.kind === "tool-approval" && /(^|__)send_email$/.test(request.action?.toolName ?? "");

/** A Bot asking a person to use its browser for a step only they can do. */
const isTakeover = (request: InputRequest): boolean =>
	request.kind === "tool-approval" &&
	/(^|__)request_takeover$/.test(request.action?.toolName ?? "");

const isBrowserAction = (request: InputRequest): boolean =>
	request.kind === "tool-approval" && /(^|__)page_confirm$/.test(request.action?.toolName ?? "");

/** `run_job` asks for sign-off with a question whose prompt names it. */
const isSignoff = (request: InputRequest): boolean =>
	request.kind === "question" && /needs your sign-off\./.test(request.prompt);

// An option with a `style` is an action such as Approve, so its question gets buttons, not choices.
const isSelection = (request: InputRequest): boolean =>
	request.kind === "question" &&
	!(request.options ?? []).some((option) => option.style !== undefined);

function asText(value: unknown): string {
	if (typeof value === "string") return value;
	if (Array.isArray(value))
		return value.filter((entry): entry is string => typeof entry === "string").join(", ");
	return "";
}

/** What a handled card was about, in a few words. */
function subject(request: InputRequest): string {
	const input = request.action?.input ?? {};
	if (isEmail(request)) return `Email to ${asText(input.to)}`;
	if (isTakeover(request)) return `Browser: ${asText(input.reason)}`;
	if (isSignoff(request)) {
		const [lead = ""] = request.prompt.split("\n");
		return lead.replace(/ needs your sign-off\.$/, "");
	}
	if (request.kind !== "tool-approval") return request.prompt;
	const tool = request.action?.toolName ?? "";
	const [prefix = ""] = tool.split("__");
	switch (tool.split("__").pop()) {
		case "page_confirm":
			return asText(input.action) || "Browser action";
		case "retire_bot":
			return `Retire ${asText(input.bot)}`;
		case "bash":
			return `Run ${asText(input.command)}`;
		case "read_file":
			return `Read ${asText(input.path)}`;
		case "write_file":
			return `Write ${asText(input.path)}`;
		case "edit_file":
			return `Edit ${asText(input.path)}`;
		default:
			break;
	}
	// A Bot's own tools carry a prefix too, so only a known connector app's name is shown.
	return tool.includes("__") && hasBrand(prefix)
		? `${prefix.charAt(0).toUpperCase()}${prefix.slice(1)}: ${humanTool(tool)}`
		: humanTool(tool || "this");
}

/** What became of an approved email, by what `send_email` recorded in the feed. */
const EMAIL_WORDS: Readonly<Record<string, string>> = {
	succeeded: "Sent",
	draft: "Drafted, not sent",
	failed: "Not sent",
	delivery_unknown: "May not have sent",
};

/** What the person decided, in a word or two. */
function outcome(
	request: InputRequest,
	resolution: InputResolution,
	emailState: string | undefined,
): string {
	const email = isEmail(request);
	const takeover = isTakeover(request);
	switch (resolution.outcome) {
		case "approved":
			if (takeover) return "Handed back";
			if (emailState === undefined) return "Approved";
			return EMAIL_WORDS[emailState] ?? "Approved";
		case "denied":
			return email ? "Discarded" : takeover ? "Skipped" : "Denied";
		case "ignored":
			return "No longer needed";
		default:
			break;
	}
	const chosen = optionsFor(request).find((option) => option.id === resolution.response?.optionId);
	if (chosen?.id === "approve") return "Approved";
	return chosen?.label ?? resolution.response?.text ?? "Answered";
}

function Field({ label, value }: { label: string; value: string }) {
	return (
		<div className="flex gap-2.5 border-t border-border px-3 py-1.5 text-sm">
			<span className="w-15 flex-none text-faint">{label}</span>
			<span className="min-w-0 wrap-anywhere text-muted-foreground">{value}</span>
		</div>
	);
}

function NotionPageName({ connector, page }: { connector: string; page: string }) {
	const [name, setName] = useState<string | null>(null);

	useEffect(() => {
		const lookUp = async () => {
			try {
				const response = await api("/bot/v1/connectors/page-title", {
					method: "POST",
					body: JSON.stringify({ connector, page }),
				});
				if (!response.ok) return setName(page);
				const body = (await response.json()) as { title: string | null };
				setName(body.title ?? page);
			} catch {
				setName(page);
			}
		};
		void lookUp();
	}, [connector, page]);

	return name ?? "Looking up…";
}

function RequestRows({ params, tool }: { params: object; tool?: string }) {
	const [connector = "", action] = tool?.split("__") ?? [];
	const page = action === "notion-update-page" && "page_id" in params ? asText(params.page_id) : "";
	const all = requestFields(params);
	// A website's own request names no tool, so its ids stay: they can be the only sign of what it changes.
	const readable = tool === undefined ? all : all.filter((field) => !field.isId);
	// A request made of ids alone must still show them, or there is nothing to approve.
	const fields = readable.length === 0 ? all : readable;
	if (fields.length === 0 && page === "") return null;
	return (
		<dl className="grid grid-cols-[6rem_minmax(0,1fr)] gap-x-3 gap-y-2 border-t border-border px-3 py-2.5 wrap-anywhere sm:grid-cols-[8rem_minmax(0,1fr)]">
			{page === "" ? null : (
				<>
					<dt className="text-muted-foreground">Page</dt>
					<dd>
						<NotionPageName connector={connector} page={page} />
					</dd>
				</>
			)}
			{fields.map(({ label, value, group, item }, index) => (
				<Fragment key={index}>
					{group === undefined || item === fields[index - 1]?.item ? null : (
						<dt className="col-span-2 pt-2 font-medium">{group}</dt>
					)}
					<dt className="text-muted-foreground">{label}</dt>
					<dd className="whitespace-pre-wrap">{value}</dd>
				</Fragment>
			))}
		</dl>
	);
}

/** The card's top line: what it is, and an amber dot while it needs you. */
function Head({ title, state }: { title: string; state: string }) {
	return (
		<div className="flex items-center gap-2 px-3 py-2 text-sm font-medium">
			{title}
			<span className="ml-auto flex items-center gap-1.5 text-sm font-normal text-muted-foreground before:size-1.5 before:rounded-full before:bg-warning before:content-[''] motion-safe:before:animate-ask-glow">
				{state}
			</span>
		</div>
	);
}

// The card's 16px corners are concentric with the buttons': their 6px radius plus FOOT's 10px inset.
// Whatever sits above FOOT ends in 10px of padding, so the buttons always have 20px above them.
const CARD = "my-2 w-full max-w-[440px] gap-0 self-start rounded-2xl py-0 text-sm";
const BODY =
	"max-h-[280px] overflow-y-auto border-t border-border px-3 py-2.5 text-sm whitespace-pre-wrap wrap-anywhere";
const LEAD = "block font-medium";
const FOOT = "flex flex-wrap justify-end gap-1.5 p-2.5";

/**
 * Something a Bot needs from you, shaped like the thing it is: an email ready to
 * send, a deliverable waiting for sign-off, or a plain question. Once answered,
 * it shrinks to one line: what it was, and what you decided.
 */
export function AskCard({
	request,
	resolution,
	emailState,
	answering,
	note,
	user,
	onNote,
	onAnswer,
	onOpenComputer,
}: {
	request: InputRequest;
	resolution: InputResolution | undefined;
	/** Undefined until the email the person approved was sent, drafted or refused. */
	emailState: string | undefined;
	answering: boolean;
	note: string;
	user: string;
	onNote: (value: string) => void;
	onAnswer: (optionId: string | undefined) => void;
	onOpenComputer: () => void;
}) {
	const selection = isSelection(request);
	const [allowing, startAllowing] = useTransition();
	const [allowError, setAllowError] = useState<string | null>(null);

	if (resolution !== undefined) {
		const chose = resolution.response?.optionId !== undefined;
		const typed = chose ? "" : (resolution.response?.text ?? "");
		const note = chose ? (resolution.response?.text ?? "") : "";
		const unsent = emailState !== undefined && emailState !== "succeeded";
		if (typed !== "") {
			return (
				<Card className={cn(CARD, "gap-0.5 rounded-[20px] px-4 py-2.5 wrap-anywhere")}>
					<span className="text-muted-foreground">{subject(request)}</span>
					{resolution.inThread ? null : typed}
				</Card>
			);
		}
		return (
			<Card
				className={cn(
					CARD,
					"rounded-[20px] px-4 py-2.5 wrap-anywhere",
					selection ? "gap-2" : "flex-row items-start gap-3",
				)}
			>
				<span className="flex min-w-0 flex-1 flex-col gap-0.5">
					{subject(request)}
					{note === "" ? null : <span className="text-muted-foreground">{note}</span>}
				</span>
				<span
					className={cn(
						"flex items-start gap-1.5 text-muted-foreground",
						selection ? "self-end" : "flex-none whitespace-nowrap",
					)}
				>
					{resolution.outcome === "ignored" || unsent ? (
						<MinusIcon className="mt-0.5 size-4 flex-none" />
					) : resolution.outcome === "approved" || resolution.outcome === "answered" ? (
						<CheckIcon className="mt-0.5 size-4 flex-none text-success" />
					) : (
						<XIcon className="mt-0.5 size-4 flex-none text-destructive" />
					)}
					{outcome(request, resolution, emailState)}
				</span>
			</Card>
		);
	}

	const options = optionsFor(request);
	const email = isEmail(request);
	const signoff = isSignoff(request);
	const input = request.action?.input ?? {};

	const site = isBrowserAction(request) ? asText(input.site) : "";
	const allowAndApprove = () =>
		startAllowing(async () => {
			const problem = await allowSite(site);
			startTransition(() => setAllowError(problem));
			if (problem === null) onAnswer("approve");
		});

	const label = (option: InputOption) =>
		email ? (option.id === "approve" ? "Send email" : "Discard") : option.label;
	const isPrimary = (option: InputOption) =>
		!selection && (option.style === "primary" || option.id === "approve");
	const primaryLast = [
		...options.filter((option) => !isPrimary(option)),
		...options.filter((option) => isPrimary(option)),
	];
	const typing = !signoff && note.trim() !== "";
	const sending = options.length === 0 || typing;
	const variantOf = (option: InputOption) =>
		isPrimary(option) ? "default" : option.style === "danger" ? "destructive" : "secondary";

	const foot = (
		<div className={cn(FOOT, selection && !sending && "justify-start px-3")}>
			{site === "" ? null : (
				<Button
					size="sm"
					className="h-auto min-h-7 w-full py-0.5 text-sm wrap-anywhere whitespace-normal sm:mr-auto sm:w-auto"
					variant="secondary"
					disabled={answering || allowing}
					aria-busy={allowing}
					onClick={allowAndApprove}
				>
					<BusyLabel busy={allowing}>Always allow on {site}</BusyLabel>
				</Button>
			)}
			{sending ? (
				<Button
					size="sm"
					className="text-sm"
					disabled={answering || note.trim() === ""}
					onClick={() => onAnswer(undefined)}
				>
					Send
				</Button>
			) : (
				primaryLast.map((option) => (
					<Button
						key={option.id}
						size="sm"
						className="h-auto min-h-7 max-w-full py-0.5 text-left text-sm whitespace-normal"
						variant={variantOf(option)}
						disabled={answering || allowing}
						onClick={() => onAnswer(option.id)}
					>
						{label(option)}
					</Button>
				))
			)}
		</div>
	);

	const noteBox =
		request.allowFreeform === true || options.length === 0 ? (
			<div className="px-3 pb-2.5">
				<Textarea
					rows={2}
					value={note}
					className="min-h-9 resize-y text-sm"
					placeholder={signoff ? "Add a note for the Bot (optional)" : "Type an answer"}
					onChange={(event) => onNote(event.target.value)}
				/>
			</div>
		) : null;

	if (email) {
		const cc = asText(input.cc);
		return (
			<Card className={CARD}>
				<Head title="New email" state="Ready to send" />
				<Field label="From" value={user || "you"} />
				<Field label="To" value={asText(input.to)} />
				{cc === "" ? null : <Field label="Cc" value={cc} />}
				<Field label="Subject" value={asText(input.subject)} />
				<div className={BODY}>{asText(input.body)}</div>
				{foot}
			</Card>
		);
	}

	if (isTakeover(request)) {
		const url = asText(input.url);
		const skip = options.find((option) => option.id !== "approve")?.id ?? "deny";
		return (
			<Card className={CARD}>
				<Head title="Take over the browser" state="Needs you" />
				<div className={BODY}>
					<span className={LEAD}>{asText(input.reason)}</span>
					{url === "" ? "" : `${url}\n`}
					Open the computer, take control, do this step in the browser, then hand it back. What you
					type goes straight to the page, never into the chat.
				</div>
				<div className={FOOT}>
					<Button
						size="sm"
						className="text-sm"
						variant="secondary"
						disabled={answering}
						onClick={() => onAnswer(skip)}
					>
						Skip
					</Button>
					<Button size="sm" className="text-sm" disabled={answering} onClick={onOpenComputer}>
						Open computer
					</Button>
				</div>
			</Card>
		);
	}

	if (isBrowserAction(request)) {
		const flagged = Array.isArray(input.flagged)
			? input.flagged.filter((entry): entry is string => typeof entry === "string")
			: [];
		return (
			<>
				<Card className={CARD}>
					<Head title="Browser action" state="Needs you" />
					<div className={BODY}>
						<span className={LEAD}>{asText(input.action)}</span>
						<span className="text-muted-foreground">
							{site === ""
								? "This could send something from your account, so it waits for you."
								: "You have not let Bots work on this site. If you do, only sending, paying, sharing, deleting and similar steps will ask."}
						</span>
					</div>
					{input.params !== null && typeof input.params === "object" ? (
						<RequestRows params={input.params} />
					) : null}
					{flagged.length === 0 ? null : (
						<details className="group border-t border-border px-3 pt-1.5 pb-2.5 text-muted-foreground">
							<summary className="flex cursor-pointer list-none items-center gap-1.5 [&::-webkit-details-marker]:hidden">
								<ChevronRightIcon className="size-3.5 transition-transform group-open:rotate-90" />
								Details
							</summary>
							<ul className="flex flex-col gap-0.5 pt-1 pl-5 wrap-anywhere">
								{flagged.map((line) => (
									<li key={line}>{line}</li>
								))}
							</ul>
						</details>
					)}
					{foot}
				</Card>
				<AnimatedCollapse>
					{allowError === null ? null : <FieldError className="mb-2 px-3">{allowError}</FieldError>}
				</AnimatedCollapse>
			</>
		);
	}

	if (signoff) {
		const [lead = "", ...rest] = request.prompt.split("\n");
		return (
			<Card className={CARD}>
				<Head title="Sign-off" state="Ready for review" />
				<div className={BODY}>
					<span className={LEAD}>{lead}</span>
					{rest.join("\n").trim()}
				</div>
				{noteBox}
				{foot}
			</Card>
		);
	}

	const title =
		request.kind === "tool-approval"
			? `${humanTool(request.action?.toolName ?? "this")}?`
			: request.kind === "session-limit"
				? "Limit reached"
				: "Question";

	return (
		<Card className={CARD}>
			<Head title={title} state="Needs you" />
			<div className={BODY}>{request.prompt}</div>
			{request.kind === "tool-approval" ? (
				<RequestRows params={input} tool={request.action?.toolName} />
			) : null}
			{noteBox}
			{foot}
		</Card>
	);
}
