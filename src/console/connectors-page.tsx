"use client";

import type { Field as FieldPrimitive } from "@base-ui/react/field";
import { Form } from "@base-ui/react/form";
import {
	BrainIcon,
	ChevronDownIcon,
	ClockIcon,
	GlobeIcon,
	LogOutIcon,
	type LucideIcon,
	MailIcon,
	PencilIcon,
	PlugIcon,
	TerminalIcon,
	TriangleAlertIcon,
} from "lucide-react";
import {
	type FormEvent,
	type ReactNode,
	useCallback,
	useEffect,
	useEffectEvent,
	useId,
	useRef,
	useState,
} from "react";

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
import { Field, FieldError, FieldLabel, requireText } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

import { BrandMark } from "./brands";

import {
	guessedReads,
	toolEffect,
	type CatalogEntry,
	type ConnectorGate,
	type ConnectorKeyKind,
} from "../../agent/lib/catalog";

import { api, errorMessage, isRecord, SignedOutError } from "./api";
import { Faint, PageBody, PageError, PageFrame, PageSection } from "./usage-page";

interface ConnectorRow {
	readonly id: string;
	readonly name: string;
	readonly label: string;
	readonly catalog: string | null;
	readonly url: string;
	readonly description: string;
	readonly enabled: boolean;
	readonly gate: ConnectorGate;
	readonly auth: {
		readonly kind: ConnectorKeyKind;
		readonly header?: string;
		readonly connected?: boolean;
		readonly connectedAt?: string | null;
		readonly issuer?: string;
		readonly connector?: string;
	};
	readonly check: {
		readonly ok: boolean;
		readonly at: string;
		readonly tools: readonly string[];
		readonly error: string | null;
	};
	readonly policy?: Readonly<Record<string, "read" | "write">>;
	/** Tools whose read/write a person set here; the rest are guesses from the name. */
	readonly reviewed?: readonly string[];
	readonly disabledTools?: readonly string[];
	readonly createdAt: string;
	readonly createdBy: string;
}

/** What every Bot has without connecting anything. */
const BUILT_IN: readonly { icon: LucideIcon; title: string; detail: string }[] = [
	{ icon: GlobeIcon, title: "Browser", detail: "Signs in and works inside the web apps you use" },
	{ icon: TerminalIcon, title: "Computer", detail: "A shell and files on its own machine" },
	{ icon: MailIcon, title: "Email", detail: "Drafts freely, sends only after you approve" },
	{ icon: BrainIcon, title: "Memory", detail: "Remembers how you and your team like things done" },
	{ icon: ClockIcon, title: "Routines", detail: "Starts work on a schedule, without a prompt" },
];

const GATE_LABEL: Readonly<Record<ConnectorGate, string>> = {
	none: "Never",
	writes: "Before a Bot changes anything",
	all: "Before each tool's first use in a job",
};

const GATE_ITEMS = (Object.keys(GATE_LABEL) as ConnectorGate[]).map((value) => ({
	value,
	label: GATE_LABEL[value],
}));

const KEY_LABEL: Readonly<Record<ConnectorKeyKind, string>> = {
	none: "No key needed",
	bearer: "Bearer key",
	header: "Key in a header",
	oauth: "Signed in",
	connect: "Signed in through Vercel Connect",
};

const host = (url: string) => {
	try {
		return new URL(url).host;
	} catch {
		return url;
	}
};

const when = (at: string) =>
	new Date(at).toLocaleString(undefined, {
		month: "short",
		day: "numeric",
		hour: "numeric",
		minute: "2-digit",
	});

/** `create_pull_request` reads as "Create pull request". */
const humanTool = (tool: string) => {
	const bare = tool.split("__").pop() ?? tool;
	const words = bare
		.replace(/([a-z])([A-Z])/g, "$1 $2")
		.replace(/[_-]+/g, " ")
		.trim()
		.toLowerCase();
	return words.charAt(0).toUpperCase() + words.slice(1);
};

/** The connector's app icon: its brand, its site's icon, or its initial (see `brands.tsx`). */
function Mark({
	label,
	brand,
	url,
	size = 44,
}: {
	label: string;
	brand?: string | null;
	url?: string | null;
	size?: number;
}) {
	return <BrandMark brand={brand} label={label} url={url} size={size} />;
}

function Toggle({
	checked,
	disabled,
	onChange,
	label,
}: {
	checked: boolean;
	disabled?: boolean;
	onChange: (next: boolean) => void;
	label: string;
}) {
	return (
		<Switch
			checked={checked}
			disabled={disabled}
			aria-label={label}
			title={label}
			onCheckedChange={(next) => onChange(next)}
		/>
	);
}

/** "Ask me first": when a person is asked before a Bot uses the connector. */
function GateSelect({
	value,
	disabled,
	onChange,
	className,
	align,
}: {
	value: ConnectorGate;
	disabled?: boolean;
	onChange: (next: ConnectorGate) => void;
	className?: string;
	align?: "start" | "end";
}) {
	return (
		<Select
			items={GATE_ITEMS}
			value={value}
			disabled={disabled}
			onValueChange={(next) => next !== null && onChange(next as ConnectorGate)}
		>
			<SelectTrigger className={cn("min-w-0", className)}>
				<SelectValue />
			</SelectTrigger>
			<SelectContent align={align}>
				{GATE_ITEMS.map((item) => (
					<SelectItem key={item.value} value={item.value}>
						{item.label}
					</SelectItem>
				))}
			</SelectContent>
		</Select>
	);
}

/** A connector's state, as a pill. */
function Status({ tone, children }: { tone: "ok" | "bad" | "off"; children: ReactNode }) {
	return (
		<span
			className={cn(
				"flex-none rounded-full px-2.5 py-1 text-sm font-medium",
				tone === "ok"
					? "bg-success/12 text-success"
					: tone === "bad"
						? "bg-destructive/12 text-destructive"
						: "bg-secondary text-faint",
			)}
		>
			{children}
		</span>
	);
}

/** A list of settings rows. */
function List({ className, children }: { className?: string; children: ReactNode }) {
	return (
		<div className={cn("flex flex-col divide-y divide-border border-b border-border", className)}>
			{children}
		</div>
	);
}

const rowCls = "flex min-h-12 w-full items-center gap-3 px-1.5 py-4 text-left text-sm";
const rowBtnCls = cn(
	rowCls,
	"relative isolate cursor-pointer before:absolute before:inset-y-0 before:-inset-x-1.5 before:-z-10 before:rounded-lg focus-visible:outline-none focus-visible:before:ring-2 focus-visible:before:ring-ring text-foreground hover:before:bg-accent disabled:cursor-default disabled:opacity-60",
);

function Row({ className, children }: { className?: string; children: ReactNode }) {
	return <div className={cn(rowCls, className)}>{children}</div>;
}

/** A row's words: a title line and a quieter line under it. */
function RowMain({ title, children }: { title?: ReactNode; children?: ReactNode }) {
	return (
		<span className="flex min-w-0 flex-1 flex-col gap-0.5">
			{title ? <b className="font-medium">{title}</b> : null}
			{children ? (
				<span className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{children}</span>
			) : null}
		</span>
	);
}

function Code({ children }: { children: ReactNode }) {
	return <code className="font-mono text-sm text-faint">{children}</code>;
}

const linkCls = "text-sm text-muted-foreground no-underline hover:text-foreground";

/** A connector as a row: its icon, name, a line about it, a quiet detail, and what to do. */
function ConnectorRow({
	mark,
	title,
	line,
	detail,
	aside,
	onClick,
	off,
}: {
	mark: ReactNode;
	title: string;
	line: ReactNode;
	detail?: ReactNode;
	aside: ReactNode;
	onClick?: () => void;
	off?: boolean;
}) {
	const body = (
		<>
			{mark}
			<span className="flex min-w-0 flex-1 flex-col gap-0.5">
				<b className="text-sm font-medium">{title}</b>
				<span className="text-sm text-muted-foreground">{line}</span>
				{detail ? <span className="text-sm text-faint">{detail}</span> : null}
			</span>
			<span className="flex-none">{aside}</span>
		</>
	);
	const look = cn(
		"flex w-full items-center gap-4 px-1.5 py-4 text-left text-sm",
		off && "opacity-60",
	);
	return (
		<li className="border-t border-border first:border-t-0">
			{onClick === undefined ? (
				<div className={look}>{body}</div>
			) : (
				<button
					type="button"
					className={cn(
						look,
						"relative isolate cursor-pointer before:absolute before:inset-y-0 before:-inset-x-1.5 before:-z-10 before:rounded-lg focus-visible:outline-none focus-visible:before:ring-2 focus-visible:before:ring-ring hover:before:bg-accent",
					)}
					onClick={onClick}
				>
					{body}
				</button>
			)}
		</li>
	);
}

/** Connectors that sign in rather than take a key: through the server's own OAuth, or Vercel Connect. */
const signsIn = (connector: ConnectorRow) =>
	connector.auth.kind === "oauth" || connector.auth.kind === "connect";
const needsConnect = (connector: ConnectorRow) =>
	signsIn(connector) && connector.auth.connected !== true;

function statusOf(connector: ConnectorRow): {
	readonly text: string;
	readonly tone: "ok" | "bad" | "off";
} {
	if (!connector.enabled) return { text: "Off", tone: "off" };
	if (needsConnect(connector)) return { text: "Needs sign-in", tone: "bad" };
	if (!connector.check.ok) return { text: "Not reachable", tone: "bad" };
	return { text: "Connected", tone: "ok" };
}

/** Starts the server's own sign-in and sends the browser there; the server sends it back to the connector's page. */
async function signIn(connectorId: string): Promise<string | null> {
	const response = await api(`/bot/v1/connectors/${encodeURIComponent(connectorId)}/oauth/start`, {
		method: "POST",
	});
	const body: unknown = await response.json().catch(() => null);
	if (!response.ok || !isRecord(body) || typeof body.url !== "string")
		return await errorMessage(response, "Could not start the sign-in.");
	window.location.assign(body.url);
	return null;
}

/** What is being added: a catalog entry that needs a key, or a custom MCP server. */
type Adding = { kind: "catalog"; entry: CatalogEntry } | { kind: "custom" } | null;

/**
 * Connectors, as a page: what is connected, what can be, and one screen per
 * connector with its account, its tools one by one, when a person is asked,
 * and the facts about it. Connect a service once and every Bot can use it.
 */
export function ConnectorsPage({
	initialId,
	onClose,
}: {
	initialId: string | null;
	onClose: () => void;
}) {
	const [selectedId, setSelectedId] = useState(initialId);
	const [connectors, setConnectors] = useState<readonly ConnectorRow[] | null>(null);
	const [catalog, setCatalog] = useState<readonly CatalogEntry[]>([]);
	const [connectAvailable, setConnectAvailable] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [busy, setBusy] = useState<string | null>(null);
	const [adding, setAdding] = useState<Adding>(null);

	const load = useCallback(async () => {
		try {
			const response = await api("/bot/v1/connectors");
			const body: unknown = await response.json().catch(() => null);
			if (response.ok && isRecord(body) && Array.isArray(body.connectors)) {
				setConnectors(body.connectors as ConnectorRow[]);
				if (Array.isArray(body.catalog)) setCatalog(body.catalog as CatalogEntry[]);
				setConnectAvailable(body.connectAvailable === true);
				setError(null);
			} else setError("Could not load connectors.");
		} catch (caught) {
			if (!(caught instanceof SignedOutError)) setError("Could not load connectors.");
		}
	}, []);

	useEffect(() => {
		void load();
	}, [load]);

	const select = useCallback((id: string | null) => {
		setSelectedId(id);
		window.history.replaceState(
			null,
			"",
			id === null ? "#connectors" : `#connectors/${encodeURIComponent(id)}`,
		);
	}, []);

	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (event.key !== "Escape" || adding !== null) return;
			if (selectedId !== null) select(null);
			else onClose();
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [adding, onClose, select, selectedId]);

	/** Runs one change, shows its error if any, and refreshes. */
	const act = async (
		id: string,
		request: () => Promise<Response>,
		fallback: string,
	): Promise<boolean> => {
		setBusy(id);
		setError(null);
		try {
			const response = await request();
			if (!response.ok) {
				setError(await errorMessage(response, fallback));
				return false;
			}
			await load();
			return true;
		} catch (caught) {
			if (!(caught instanceof SignedOutError)) setError(fallback);
			return false;
		} finally {
			setBusy(null);
		}
	};

	const patch = (connector: ConnectorRow, body: Record<string, unknown>) =>
		act(
			connector.id,
			() =>
				api(`/bot/v1/connectors/${encodeURIComponent(connector.id)}`, {
					method: "PATCH",
					body: JSON.stringify(body),
				}),
			"Could not change the connector.",
		);

	const closeAdding = () => setAdding(null);
	const addConnector = async (body: Record<string, unknown>) => {
		const added = await act(
			"add",
			() => api("/bot/v1/connectors", { method: "POST", body: JSON.stringify(body) }),
			"Could not connect it.",
		);
		if (added) closeAdding();
	};

	const connect = async (entry: CatalogEntry) => {
		if (entry.key.kind === "none") {
			void act(
				entry.id,
				() =>
					api("/bot/v1/connectors", {
						method: "POST",
						body: JSON.stringify({ catalog: entry.id }),
					}),
				`Could not connect ${entry.label}.`,
			);
		} else if (entry.key.kind === "oauth") {
			setBusy(entry.id);
			setError(null);
			try {
				const response = await api("/bot/v1/connectors", {
					method: "POST",
					body: JSON.stringify({ catalog: entry.id }),
				});
				const body: unknown = await response.json().catch(() => null);
				const id =
					response.ok &&
					isRecord(body) &&
					isRecord(body.connector) &&
					typeof body.connector.id === "string"
						? body.connector.id
						: null;
				if (id === null) {
					setError(await errorMessage(response, `Could not add ${entry.label}.`));
					return;
				}
				const failed = await signIn(id);
				if (failed !== null) {
					setError(failed);
					await load();
				}
			} catch (caught) {
				if (!(caught instanceof SignedOutError)) setError(`Could not connect ${entry.label}.`);
			} finally {
				setBusy(null);
			}
		} else setAdding({ kind: "catalog", entry });
	};

	const selected = connectors?.find((connector) => connector.id === selectedId) ?? null;
	const available = catalog.filter(
		(entry) => !connectors?.some((connector) => connector.catalog === entry.id),
	);

	const startConnect = useEffectEvent((entry: CatalogEntry) => void connect(entry));
	const wanted = useRef(initialId?.startsWith("add/") ? initialId.slice(4) : null);
	useEffect(() => {
		if (wanted.current === null || connectors === null) return;
		const entry = catalog.find(
			(candidate) =>
				candidate.id === wanted.current &&
				!connectors.some((connector) => connector.catalog === candidate.id),
		);
		wanted.current = null;
		window.history.replaceState(null, "", "#connectors");
		if (entry !== undefined) startConnect(entry);
	}, [connectors, catalog]);

	return (
		<PageFrame
			title={selected === null ? "Connectors" : selected.label}
			label="Connectors"
			onClose={onClose}
			onBack={selected === null ? undefined : () => select(null)}
			backLabel="Back to connectors"
		>
			{error ? <PageError>{error}</PageError> : null}

			{connectors === null ? null : selected !== null ? (
				<ConnectorDetail
					connector={selected}
					catalog={catalog.find((entry) => entry.id === selected.catalog) ?? null}
					busy={busy === selected.id}
					onPatch={(body) => patch(selected, body)}
					onConfirmReads={(tools) =>
						act(
							selected.id,
							() =>
								api(`/bot/v1/connectors/${encodeURIComponent(selected.id)}/reviewed-reads`, {
									method: "POST",
									body: JSON.stringify({ tools }),
								}),
							"Could not confirm those reads.",
						)
					}
					onCheck={() =>
						act(
							selected.id,
							() =>
								api(`/bot/v1/connectors/${encodeURIComponent(selected.id)}/check`, {
									method: "POST",
								}),
							"Could not reach it.",
						)
					}
					onKey={(body) =>
						act(
							selected.id,
							() =>
								api(`/bot/v1/connectors/${encodeURIComponent(selected.id)}/key`, {
									method: "POST",
									body: JSON.stringify(body),
								}),
							"The server did not accept that key.",
						)
					}
					onSignIn={async () => {
						setBusy(selected.id);
						const failed = await signIn(selected.id).catch(() => "Could not start the sign-in.");
						if (failed !== null) {
							setError(failed);
							setBusy(null);
						}
					}}
					onDisconnect={() =>
						act(
							selected.id,
							() =>
								api(`/bot/v1/connectors/${encodeURIComponent(selected.id)}/oauth/disconnect`, {
									method: "POST",
								}),
							"Could not disconnect it.",
						)
					}
					onRemove={async () => {
						const removed = await act(
							selected.id,
							() =>
								api(`/bot/v1/connectors/${encodeURIComponent(selected.id)}`, { method: "DELETE" }),
							"Could not remove it.",
						);
						if (removed) select(null);
					}}
				/>
			) : (
				<PageBody>
					<p className="m-0 px-1.5 text-sm text-muted-foreground">
						Connect a service once and every Bot can use it. Keys are never shown to a Bot.
					</p>

					{connectors.length > 0 && (
						<PageSection title="Connected">
							<ul className="m-0 list-none border-b border-border p-0">
								{connectors.map((connector) => {
									const status = statusOf(connector);
									const on = connector.check.tools.length - (connector.disabledTools?.length ?? 0);
									return (
										<ConnectorRow
											key={connector.id}
											off={!connector.enabled}
											onClick={() => select(connector.id)}
											mark={
												<Mark
													label={connector.label}
													brand={connector.catalog}
													url={connector.catalog === null ? connector.url : null}
												/>
											}
											title={connector.label}
											line={
												connector.catalog === null
													? host(connector.url)
													: (catalog.find((entry) => entry.id === connector.catalog)?.detail ??
														"Built in")
											}
											detail={
												<>
													{needsConnect(connector)
														? "Sign in to finish setting it up"
														: connector.check.ok
															? `${on} of ${connector.check.tools.length} tools on`
															: (connector.check.error ?? "Not reachable")}
													{" · asks "}
													{GATE_LABEL[connector.gate].toLowerCase()}
													{guessedReads(connector).length > 0
														? ` · ${guessedReads(connector).length} to confirm for HQ`
														: ""}
												</>
											}
											aside={<Status tone={status.tone}>{status.text}</Status>}
										/>
									);
								})}
							</ul>
						</PageSection>
					)}

					<PageSection title="Available">
						<ul className="m-0 list-none border-b border-border p-0">
							{available.map((entry) => (
								<ConnectorRow
									key={entry.id}
									mark={<Mark label={entry.label} brand={entry.id} />}
									title={entry.label}
									line={entry.detail}
									aside={
										<Button disabled={busy === entry.id} onClick={() => void connect(entry)}>
											{busy === entry.id
												? "Connecting…"
												: entry.key.kind === "oauth"
													? "Connect"
													: "Add"}
										</Button>
									}
								/>
							))}
							<ConnectorRow
								mark={
									<span className="flex size-11 items-center justify-center rounded-full bg-secondary text-muted-foreground">
										<PlugIcon className="size-5" />
									</span>
								}
								title="Custom MCP server"
								line="Any server that speaks MCP over https"
								aside={
									<Button variant="secondary" onClick={() => setAdding({ kind: "custom" })}>
										Add
									</Button>
								}
							/>
						</ul>
					</PageSection>

					<PageSection title="Built in">
						<List>
							{BUILT_IN.map((item) => (
								<Row key={item.title}>
									<item.icon className="size-4 flex-none text-muted-foreground" />
									<RowMain title={item.title}>{item.detail}</RowMain>
									<Status tone="ok">Always on</Status>
								</Row>
							))}
						</List>
					</PageSection>
				</PageBody>
			)}

			<Dialog open={adding !== null} onOpenChange={(open) => (open ? undefined : closeAdding())}>
				<DialogContent>
					{adding ? (
						<AddForm
							adding={adding}
							connectAvailable={connectAvailable}
							busy={busy === "add"}
							error={error}
							onCancel={closeAdding}
							onSubmit={addConnector}
						/>
					) : null}
				</DialogContent>
			</Dialog>
		</PageFrame>
	);
}

function ConnectorDetail({
	connector,
	catalog,
	busy,
	onPatch,
	onConfirmReads,
	onCheck,
	onKey,
	onSignIn,
	onDisconnect,
	onRemove,
}: {
	connector: ConnectorRow;
	catalog: CatalogEntry | null;
	busy: boolean;
	onPatch: (body: Record<string, unknown>) => Promise<boolean>;
	/** Marks the chosen guessed reads reviewed, in one operator action. */
	onConfirmReads: (tools: readonly string[]) => Promise<boolean>;
	onCheck: () => Promise<boolean>;
	onKey: (body: Record<string, unknown>) => Promise<boolean>;
	onSignIn: () => Promise<void>;
	onDisconnect: () => Promise<boolean>;
	onRemove: () => Promise<void>;
}) {
	const [toolsOpen, setToolsOpen] = useState(false);
	const [replacing, setReplacing] = useState(false);
	const [secret, setSecret] = useState("");
	const [confirmRemove, setConfirmRemove] = useState(false);
	/** The guessed reads ticked for confirmation while the review is open; null when it is closed. */
	const [picked, setPicked] = useState<ReadonlySet<string> | null>(null);
	const guessed = guessedReads(connector).sort((left, right) =>
		humanTool(left).localeCompare(humanTool(right)),
	);
	const status = statusOf(connector);
	const disabled = new Set(connector.disabledTools ?? []);
	const tools = [...connector.check.tools].sort((left, right) =>
		humanTool(left).localeCompare(humanTool(right)),
	);
	const on = tools.length - disabled.size;
	const source = catalog?.keyUrl ?? connector.url;

	return (
		<PageBody>
			<div className="flex flex-wrap items-center gap-4 px-1.5">
				<Mark
					label={connector.label}
					brand={connector.catalog}
					url={connector.catalog === null ? connector.url : null}
					size={56}
				/>
				<div className="flex min-w-40 flex-1 flex-col gap-0.5">
					<div className="flex flex-wrap items-center gap-2">
						<h2 className="m-0 text-lg font-medium">{connector.label}</h2>
						<Status tone={status.tone}>{status.text}</Status>
					</div>
					<a
						className={cn(linkCls, "text-sm")}
						href={source}
						target="_blank"
						rel="noopener noreferrer"
					>
						{catalog === null ? host(connector.url) : "View source"} ↗
					</a>
				</div>
				<div className="flex flex-wrap gap-2">
					<Button
						variant="secondary"
						className="rounded-full px-3.5"
						disabled={busy}
						onClick={() => void onCheck()}
					>
						{busy ? "Checking…" : "Check"}
					</Button>
					{confirmRemove ? (
						<>
							<Button
								variant="destructive"
								className="rounded-full px-3.5"
								disabled={busy}
								onClick={() => void onRemove()}
							>
								Really uninstall
							</Button>
							<Button
								variant="secondary"
								className="rounded-full px-3.5"
								onClick={() => setConfirmRemove(false)}
							>
								Keep
							</Button>
						</>
					) : (
						<Button
							variant="secondary"
							className="rounded-full px-3.5"
							disabled={busy}
							onClick={() => setConfirmRemove(true)}
						>
							Uninstall
						</Button>
					)}
				</div>
			</div>
			<p className="m-0 -mt-3 px-1.5 text-sm text-muted-foreground">
				{catalog?.detail ?? connector.description}
			</p>

			<PageSection title="Account">
				<List>
					<Row>
						<RowMain
							title={
								signsIn(connector)
									? connector.auth.connected
										? `Signed in${connector.auth.connectedAt ? ` ${when(connector.auth.connectedAt)}` : ""}`
										: "Not signed in yet"
									: connector.auth.kind === "none"
										? "No key needed"
										: `${KEY_LABEL[connector.auth.kind]}${connector.auth.header ? ` · ${connector.auth.header}` : ""}`
							}
						>
							{connector.auth.kind === "connect" && !connector.auth.connected
								? `Signing in happens through Vercel Connect (${connector.auth.connector ?? "its connector"}), for the whole workspace; no key to paste, and none is kept here.`
								: connector.auth.kind === "oauth" && !connector.auth.connected
									? `Signing in happens on ${connector.auth.issuer ? host(connector.auth.issuer) : "the server"}; no key to paste.`
									: connector.check.ok
										? `Reached ${when(connector.check.at)}`
										: (connector.check.error ?? "Could not be reached")}
						</RowMain>
						{signsIn(connector) ? (
							<Button disabled={busy} onClick={() => void onSignIn()}>
								{connector.auth.connected ? "Sign in again" : "Connect"}
							</Button>
						) : null}
					</Row>
					{signsIn(connector) && connector.auth.connected ? (
						<button
							type="button"
							className={rowBtnCls}
							disabled={busy}
							onClick={() => void onDisconnect()}
						>
							<LogOutIcon className="size-3.5 flex-none text-muted-foreground" />
							<RowMain>
								Disconnect this account. The connector stays; sign in again any time.
							</RowMain>
						</button>
					) : null}
					{connector.auth.kind === "none" || signsIn(connector) ? null : replacing ? (
						<form
							className={cn(rowCls, "gap-2")}
							onSubmit={async (event) => {
								event.preventDefault();
								const ok = await onKey({ secret });
								if (ok) {
									setReplacing(false);
									setSecret("");
								}
							}}
						>
							<Input
								className="min-w-0 flex-1"
								type="password"
								value={secret}
								onChange={(event) => setSecret(event.target.value)}
								placeholder="Paste the new key"
								autoComplete="off"
								autoFocus
								required
							/>
							<Button type="button" variant="secondary" onClick={() => setReplacing(false)}>
								Cancel
							</Button>
							<Button type="submit" disabled={busy || secret.trim() === ""}>
								{busy ? "Checking…" : "Replace"}
							</Button>
						</form>
					) : (
						<button type="button" className={rowBtnCls} onClick={() => setReplacing(true)}>
							<PencilIcon className="size-3.5 flex-none text-muted-foreground" />
							<RowMain>Replace the key</RowMain>
							{catalog?.keyUrl ? (
								<a
									className={linkCls}
									href={catalog.keyUrl}
									target="_blank"
									rel="noopener noreferrer"
									onClick={(event) => event.stopPropagation()}
								>
									Get one ↗
								</a>
							) : null}
						</button>
					)}
				</List>
			</PageSection>

			{guessed.length > 0 ? (
				<PageSection title="Reads to confirm">
					<List>
						<Row>
							<TriangleAlertIcon className="size-3.5 flex-none text-warning" />
							<RowMain
								title={
									<>
										{guessed.length === 1
											? "1 tool guessed as a read needs"
											: `${guessed.length} tools guessed as reads need`}{" "}
										your confirmation before HQ can use
										{guessed.length === 1 ? " it" : " them"}
									</>
								}
							>
								HQ never asks before it acts, so it only uses reads a person stands behind. Bots
								keep using them meanwhile. Confirm only what you know does nothing but look;
								anything that changes something stays a change.
							</RowMain>
							{picked === null ? (
								<Button
									variant="secondary"
									disabled={busy}
									onClick={() => setPicked(new Set(guessed))}
								>
									Review
								</Button>
							) : null}
						</Row>
						{picked ? (
							<>
								{guessed.map((tool) => (
									<label key={tool} className={cn(rowCls, "cursor-pointer")}>
										<Checkbox
											checked={picked.has(tool)}
											disabled={busy}
											onCheckedChange={(checked) => {
												const next = new Set(picked);
												if (checked) next.add(tool);
												else next.delete(tool);
												setPicked(next);
											}}
										/>
										<RowMain title={humanTool(tool)}>
											<Code>{tool}</Code>
										</RowMain>
									</label>
								))}
								<Row className="flex-wrap gap-2">
									<RowMain>
										{picked.size} of {guessed.length} selected
									</RowMain>
									<Button
										variant="secondary"
										disabled={busy}
										onClick={() =>
											setPicked(picked.size === guessed.length ? new Set() : new Set(guessed))
										}
									>
										{picked.size === guessed.length ? "Select none" : "Select all"}
									</Button>
									<Button variant="secondary" disabled={busy} onClick={() => setPicked(null)}>
										Cancel
									</Button>
									<Button
										disabled={busy || picked.size === 0}
										onClick={async () => {
											if (await onConfirmReads(guessed.filter((tool) => picked.has(tool))))
												setPicked(null);
										}}
									>
										{busy ? "Confirming…" : `Confirm ${picked.size} as reads`}
									</Button>
								</Row>
							</>
						) : null}
					</List>
				</PageSection>
			) : null}

			<PageSection title="Tools">
				<List>
					<button
						type="button"
						className={rowBtnCls}
						aria-expanded={toolsOpen}
						onClick={() => setToolsOpen((value) => !value)}
					>
						<RowMain
							title={tools.length === 0 ? "No tools listed" : `${on} of ${tools.length} enabled`}
						>
							Switch off what Bots should never touch. &quot;Changes&quot; marks what the gate asks
							about.
						</RowMain>
						<ChevronDownIcon
							className={cn(
								"size-4 flex-none text-muted-foreground transition-transform",
								toolsOpen && "rotate-180",
							)}
						/>
					</button>
					{toolsOpen
						? tools.map((tool) => {
								const { effect, reviewed } = toolEffect(connector, tool);
								const enabled = !disabled.has(tool);
								return (
									<Row key={tool}>
										<span className={cn("flex min-w-0 flex-1", !enabled && "opacity-50")}>
											<RowMain title={humanTool(tool)}>
												<Code>{tool}</Code>
											</RowMain>
										</span>
										<button
											type="button"
											className={cn(
												"flex-none cursor-pointer rounded-full border px-2 py-0.5 text-sm hover:bg-accent disabled:cursor-default disabled:opacity-60",
												effect === "write"
													? "border-warning/40 text-warning"
													: "border-input text-muted-foreground",
											)}
											title={
												effect === "write"
													? "Counted as a change: the gate may ask first. Click if it only reads."
													: reviewed
														? "Counted as a read: never asks, and HQ may use it. Click if it changes something."
														: "Guessed to read from its name: Bots use it without asking, HQ does not until you confirm. Click to confirm it only reads."
											}
											disabled={busy}
											// Confirming a guessed read records it as reviewed; otherwise the click flips it.
											onClick={() =>
												void onPatch({
													policy: { [tool]: effect === "write" || !reviewed ? "read" : "write" },
												})
											}
										>
											{effect === "write" ? "changes" : reviewed ? "reads" : "reads?"}
										</button>
										<Toggle
											checked={enabled}
											disabled={busy}
											label={`${humanTool(tool)} enabled`}
											onChange={(next) => void onPatch({ tools: { [tool]: next } })}
										/>
									</Row>
								);
							})
						: null}
				</List>
			</PageSection>

			<PageSection title="Access">
				<List>
					<Row>
						<RowMain title="On for every Bot">
							Off keeps the key and the settings, but no Bot can use it.
						</RowMain>
						<Toggle
							checked={connector.enabled}
							disabled={busy}
							label="Enabled for Bots"
							onChange={(next) => void onPatch({ enabled: next })}
						/>
					</Row>
					<Row>
						<RowMain title="Ask me first">
							When a person is asked before a Bot uses it. HQ only ever reads.
						</RowMain>
						<GateSelect
							className="max-w-[46%]"
							align="end"
							value={connector.gate}
							disabled={busy}
							onChange={(gate) => void onPatch({ gate })}
						/>
					</Row>
				</List>
			</PageSection>

			<PageSection title="Information">
				<List>
					{(
						[
							["Address", host(connector.url)],
							["Source", connector.catalog === null ? "Custom MCP server" : "Built in"],
							[
								"Called as",
								<code key="code" className="font-mono text-sm">
									{connector.name}__…
								</code>,
							],
							["Added", `${when(connector.createdAt)} by ${connector.createdBy}`],
							["Last checked", when(connector.check.at)],
						] as const
					).map(([name, value]) => (
						<Row key={name} className="justify-between">
							<span className="text-muted-foreground">{name}</span>
							<b className="text-right font-medium [overflow-wrap:anywhere]">{value}</b>
						</Row>
					))}
				</List>
			</PageSection>
		</PageBody>
	);
}

function AddForm({
	adding,
	connectAvailable,
	busy,
	error,
	onCancel,
	onSubmit,
}: {
	adding: NonNullable<Adding>;
	/** This is a Vercel deployment, where Vercel Connect can sign connectors in. */
	connectAvailable: boolean;
	busy: boolean;
	error: string | null;
	onCancel: () => void;
	onSubmit: (body: Record<string, unknown>) => Promise<void>;
}) {
	const kinds = connectAvailable
		? KIND_ITEMS
		: KIND_ITEMS.filter((item) => item.value !== "connect");
	const [label, setLabel] = useState("");
	const [url, setUrl] = useState("");
	const [kind, setKind] = useState<ConnectorKeyKind>("none");
	const [header, setHeader] = useState("X-Api-Key");
	const [secret, setSecret] = useState("");
	const [via, setVia] = useState("");
	const [description, setDescription] = useState("");
	const [gate, setGate] = useState<ConnectorGate>(
		adding.kind === "catalog" ? adding.entry.gate : "writes",
	);

	const id = useId();
	const field = (name: string) => `${id}-${name}`;

	const submit = (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		void onSubmit(
			adding.kind === "catalog"
				? { catalog: adding.entry.id, key: { secret }, gate }
				: kind === "connect"
					? { label, url, description, gate, connect: via.trim() }
					: {
							label,
							url,
							description,
							gate,
							key: {
								kind,
								...(kind === "header" ? { header } : {}),
								...(kind === "none" ? {} : { secret }),
							},
						},
		);
	};

	return (
		<Form className="flex min-h-0 flex-col" onSubmit={submit}>
			<DialogHeader>
				<DialogTitle>
					{adding.kind === "catalog" ? `Connect ${adding.entry.label}` : "Custom MCP server"}
				</DialogTitle>
			</DialogHeader>
			<DialogBody>
				{adding.kind === "catalog" ? (
					<>
						{adding.entry.keyHelp ? (
							<Faint>
								{adding.entry.keyHelp}{" "}
								{adding.entry.keyUrl ? (
									<a
										className={cn(linkCls, "text-sm underline")}
										href={adding.entry.keyUrl}
										target="_blank"
										rel="noopener noreferrer"
									>
										Get one ↗
									</a>
								) : null}
							</Faint>
						) : null}
						<FormField
							label={`${adding.entry.label} key`}
							id={field("secret")}
							validate={requireText("Enter a key.")}
						>
							<Input
								id={field("secret")}
								type="password"
								value={secret}
								onChange={(event) => setSecret(event.target.value)}
								aria-required
								autoComplete="off"
								placeholder="Stored encrypted; Bots never see it"
								autoFocus
							/>
						</FormField>
					</>
				) : (
					<>
						<FormField label="Name" id={field("label")} validate={requireText("Enter a name.")}>
							<Input
								id={field("label")}
								value={label}
								onChange={(event) => setLabel(event.target.value)}
								maxLength={60}
								aria-required
								placeholder="Linear"
								autoFocus
							/>
						</FormField>
						<FormField
							label="Server address"
							id={field("url")}
							validate={requireText("Enter an address.")}
						>
							<Input
								id={field("url")}
								value={url}
								onChange={(event) => setUrl(event.target.value)}
								aria-required
								inputMode="url"
								placeholder="https://mcp.example.com/mcp"
							/>
						</FormField>
						<FormField label="Key" id={field("kind")}>
							<Select
								items={kinds}
								value={kind}
								onValueChange={(next) => next !== null && setKind(next as ConnectorKeyKind)}
							>
								<SelectTrigger id={field("kind")} className="w-full">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									{kinds.map((item) => (
										<SelectItem key={item.value} value={item.value}>
											{item.label}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</FormField>
						{kind === "none" ? (
							<Faint>
								A server that runs its own sign-in is detected when it is added; you then connect
								from its page.
							</Faint>
						) : null}
						{kind === "header" ? (
							<FormField
								label="Header name"
								id={field("header")}
								validate={requireText("Enter a header name.")}
							>
								<Input
									id={field("header")}
									value={header}
									onChange={(event) => setHeader(event.target.value)}
									aria-required
									placeholder="X-Api-Key"
								/>
							</FormField>
						) : null}
						{kind === "connect" ? (
							<>
								<FormField
									label="Vercel Connect connector"
									id={field("via")}
									validate={requireText("Enter a connector.")}
								>
									<Input
										id={field("via")}
										value={via}
										onChange={(event) => setVia(event.target.value)}
										aria-required
										placeholder="linear/acme-linear"
										autoComplete="off"
									/>
								</FormField>
								<Faint>
									Made with <Code>vercel connect create</Code> and attached to this project (
									<Code>vercel connect list</Code> shows its UID). One sign-in serves the whole
									workspace, and Vercel keeps the token; on a Vercel deployment only.
								</Faint>
							</>
						) : null}
						{kind === "none" || kind === "connect" ? null : (
							<FormField
								label="Key value"
								id={field("value")}
								validate={requireText("Enter a key.")}
							>
								<Input
									id={field("value")}
									type="password"
									value={secret}
									onChange={(event) => setSecret(event.target.value)}
									aria-required
									autoComplete="off"
									placeholder="Stored encrypted; Bots never see it"
								/>
							</FormField>
						)}
						<FormField label="What it is for (optional)" id={field("about")}>
							<Input
								id={field("about")}
								value={description}
								onChange={(event) => setDescription(event.target.value)}
								maxLength={400}
								placeholder="Issues and projects for the product team"
							/>
						</FormField>
					</>
				)}
				<FormField label="Ask me first" id={field("gate")}>
					<GateSelect className="w-full" value={gate} onChange={setGate} />
				</FormField>
				{error ? <FieldError>{error}</FieldError> : null}
			</DialogBody>
			<DialogFooter>
				<Button type="button" variant="secondary" disabled={busy} onClick={onCancel}>
					Cancel
				</Button>
				<Button type="submit" disabled={busy}>
					{busy ? "Connecting…" : "Connect"}
				</Button>
			</DialogFooter>
		</Form>
	);
}

const KIND_ITEMS: readonly { value: ConnectorKeyKind; label: string }[] = [
	{ value: "none", label: "No key, or let the server sign me in" },
	{ value: "bearer", label: "Bearer key (Authorization header)" },
	{ value: "header", label: "Key in a custom header" },
	{ value: "connect", label: "Sign in through Vercel Connect" },
];

function FormField({
	label,
	id,
	validate,
	children,
}: {
	label: string;
	id: string;
	validate?: FieldPrimitive.Root.Props["validate"];
	children: ReactNode;
}) {
	return (
		<Field className="gap-1.5" validate={validate}>
			<FieldLabel htmlFor={id} className="text-sm font-normal text-muted-foreground">
				{label}
			</FieldLabel>
			{children}
		</Field>
	);
}
