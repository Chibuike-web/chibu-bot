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
	SearchXIcon,
	SendIcon,
	ServerIcon,
	ShieldIcon,
	SunMoonIcon,
	UserIcon,
	UsersIcon,
	WalletIcon,
} from "lucide-react";
import type { AutocompleteRootChangeEventDetails } from "@base-ui/react/autocomplete";
import {
	startTransition,
	useEffect,
	useOptimistic,
	useRef,
	useState,
	useTransition,
	type FormEvent,
	type ReactNode,
} from "react";
import { flushSync } from "react-dom";

import { AnimatedCollapse } from "@/components/ui/animated-collapse";
import {
	Autocomplete,
	AutocompleteContent,
	AutocompleteEmpty,
	AutocompleteInput,
	AutocompleteItem,
	AutocompleteList,
} from "@/components/ui/autocomplete";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsIndicator, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useMediaQuery } from "@/hooks/use-media-query";

import { api, errorMessage, SignedOutError } from "./api";
import { AppearanceSection } from "./appearance-section";
import { ModelsSection } from "./models-page";
import { NotificationsSection } from "./notifications-section";
import { PickList } from "./pick-list";
import { ProfileSection } from "./profile-section";
import { TelegramSection } from "./telegram-section";
import type { Profile } from "./types";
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
	readonly overLimit: string | null;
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
	"Profile",
	"Appearance",
	"Spend",
	"Models",
	"Team computer",
	"Browser",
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

type SearchResult =
	| { readonly kind: "area"; readonly area: (typeof AREAS)[number] }
	| {
			readonly kind: "setting";
			readonly area: (typeof AREAS)[number];
			readonly env: string;
			readonly label: string;
	  };

const slug = (area: string) => area.toLowerCase().replace(/[^a-z]+/g, "-");

const AREA_ICONS: Readonly<Record<(typeof AREAS)[number], LucideIcon>> = {
	Profile: UserIcon,
	Appearance: SunMoonIcon,
	Spend: WalletIcon,
	Models: CpuIcon,
	"Team computer": MonitorIcon,
	Browser: GlobeIcon,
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
	profile,
	onChanged,
	exportable,
	onClose,
}: {
	initialArea: string | null;
	profile: Profile | null;
	onChanged: () => Promise<void>;
	/** Whether this deployment offers a download of the whole workspace. */
	exportable: boolean;
	onClose: () => void;
}) {
	const [report, setReport] = useState<Report | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [rebuilding, startRebuild] = useTransition();

	useEffect(() => {
		const load = async () => {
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
		};
		void load();
	}, []);

	const save = async (env: string, value: unknown) => {
		try {
			const response = await api("/bot/v1/settings", {
				method: "PUT",
				body: JSON.stringify({ changes: { [env]: value } }),
			});
			const body: unknown = await response.json().catch(() => null);
			if (response.ok && isRecord(body) && Array.isArray(body.settings)) {
				startTransition(() => {
					setReport(body as unknown as Report);
					setError(null);
				});
				return true;
			}
			startTransition(() =>
				setError(isRecord(body) && typeof body.error === "string" ? body.error : "Could not save."),
			);
			return false;
		} catch (caught) {
			if (!(caught instanceof SignedOutError)) startTransition(() => setError("Could not save."));
			return false;
		}
	};

	const [rebuilt, setRebuilt] = useState<string | null>(null);
	const rebuild = () =>
		startRebuild(async () => {
			try {
				const response = await api("/bot/v1/settings/rebuild", { method: "POST" });
				if (response.ok) {
					startRebuild(() => {
						setRebuilt(
							"Vercel is building it now. The change applies when that build is live, in a few minutes.",
						);
						setError(null);
					});
				} else {
					const message = await errorMessage(response, "Could not ask for a rebuild.");
					startRebuild(() => setError(message));
				}
			} catch (caught) {
				if (!(caught instanceof SignedOutError))
					startRebuild(() => setError("Could not ask for a rebuild."));
			}
		});

	const areas = AREAS.filter(
		(name) =>
			name === "Profile" ||
			name === "Appearance" ||
			name === "Models" ||
			name === "Notifications" ||
			(name === "Telegram" && report?.owner === true) ||
			(report?.settings ?? []).some((setting) => setting.area === name),
	);
	const [active, setActive] = useState(initialArea);
	const current = areas.find((name) => slug(name) === active) ?? areas[0] ?? "Models";
	const activeTab = useRef<HTMLButtonElement>(null);
	const loaded = report !== null;
	useEffect(() => {
		if (loaded) activeTab.current?.scrollIntoView({ block: "nearest", inline: "center" });
	}, [current, loaded]);
	const wide = useMediaQuery("(width >= 48rem)");
	const [query, setQuery] = useState("");
	const areaResults: SearchResult[] = areas.map((area) => ({ kind: "area", area }));
	const settingResults: SearchResult[] = [];
	for (const setting of report?.settings ?? []) {
		const area = areas.find((name) => name === setting.area);
		if (area === undefined) continue;
		settingResults.push({ kind: "setting", area, env: setting.env, label: setting.label });
	}
	const results = [...areaResults, ...settingResults];

	const showArea = (next: string) => {
		setActive(next);
		window.history.replaceState(null, "", `#settings/${next}`);
	};

	const handleQueryChange = (value: string, details: AutocompleteRootChangeEventDetails) => {
		if (details.reason !== "item-press") setQuery(value);
	};

	const openResult = (result: SearchResult) => {
		setQuery("");
		flushSync(() => showArea(slug(result.area)));
		if (!wide && document.activeElement instanceof HTMLElement) document.activeElement.blur();
		if (result.kind === "area") return;
		const row = document.getElementById(`setting-${result.env}`);
		if (!row) return;
		const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
		row.scrollIntoView({ block: "center", behavior: reduceMotion ? "auto" : "smooth" });
		row.animate([{ backgroundColor: "var(--selected)" }, { backgroundColor: "transparent" }], {
			duration: 1600,
			easing: "ease-out",
		});
	};

	return (
		<PageFrame title="Settings" label="Settings" onClose={onClose}>
			<PageError>{report === null ? error : null}</PageError>
			{report === null ? null : (
				<Tabs
					orientation={wide ? "vertical" : "horizontal"}
					value={slug(current)}
					onValueChange={showArea}
					className="h-full gap-0"
				>
					<div className="flex min-h-0 flex-none flex-col border-b md:w-[200px] md:border-r md:border-b-0">
						<div className="px-2 pt-2 md:pb-1.5">
							<Autocomplete
								items={results}
								itemToStringValue={(result: SearchResult) =>
									result.kind === "area" ? result.area : result.label
								}
								value={query}
								onValueChange={handleQueryChange}
								autoHighlight
							>
								<AutocompleteInput placeholder="Search settings" aria-label="Search settings">
									<SearchIcon />
								</AutocompleteInput>
								<AutocompleteContent className="md:w-66">
									<AutocompleteEmpty>
										<SearchXIcon className="size-5" />
										No matching settings
									</AutocompleteEmpty>
									<AutocompleteList>
										{(result: SearchResult) => {
											const Icon = AREA_ICONS[result.area];
											return (
												<AutocompleteItem
													key={result.kind === "area" ? result.area : result.env}
													value={result}
													onClick={() => openResult(result)}
												>
													<Icon className="mt-0.5 text-muted-foreground" />
													{result.kind === "area" ? (
														<span>
															<Marked text={result.area} query={query} />
														</span>
													) : (
														<span className="flex min-w-0 flex-col">
															<span>{result.area}</span>
															<span className="text-sm text-muted-foreground">
																<Marked text={result.label} query={query} />
															</span>
														</span>
													)}
												</AutocompleteItem>
											);
										}}
									</AutocompleteList>
								</AutocompleteContent>
							</Autocomplete>
						</div>
						<TabsList
							aria-label="Settings areas"
							className="relative h-auto w-full flex-none justify-start gap-0.5 overflow-x-auto overscroll-x-contain rounded-none bg-transparent p-2 [scrollbar-width:none] motion-safe:scroll-smooth group-data-horizontal/tabs:h-auto md:min-h-0 md:flex-1 md:overflow-y-auto"
						>
							{areas.map((name) => {
								const Icon = AREA_ICONS[name];
								return (
									<TabsTrigger
										key={name}
										ref={name === current ? activeTab : null}
										value={slug(name)}
										className="z-1 h-8 flex-none gap-2.5 rounded-lg border-0 px-3.5 text-sm font-normal text-muted-foreground transition-none hover:bg-secondary hover:text-foreground data-active:bg-transparent data-active:font-medium data-active:text-brand group-data-[variant=default]/tabs-list:data-active:shadow-none dark:data-active:bg-transparent dark:data-active:text-brand hover:data-active:bg-transparent hover:data-active:text-brand dark:hover:data-active:text-brand"
									>
										<Icon />
										{name}
									</TabsTrigger>
								);
							})}
							<TabsIndicator className="rounded-lg bg-brand/12" />
						</TabsList>
					</div>
					{areas.map((name) => (
						<TabsContent
							key={name}
							value={slug(name)}
							keepMounted
							className="min-h-0 min-w-0 overflow-y-auto"
						>
							{name === "Profile" ? (
								<ProfileSection profile={profile} onChanged={onChanged} />
							) : null}
							{name === "Appearance" ? <AppearanceSection /> : null}
							{name === "Models" ? <ModelsSection /> : null}
							{name === "Notifications" ? <NotificationsSection /> : null}
							{name === "Telegram" ? <TelegramSection /> : null}
							{name === "Profile" ||
							name === "Appearance" ||
							name === "Notifications" ||
							name === "Telegram" ||
							(name === "Models" &&
								!report.settings.some((setting) => setting.area === name)) ? null : (
								<PageBody className="max-w-[760px] gap-4">
									{name === "Models" ? null : <PageHeading title={name} />}
									<AnimatedCollapse gap={1}>
										{error ? (
											<p role="alert" className="m-0 px-1.5 text-sm text-destructive">
												{error}
											</p>
										) : null}
									</AnimatedCollapse>
									<section className="flex flex-col gap-2">
										<ul className="@container m-0 list-none p-0">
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
										<p className="m-0 px-1.5 text-sm text-muted-foreground">
											Changes apply within 30 seconds.
											{report.owner || name === "Models" ? null : " The owner sets the rest."}
											{report.editable ? null : " Read-only on this deployment."}
										</p>
									</section>
									{name === "Data controls" && exportable ? (
										<section className="flex flex-col gap-2">
											<ul className="m-0 list-none p-0">
												<li className="flex items-center gap-4 border-b border-border px-1.5 py-4 text-sm">
													<div className="flex min-w-0 flex-1 flex-col gap-0.5">
														<span>Export workspace</span>
														<span className="text-sm text-muted-foreground">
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
												<li className="flex items-center gap-4 border-b border-border px-1.5 py-4 text-sm">
													<div className="flex min-w-0 flex-1 flex-col gap-0.5">
														<span>Export with connectors</span>
														<span className="text-sm text-muted-foreground">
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

// Warning: these are Base UI's default filter options. If they drift apart, rows show without a highlight.
const searchCollator = new Intl.Collator(undefined, {
	usage: "search",
	sensitivity: "base",
	ignorePunctuation: true,
});

export function Marked({ text, query }: { text: string; query: string }) {
	const needle = query.trim();
	let start = -1;
	for (let index = 0; needle !== "" && index + needle.length <= text.length; index += 1) {
		if (searchCollator.compare(text.slice(index, index + needle.length), needle) === 0) {
			start = index;
			break;
		}
	}
	if (start === -1) return text;
	const end = start + needle.length;
	return (
		<>
			{text.slice(0, start)}
			<mark className="bg-transparent text-brand">{text.slice(start, end)}</mark>
			{text.slice(end)}
		</>
	);
}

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
		readonly run: () => void;
	} | null;
}) {
	const disabled = !setting.editable;
	return (
		<li
			id={`setting-${setting.env}`}
			className="flex flex-col gap-3 border-b border-border px-1.5 py-4 text-sm @xl:flex-row @xl:items-center @xl:gap-4"
		>
			<div className="flex min-w-0 flex-1 flex-col gap-0.5">
				<span>{setting.label}</span>
				{setting.help ? (
					<span className="text-sm text-muted-foreground [overflow-wrap:anywhere]">
						{setting.help}
					</span>
				) : null}
				{setting.overLimit !== null ? (
					<span className="text-sm text-warning">
						{Number(setting.overLimit) > 0
							? `Your saved $${setting.overLimit} is above the $${setting.value} limit in this server's environment, so $${setting.value} applies.`
							: `You saved no limit, but this server's environment sets $${setting.value}, so $${setting.value} applies.`}
					</span>
				) : null}
				{setting.pending ? (
					<span className="text-sm text-warning">
						{rebuild?.done ?? "Saved. Applies after a rebuild."}
						{rebuild !== null && rebuild.done === null ? (
							<button
								type="button"
								className="ml-1.5 cursor-pointer underline underline-offset-2 hover:text-foreground"
								disabled={rebuild.busy}
								onClick={rebuild.run}
							>
								Rebuild now
							</button>
						) : null}
					</span>
				) : null}
				<span className="flex flex-wrap items-center gap-x-2">
					<span className="text-sm text-faint">Default: {setting.fallback}</span>
					{!setting.pending && TIER_NOTE[setting.tier] ? (
						<span className="text-sm text-faint">· {TIER_NOTE[setting.tier]}</span>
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

function ChoiceControl({
	setting,
	options,
	disabled,
	onSave,
}: {
	setting: Setting;
	options: readonly { value: string; label: string }[];
	disabled: boolean;
	onSave: (value: unknown) => Promise<boolean>;
}) {
	const [saving, startSaving] = useTransition();
	const choose = (next: string) =>
		startSaving(async () => {
			await onSave(next === "" ? null : next);
		});
	return (
		<PickList
			label={setting.label}
			options={options}
			value={setting.value ?? ""}
			placeholder={setting.fallback}
			disabled={disabled || saving}
			align="end"
			className="w-full @xl:w-[200px]"
			onPick={choose}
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
		return (
			<ChoiceControl setting={setting} options={options} disabled={disabled} onSave={onSave} />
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
	const [saving, startSaving] = useTransition();
	const kind = setting.kind;
	const dirty = draft.trim() !== (setting.value ?? "");
	const unit = kind.type === "number" ? kind.unit : undefined;
	const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		if (!dirty) return;
		startSaving(async () => {
			await onSave(draft.trim() === "" ? null : draft);
		});
	};
	const placeholder =
		kind.type === "text" || kind.type === "list"
			? (kind.placeholder ?? setting.fallback)
			: unit
				? setting.fallback.replace(` ${unit}`, "")
				: setting.fallback;
	return (
		<form className="flex w-full items-center gap-2" onSubmit={handleSubmit}>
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
					<InputGroupAddon align="inline-end" className="text-sm font-normal text-faint">
						{unit}
					</InputGroupAddon>
				) : null}
			</InputGroup>
			{dirty ? (
				<Button type="submit" disabled={disabled || saving}>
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
	const [saving, startSaving] = useTransition();
	const remove = () =>
		startSaving(async () => {
			await onSave(null);
		});
	const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		if (draft.trim() === "") return;
		startSaving(async () => {
			if (await onSave(draft.trim())) {
				startSaving(() => {
					setDraft("");
					setEditing(false);
				});
			}
		});
	};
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
					<Button variant="ghost" disabled={disabled || saving} onClick={remove}>
						Remove
					</Button>
				) : null}
			</span>
		);
	}
	return (
		<form className="flex w-full items-center gap-2" onSubmit={handleSubmit}>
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
			<Button type="submit" disabled={disabled || saving || draft.trim() === ""}>
				Save
			</Button>
		</form>
	);
}
