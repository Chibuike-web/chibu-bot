"use client";

import {
	BellIcon,
	BrainIcon,
	ClockIcon,
	CpuIcon,
	GlobeIcon,
	type LucideIcon,
	MailIcon,
	MonitorIcon,
	RefreshCwIcon,
	SearchIcon,
	SendIcon,
	ServerIcon,
	ShieldIcon,
	UsersIcon,
	WalletIcon,
} from "lucide-react";
import {
	startTransition,
	useCallback,
	useEffect,
	useMemo,
	useOptimistic,
	useState,
	type ReactNode,
} from "react";

import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useMediaQuery } from "@/hooks/use-media-query";

import { api, errorMessage, SignedOutError } from "./api";
import { ModelsSection } from "./models-page";
import { NotificationsSection } from "./notifications-section";
import { TelegramSection } from "./telegram-section";
import { PageBody, PageError, PageFrame, PageHeading } from "./usage-page";

/**
 * Settings: everything the console can change, by area, drawn from the
 * registry (`agent/lib/settings/registry.ts`). A saved value wins over the
 * environment's, which stays the default; the page says which applies and
 * when a change takes effect. Models keep their own picker as the first tab.
 */

type Kind =
	| { type: "number"; min?: number; max?: number; integer?: boolean; unit?: string }
	| { type: "switch" }
	| { type: "text"; placeholder?: string; max?: number }
	| { type: "list"; placeholder?: string }
	| { type: "choice"; options: { value: string; label: string }[] }
	| { type: "secret" };

interface Setting {
	readonly env: string;
	readonly area: string;
	readonly label: string;
	readonly help: string;
	readonly scope: "deployment" | "workspace";
	readonly tier: "live" | "next-start" | "rebuild";
	readonly kind: Kind;
	readonly fallback: string;
	readonly value: string | null;
	readonly source: "setting" | "env" | "default";
	readonly isSet: boolean;
	readonly overridesEnv: boolean;
	readonly editable: boolean;
	readonly pending?: boolean;
}

interface Report {
	readonly editable: boolean;
	readonly owner: boolean;
	readonly settings: readonly Setting[];
	/** The owner saved a Vercel deploy hook, so a setting that waits for a build can be applied from here. */
	readonly canRebuild?: boolean;
}

const AREAS = [
	"Spend",
	"Models",
	"Team computer",
	"Browser",
	"Web search",
	"Memory & decisions",
	"Email",
	"Background work",
	"Team",
	"Server",
	"Data controls",
	"Updates",
	"Notifications",
	"Telegram",
] as const;

const slug = (area: string) => area.toLowerCase().replace(/[^a-z]+/g, "-");

const AREA_ICONS: Readonly<Record<(typeof AREAS)[number], LucideIcon>> = {
	Spend: WalletIcon,
	Models: CpuIcon,
	"Team computer": MonitorIcon,
	Browser: GlobeIcon,
	"Web search": SearchIcon,
	"Memory & decisions": BrainIcon,
	Email: MailIcon,
	"Background work": ClockIcon,
	Team: UsersIcon,
	Server: ServerIcon,
	"Data controls": ShieldIcon,
	Updates: RefreshCwIcon,
	Notifications: BellIcon,
	Telegram: SendIcon,
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null;

export function SettingsPage({
	initialArea,
	exportable,
	onClose,
}: {
	initialArea: string | null;
	/** Whether this deployment offers a download of the whole workspace. */
	exportable: boolean;
	onClose: () => void;
}) {
	const [report, setReport] = useState<Report | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [rebuilding, setRebuilding] = useState(false);

	const load = useCallback(async () => {
		try {
			const response = await api("/bot/v1/settings");
			const body: unknown = await response.json().catch(() => null);
			if (response.ok && isRecord(body) && Array.isArray(body.settings)) {
				setReport(body as unknown as Report);
				setError(null);
			} else setError(await errorMessage(response, "Could not load settings."));
		} catch (caught) {
			if (!(caught instanceof SignedOutError)) setError("Could not load settings.");
		}
	}, []);

	useEffect(() => {
		void load();
	}, [load]);

	const save = useCallback(async (env: string, value: unknown) => {
		try {
			const response = await api("/bot/v1/settings", {
				method: "PUT",
				body: JSON.stringify({ changes: { [env]: value } }),
			});
			const body: unknown = await response.json().catch(() => null);
			if (response.ok && isRecord(body) && Array.isArray(body.settings)) {
				setReport(body as unknown as Report);
				setError(null);
				return true;
			}
			setError(isRecord(body) && typeof body.error === "string" ? body.error : "Could not save.");
			return false;
		} catch (caught) {
			if (!(caught instanceof SignedOutError)) setError("Could not save.");
			return false;
		}
	}, []);

	const [rebuilt, setRebuilt] = useState<string | null>(null);
	const rebuild = useCallback(async () => {
		setRebuilding(true);
		try {
			const response = await api("/bot/v1/settings/rebuild", { method: "POST" });
			if (response.ok) {
				setRebuilt(
					"Vercel is building it now. The change applies when that build is live, in a few minutes.",
				);
				setError(null);
			} else setError(await errorMessage(response, "Could not ask for a rebuild."));
		} catch (caught) {
			if (!(caught instanceof SignedOutError)) setError("Could not ask for a rebuild.");
		} finally {
			setRebuilding(false);
		}
	}, []);

	const areas = useMemo(
		() =>
			AREAS.filter(
				(name) =>
					name === "Models" ||
					name === "Notifications" ||
					(name === "Telegram" && report?.owner === true) ||
					(report?.settings ?? []).some((setting) => setting.area === name),
			),
		[report],
	);
	const current = areas.find((name) => slug(name) === initialArea) ?? areas[0] ?? "Models";
	const wide = useMediaQuery("(width >= 48rem)");

	const showArea = (next: string) => window.history.replaceState(null, "", `#settings/${next}`);

	return (
		<PageFrame title="Settings" label="Settings" onClose={onClose}>
			{report === null ? (
				error ? (
					<PageError>{error}</PageError>
				) : null
			) : (
				<Tabs
					orientation={wide ? "vertical" : "horizontal"}
					defaultValue={slug(current)}
					onValueChange={showArea}
					className="h-full gap-0"
				>
					<TabsList
						aria-label="Settings areas"
						className="h-auto w-full flex-none justify-start gap-0.5 overflow-x-auto rounded-none border-b bg-transparent p-2 [scrollbar-width:none] group-data-horizontal/tabs:h-auto md:w-[200px] md:overflow-y-auto md:border-r md:border-b-0 group-data-vertical/tabs:h-full"
					>
						{areas.map((name) => {
							const Icon = AREA_ICONS[name];
							return (
								<TabsTrigger
									key={name}
									value={slug(name)}
									className="h-8 flex-none gap-2 rounded-lg border-0 px-2.5 text-sm font-normal text-muted-foreground transition-none hover:bg-secondary hover:text-foreground data-active:bg-selected data-active:font-medium data-active:text-foreground group-data-[variant=default]/tabs-list:data-active:shadow-none dark:data-active:bg-selected"
								>
									<Icon />
									{name}
								</TabsTrigger>
							);
						})}
					</TabsList>
					{areas.map((name) => (
						<TabsContent
							key={name}
							value={slug(name)}
							keepMounted
							className="min-h-0 min-w-0 overflow-y-auto"
						>
							{name === "Models" ? <ModelsSection /> : null}
							{name === "Notifications" ? <NotificationsSection /> : null}
							{name === "Telegram" ? <TelegramSection /> : null}
							{name === "Notifications" ||
							name === "Telegram" ||
							(name === "Models" &&
								!report.settings.some((setting) => setting.area === name)) ? null : (
								<PageBody className="max-w-[760px] gap-4">
									{name === "Models" ? null : <PageHeading title={name} />}
									{error ? <p className="m-0 px-1.5 text-sm text-destructive">{error}</p> : null}
									<section className="flex flex-col gap-2">
										<ul className="@container m-0 list-none overflow-hidden rounded-2xl bg-card p-0 outline outline-1 -outline-offset-1 outline-border">
											{report.settings
												.filter((setting) => setting.area === name)
												.map((setting) => (
													<Field
														key={setting.env}
														setting={setting}
														onSave={(value) => save(setting.env, value)}
														rebuild={
															report.canRebuild === true
																? { busy: rebuilding, done: rebuilt, run: rebuild }
																: null
														}
													/>
												))}
										</ul>
										<p className="m-0 px-1.5 text-xs text-muted-foreground">
											Changes apply within 30 seconds.
											{report.owner || name === "Models" ? null : " The owner sets the rest."}
											{report.editable ? null : " Read-only on this deployment."}
										</p>
									</section>
									{name === "Data controls" && exportable ? (
										<section className="flex flex-col gap-2">
											<ul className="m-0 list-none overflow-hidden rounded-2xl bg-card p-0 outline outline-1 -outline-offset-1 outline-border">
												<li className="flex items-center gap-4 border-t border-border py-3 pr-2 pl-4 text-sm first:border-t-0">
													<div className="flex min-w-0 flex-1 flex-col gap-0.5">
														<span>Export workspace</span>
														<span className="text-xs text-muted-foreground">
															Your Bots, memory, chats and settings in one file, for a backup or to
															move. <code className="font-mono">npm run import</code> loads it.
															Connectors are left out.
														</span>
													</div>
													<a
														href="/bot/v1/export"
														download
														className={buttonVariants({ variant: "secondary", size: "sm" })}
													>
														Export
													</a>
												</li>
												<li className="flex items-center gap-4 border-t border-border py-3 pr-2 pl-4 text-sm first:border-t-0">
													<div className="flex min-w-0 flex-1 flex-col gap-0.5">
														<span>Export with connectors</span>
														<span className="text-xs text-muted-foreground">
															Also includes your connectors&apos; sign-ins. Keep this file like a
															password.
														</span>
													</div>
													<a
														href="/bot/v1/export?secrets=1"
														download
														className={buttonVariants({ variant: "secondary", size: "sm" })}
													>
														Export
													</a>
												</li>
											</ul>
										</section>
									) : null}
								</PageBody>
							)}
						</TabsContent>
					))}
				</Tabs>
			)}
		</PageFrame>
	);
}

const TIER_NOTE: Readonly<Record<Setting["tier"], string | null>> = {
	live: null,
	"next-start": "After a restart",
	rebuild: "After a rebuild",
};

function Field({
	setting,
	onSave,
	rebuild,
}: {
	setting: Setting;
	onSave: (value: unknown) => Promise<boolean>;
	/** Rebuild now, where the owner saved a deploy hook; null otherwise. */
	rebuild: {
		readonly busy: boolean;
		readonly done: string | null;
		readonly run: () => Promise<void>;
	} | null;
}) {
	const disabled = !setting.editable;
	return (
		<li className="flex flex-col gap-3 border-t border-border py-3 pr-2 pl-4 text-sm first:border-t-0 @xl:flex-row @xl:items-center @xl:gap-4">
			<div className="flex min-w-0 flex-1 flex-col gap-0.5">
				<span>{setting.label}</span>
				{setting.help ? (
					<span className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
						{setting.help}
					</span>
				) : null}
				{setting.pending ? (
					<span className="text-xs text-warning">
						{rebuild?.done ?? "Saved. Applies after a rebuild."}
						{rebuild !== null && rebuild.done === null ? (
							<button
								type="button"
								className="ml-1.5 cursor-pointer underline underline-offset-2 hover:text-foreground"
								disabled={rebuild.busy}
								onClick={() => void rebuild.run()}
							>
								Rebuild now
							</button>
						) : null}
					</span>
				) : null}
				<span className="flex flex-wrap items-center gap-x-2">
					<span className="text-xs text-faint">Default: {setting.fallback}</span>
					{!setting.pending && TIER_NOTE[setting.tier] ? (
						<span className="text-xs text-faint">· {TIER_NOTE[setting.tier]}</span>
					) : null}
				</span>
			</div>
			<div className="flex flex-none items-center @xl:w-[260px] @xl:justify-end">
				<Control setting={setting} disabled={disabled} onSave={onSave} />
			</div>
		</li>
	);
}

function SwitchControl({
	setting,
	disabled,
	onSave,
}: {
	setting: Setting;
	disabled: boolean;
	onSave: (value: unknown) => Promise<boolean>;
}) {
	const savedChecked =
		/^(1|true|on|yes)$/i.test(setting.value ?? "") ||
		(setting.value === null && /^on$/i.test(setting.fallback));
	const [checked, setOptimisticChecked] = useOptimistic(savedChecked);
	const handleCheckedChange = (nextChecked: boolean) =>
		startTransition(async () => {
			setOptimisticChecked(nextChecked);
			await onSave(nextChecked);
		});
	return (
		<Switch
			checked={checked}
			disabled={disabled}
			aria-label={setting.label}
			onCheckedChange={handleCheckedChange}
		/>
	);
}

function Control({
	setting,
	disabled,
	onSave,
}: {
	setting: Setting;
	disabled: boolean;
	onSave: (value: unknown) => Promise<boolean>;
}): ReactNode {
	const kind = setting.kind;
	if (kind.type === "switch")
		return <SwitchControl setting={setting} disabled={disabled} onSave={onSave} />;
	if (kind.type === "choice") {
		const options = kind.options.some((option) => option.label === setting.fallback)
			? kind.options
			: [{ value: "", label: setting.fallback }, ...kind.options];
		const choose = (next: string | null) => void onSave(next === "" ? null : next);
		return (
			<Select
				items={options}
				value={setting.value ?? ""}
				disabled={disabled}
				onValueChange={choose}
			>
				<SelectTrigger className="w-full @xl:w-[200px]" aria-label={setting.label}>
					<SelectValue placeholder={setting.fallback} />
				</SelectTrigger>
				<SelectContent>
					{options.map((option) => (
						<SelectItem key={option.value} value={option.value}>
							{option.label}
						</SelectItem>
					))}
				</SelectContent>
			</Select>
		);
	}
	if (kind.type === "secret")
		return <SecretControl setting={setting} disabled={disabled} onSave={onSave} />;
	return <TextControl setting={setting} disabled={disabled} onSave={onSave} />;
}

/** A text or number field that saves on Enter or with its button, once changed. */
function TextControl({
	setting,
	disabled,
	onSave,
}: {
	setting: Setting;
	disabled: boolean;
	onSave: (value: unknown) => Promise<boolean>;
}) {
	const [draft, setDraft] = useState(setting.value ?? "");
	useEffect(() => setDraft(setting.value ?? ""), [setting.value]);
	const kind = setting.kind;
	const dirty = draft.trim() !== (setting.value ?? "");
	const unit = kind.type === "number" ? kind.unit : undefined;
	const placeholder =
		kind.type === "text" || kind.type === "list"
			? (kind.placeholder ?? setting.fallback)
			: unit
				? setting.fallback.replace(` ${unit}`, "")
				: setting.fallback;
	return (
		<form
			className="flex w-full items-center gap-2"
			onSubmit={(event) => {
				event.preventDefault();
				if (dirty)
					void onSave(draft.trim() === "" ? null : kind.type === "number" ? Number(draft) : draft);
			}}
		>
			<InputGroup className="min-w-0 flex-1">
				<InputGroupInput
					value={draft}
					disabled={disabled}
					aria-label={setting.label}
					inputMode={kind.type === "number" ? "decimal" : undefined}
					placeholder={placeholder}
					onChange={(event) => setDraft(event.target.value)}
				/>
				{unit ? (
					<InputGroupAddon align="inline-end" className="text-xs font-normal text-faint">
						{unit}
					</InputGroupAddon>
				) : null}
			</InputGroup>
			{dirty ? (
				<Button type="submit" disabled={disabled}>
					Save
				</Button>
			) : null}
		</form>
	);
}

/** A secret: never shown; set, replace, or remove. */
function SecretControl({
	setting,
	disabled,
	onSave,
}: {
	setting: Setting;
	disabled: boolean;
	onSave: (value: unknown) => Promise<boolean>;
}) {
	const [editing, setEditing] = useState(false);
	const [draft, setDraft] = useState("");
	if (!editing) {
		return (
			<span className="flex items-center gap-2">
				<span className="text-sm text-muted-foreground">
					{setting.isSet ? (setting.source === "env" ? "Set in .env" : "Set") : "Not set"}
				</span>
				<Button variant="secondary" disabled={disabled} onClick={() => setEditing(true)}>
					{setting.isSet ? "Replace" : "Set"}
				</Button>
				{setting.source === "setting" ? (
					<Button variant="ghost" disabled={disabled} onClick={() => void onSave(null)}>
						Remove
					</Button>
				) : null}
			</span>
		);
	}
	return (
		<form
			className="flex w-full items-center gap-2"
			onSubmit={async (event) => {
				event.preventDefault();
				if (draft.trim() === "") return;
				if (await onSave(draft.trim())) {
					setDraft("");
					setEditing(false);
				}
			}}
		>
			<Input
				className="min-w-0 flex-1"
				type="password"
				autoComplete="off"
				autoFocus
				value={draft}
				aria-label={setting.label}
				placeholder="Stored sealed; never shown again"
				onChange={(event) => setDraft(event.target.value)}
			/>
			<Button type="button" variant="secondary" onClick={() => setEditing(false)}>
				Cancel
			</Button>
			<Button type="submit" disabled={disabled || draft.trim() === ""}>
				Save
			</Button>
		</form>
	);
}
