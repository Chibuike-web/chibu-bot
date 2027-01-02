"use client";

import { ChevronRightIcon, EyeIcon, TriangleAlertIcon, XIcon } from "lucide-react";
import { startTransition, useCallback, useEffect, useMemo, useOptimistic, useState } from "react";

import { AnimatedCollapse } from "@/components/ui/animated-collapse";
import { Button } from "@/components/ui/button";
import {
	Command,
	CommandEmpty,
	CommandGroup,
	CommandInput,
	CommandItem,
	CommandList,
} from "@/components/ui/command";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FieldError } from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import { useMediaQuery } from "@/hooks/use-media-query";

import { api, errorMessage, SignedOutError } from "./api";
import { BrandMark } from "./brands";
import { PhoneDrawer } from "./phone-drawer";
import { Faint, PageBody, PageError, PageFrame, PageHeading } from "./usage-page";

/**
 * The Models page: which Vercel AI Gateway model each role runs on, picked
 * from Gateway's list (free models first) or named outright, and one switch
 * that puts the whole team on free models. See `agent/lib/model-settings.ts`.
 */

type Role = "hq" | "standard" | "quick" | "deep" | "helper";

interface CatalogModel {
	readonly id: string;
	readonly name: string;
	readonly provider: string;
	readonly free: boolean;
	readonly inputPerM: number | null;
	readonly outputPerM: number | null;
	readonly priceVaries: boolean;
	readonly context: number | null;
	readonly vision: boolean;
	readonly structured: boolean;
}

interface Chosen {
	readonly id: string;
	readonly listed: boolean;
	readonly free: boolean;
}

interface Report {
	readonly editable: boolean;
	readonly zdr: boolean;
	readonly freeOnly: boolean;
	readonly freeDefault: Chosen | null;
	readonly freeNotice: string | null;
	readonly at: string | null;
	readonly by: string | null;
	readonly catalog: {
		readonly models: readonly CatalogModel[];
		readonly at: string | null;
		readonly error: string | null;
	};
	readonly roles: readonly {
		readonly role: Role;
		readonly setting: Chosen | null;
		readonly default: string;
		readonly resolved: {
			readonly id: string;
			readonly free: boolean;
			readonly source: "setting" | "free" | "default";
		};
		readonly warnings: readonly string[];
	}[];
}

const ROLES: Readonly<Record<Role, { readonly label: string; readonly purpose: string }>> = {
	hq: {
		label: "HQ",
		purpose: "Talks with you and hands work to Bots.",
	},
	standard: {
		label: "Bots, standard",
		purpose: "Most jobs.",
	},
	quick: { label: "Bots, quick", purpose: "Lookups and status checks." },
	deep: { label: "Bots, deep", purpose: "Research and coding." },
	helper: {
		label: "Helper",
		purpose: "Memories and small tasks.",
	},
};

/** Gateway model ids: provider/model. */
const MODEL_ID = /^[a-z0-9][a-z0-9._-]{0,40}\/[a-z0-9][a-z0-9._:-]{0,79}$/i;

const usd = (value: number) =>
	value === 0
		? "$0"
		: value < 0.1
			? `$${value.toFixed(3)}`
			: value < 10
				? `$${value.toFixed(2)}`
				: `$${Math.round(value)}`;

/** What a million tokens cost to read or write. */
function price(model: CatalogModel | undefined, side: "inputPerM" | "outputPerM"): string {
	if (model === undefined) return "Unknown";
	if (model.free) return "Free";
	const value = model[side];
	if (value === null) return "Varies";
	return `${model.priceVaries ? "~" : ""}${usd(value)}`;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null;

export function ModelsPage({ onClose }: { onClose: () => void }) {
	return (
		<PageFrame title="Models" label="Models" onClose={onClose}>
			<ModelsSection />
		</PageFrame>
	);
}

/** The Models page's contents, also the Models tab of Settings. */
export function ModelsSection() {
	const [report, setReport] = useState<Report | null>(null);
	const [error, setError] = useState<string | null>(null);
	const isMobile = useMediaQuery("(width < 40rem)");
	const [role, setRole] = useState<Role>("hq");
	const [picking, setPicking] = useState(false);

	const load = useCallback(async () => {
		try {
			const response = await api("/bot/v1/models");
			const body: unknown = await response.json().catch(() => null);
			if (response.ok && isRecord(body) && Array.isArray(body.roles)) {
				setReport(body as unknown as Report);
				setError(null);
			} else setError(await errorMessage(response, "Could not load models."));
		} catch (caught) {
			if (!(caught instanceof SignedOutError)) setError("Could not load models.");
		}
	}, []);

	useEffect(() => {
		void load();
	}, [load]);

	const save = useCallback(
		async (change: { freeOnly?: boolean; roles?: Partial<Record<Role, string | null>> }) => {
			try {
				const response = await api("/bot/v1/models", {
					method: "PUT",
					body: JSON.stringify(change),
				});
				const body: unknown = await response.json().catch(() => null);
				if (response.ok && isRecord(body) && Array.isArray(body.roles)) {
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
		},
		[],
	);

	const [freeOnly, setOptimisticFreeOnly] = useOptimistic(report?.freeOnly ?? false);
	const handleFreeOnlyChange = (nextFreeOnly: boolean) =>
		startTransition(async () => {
			setOptimisticFreeOnly(nextFreeOnly);
			await save({ freeOnly: nextFreeOnly });
		});

	const byId = useMemo(
		() => new Map((report?.catalog.models ?? []).map((model) => [model.id, model])),
		[report],
	);
	const openPicker = (role: Role) => {
		setError(null);
		setRole(role);
		setPicking(true);
	};
	const closePicker = () => setPicking(false);
	const pick = async (id: string | null) => {
		if (await save({ roles: { [role]: id } })) closePicker();
	};
	const picker =
		report === null ? null : (
			<Picker report={report} role={role} error={error} onClose={closePicker} onPick={pick} />
		);
	const freeDefault = report?.freeDefault ? byId.get(report.freeDefault.id) : undefined;

	return (
		<>
			<PageError>{report === null ? error : null}</PageError>
			{report === null ? null : (
				<PageBody className="max-w-[760px]">
					<PageHeading title="Models" />
					{report.editable ? null : (
						<Faint className="px-1.5">Set by this deployment, so read-only here.</Faint>
					)}
					<AnimatedCollapse gap={1.5}>
						{error ? (
							<p role="alert" className="m-0 px-1.5 text-sm text-destructive">
								{error}
							</p>
						) : null}
					</AnimatedCollapse>
					<AnimatedCollapse gap={1.5}>
						{report.catalog.error ? (
							<Faint className="px-1.5">
								Could not load the AI Gateway model list ({report.catalog.error})
								{report.catalog.at === null ? "" : "; showing the last one"}. You can still name a
								model.
							</Faint>
						) : null}
					</AnimatedCollapse>

					<div className="flex flex-col gap-2">
						<div className="flex items-center gap-3 rounded-xl border border-border px-4 py-3 text-sm">
							<span className="flex min-w-0 flex-1 flex-col">
								<b className="font-medium">Free models only</b>
								<span className="text-muted-foreground">
									{report.zdr
										? "Off because no free model offers Zero Data Retention."
										: "Every role uses a free model. Search and memory still cost."}
								</span>
							</span>
							<Switch
								checked={freeOnly}
								disabled={!report.editable || report.zdr}
								aria-label="Free models only"
								onCheckedChange={handleFreeOnlyChange}
							/>
						</div>
						{report.freeNotice ? (
							<p className="m-0 flex items-start gap-1.5 px-4 text-sm text-warning">
								<TriangleAlertIcon className="mt-0.5 size-3.5 flex-none" />
								{report.freeNotice}
							</p>
						) : null}
						{report.freeOnly && freeDefault?.vision ? (
							<Faint className="px-4">
								Other roles use {freeDefault.name}, a free model that can see screenshots.
							</Faint>
						) : null}
						{report.freeOnly &&
						report.roles.some((row) => row.setting !== null && !row.setting.free) ? (
							<Faint className="px-4">
								The paid models you picked come back when you turn this off.
							</Faint>
						) : null}
					</div>

					<div className="@container flex flex-col gap-3">
						<div className="grid grid-cols-[auto_minmax(0,1fr)_16px] gap-x-4 divide-y divide-border overflow-hidden rounded-xl border border-border text-sm @xl:grid-cols-[minmax(0,1fr)_180px_64px_64px_32px]">
							<div
								aria-hidden="true"
								className="col-span-full hidden grid-cols-subgrid px-4 py-3 text-xs text-faint @xl:grid"
							>
								<span>Used for</span>
								<span>Model</span>
								<span className="text-right">Reading</span>
								<span className="text-right">Writing</span>
							</div>
							{report.roles.map((row) => (
								<RoleRow
									key={row.role}
									row={row}
									model={byId.get(row.resolved.id)}
									editable={report.editable}
									picking={picking && role === row.role}
									onPick={() => openPicker(row.role)}
								/>
							))}
						</div>
						<Faint className="px-4">
							Prices are per million tokens.
							{report.roles.some((row) => byId.get(row.resolved.id)?.priceVaries)
								? " ~ means the price changes with who runs the model."
								: null}
						</Faint>
						{report.at ? (
							<Faint className="px-4">
								Last changed {new Date(report.at).toLocaleString()}
								{report.by ? ` by ${report.by}` : ""}.
							</Faint>
						) : null}
					</div>
				</PageBody>
			)}

			{isMobile ? (
				<PhoneDrawer label="Pick a model" open={picking} onClose={closePicker}>
					{picker}
					<Button
						variant="ghost"
						size="icon"
						className="absolute top-5.5 right-2 text-muted-foreground"
						aria-label="Close"
						onClick={closePicker}
					>
						<XIcon />
					</Button>
				</PhoneDrawer>
			) : (
				<Dialog open={picking} onOpenChange={setPicking}>
					<DialogContent>{picker}</DialogContent>
				</Dialog>
			)}
		</>
	);
}

/** One role in the table: what it is for, its model and what that costs. Pressing it opens the model list. */
function RoleRow({
	row,
	model,
	editable,
	picking,
	onPick,
}: {
	row: Report["roles"][number];
	model: CatalogModel | undefined;
	editable: boolean;
	picking: boolean;
	onPick: () => void;
}) {
	const maker = row.resolved.id.split("/")[0]!;
	return (
		<button
			type="button"
			disabled={!editable}
			aria-haspopup="dialog"
			aria-expanded={picking}
			onClick={onPick}
			className="col-span-full grid grid-cols-subgrid items-center gap-y-2 px-4 py-3 text-left outline-none last:rounded-b-xl focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset enabled:cursor-pointer enabled:hover:bg-accent aria-expanded:bg-secondary @xl:gap-y-1"
		>
			<span className="col-span-2 flex min-w-0 flex-col @xl:col-span-1">
				<b className="font-medium">{ROLES[row.role].label}</b>
				<span className="text-muted-foreground">{ROLES[row.role].purpose}</span>
			</span>
			<span className="col-span-2 flex min-w-0 items-center gap-2.5 @xl:col-span-1">
				<BrandMark brand={maker} label={maker} size={22} />
				<span className="truncate font-medium">{model?.name ?? row.resolved.id}</span>
			</span>
			<span className="tabular-nums @xl:text-right">
				<span className="text-muted-foreground @xl:sr-only">Reading </span>
				{price(model, "inputPerM")}
			</span>
			<span className="tabular-nums @xl:text-right">
				<span className="text-muted-foreground @xl:sr-only">Writing </span>
				{price(model, "outputPerM")}
			</span>
			{editable ? (
				<ChevronRightIcon className="col-start-3 row-start-1 row-end-4 size-4 justify-self-end text-faint @xl:col-start-5 @xl:row-end-2" />
			) : null}
			{row.warnings.map((warning) => (
				<span key={warning} className="col-span-full flex items-start gap-1.5 text-warning">
					<TriangleAlertIcon className="mt-0.5 size-3.5 flex-none" />
					{warning}
				</span>
			))}
		</button>
	);
}

/** The model list for one role: search, free first, paid when allowed, any id by name, or the default. */
function Picker({
	report,
	role,
	error,
	onClose,
	onPick,
}: {
	report: Report;
	role: Role;
	error: string | null;
	onClose: () => void;
	onPick: (id: string | null) => void;
}) {
	const [query, setQuery] = useState("");
	const row = report.roles.find((candidate) => candidate.role === role)!;
	const free = report.catalog.models.filter((model) => model.free);
	const paid = report.freeOnly ? [] : report.catalog.models.filter((model) => !model.free);
	const usesOwnModel = row.resolved.source === "setting";
	const typed = query.trim();
	const offerTyped =
		MODEL_ID.test(typed) && !report.catalog.models.some((model) => model.id === typed);
	const forBots = role === "standard" || role === "quick" || role === "deep";
	const defaultId = report.freeOnly ? (report.freeDefault?.id ?? row.default) : row.default;
	const defaultMaker = defaultId.split("/")[0]!;
	const defaultModel = report.catalog.models.find((model) => model.id === defaultId);
	return (
		<>
			<DialogHeader className="border-b-0 sm:border-b">
				<DialogTitle>Model for {ROLES[role].label}</DialogTitle>
			</DialogHeader>
			<Command className="min-h-0 flex-1 rounded-none bg-transparent p-0">
				<div className="flex-none px-4 pt-1 pb-2 sm:pt-4">
					<CommandInput value={query} onValueChange={setQuery} placeholder="Search models" />
				</div>
				<CommandList className="max-h-[420px] px-2 pb-2">
					<CommandEmpty>
						{report.freeOnly
							? "No free model by that name."
							: "No model by that name. Type its full id to use it."}
					</CommandEmpty>
					{offerTyped && !report.freeOnly ? (
						<CommandGroup heading="By name">
							<CommandItem value={`typed ${typed}`} onSelect={() => onPick(typed)}>
								<BrandMark brand={typed.split("/")[0]} label={typed} size={22} />
								<span className="flex min-w-0 flex-1 flex-col">
									<span className="truncate">Use this model</span>
									<code className="truncate font-mono text-sm text-faint">{typed}</code>
								</span>
							</CommandItem>
						</CommandGroup>
					) : null}
					<CommandGroup heading="Default">
						<CommandItem
							value={`default ${defaultModel?.name ?? ""} ${defaultId}`}
							data-checked={!usesOwnModel}
							onSelect={() => (usesOwnModel ? onPick(null) : onClose())}
						>
							<BrandMark brand={defaultMaker} label={defaultMaker} size={22} />
							<span className="flex min-w-0 flex-1 flex-col">
								<span className="truncate">{defaultModel?.name ?? defaultId}</span>
								<code className="truncate font-mono text-sm text-faint">{defaultId}</code>
							</span>
							<OptionPrice model={defaultModel} />
						</CommandItem>
					</CommandGroup>
					{free.length === 0 ? null : (
						<CommandGroup heading="Free">
							{free.map((model) => (
								<Option
									key={model.id}
									model={model}
									current={usesOwnModel && row.resolved.id === model.id}
									needsVision={forBots}
									onPick={onPick}
								/>
							))}
						</CommandGroup>
					)}
					{paid.length === 0 ? null : (
						<CommandGroup heading="Paid, cheapest first">
							{paid.map((model) => (
								<Option
									key={model.id}
									model={model}
									current={usesOwnModel && row.resolved.id === model.id}
									needsVision={forBots}
									onPick={onPick}
								/>
							))}
						</CommandGroup>
					)}
				</CommandList>
			</Command>
			<AnimatedCollapse>
				{error ? <FieldError className="flex-none px-4 pt-2 pb-4">{error}</FieldError> : null}
			</AnimatedCollapse>
		</>
	);
}

function Option({
	model,
	current,
	needsVision,
	onPick,
}: {
	model: CatalogModel;
	current: boolean;
	needsVision: boolean;
	onPick: (id: string) => void;
}) {
	return (
		<CommandItem
			value={`${model.name} ${model.id}`}
			data-checked={current}
			onSelect={() => onPick(model.id)}
		>
			<BrandMark brand={model.provider} label={model.provider} size={22} />
			<span className="flex min-w-0 flex-1 flex-col">
				<span className="truncate">{model.name}</span>
				<code className="truncate font-mono text-sm text-faint">{model.id}</code>
			</span>
			<span className="ml-auto flex flex-none items-center gap-2 text-sm text-muted-foreground">
				{model.vision ? (
					<EyeIcon className="size-3.5" aria-label="Sees images" />
				) : needsVision ? (
					<span className="text-faint">text only</span>
				) : null}
				<OptionPrice model={model} />
			</span>
		</CommandItem>
	);
}

/** Both prices, or one word where there is no figure to show. */
function OptionPrice({ model }: { model: CatalogModel | undefined }) {
	const hasFigures = model !== undefined && !model.free && model.inputPerM !== null;
	return (
		<span className="flex-none text-sm text-muted-foreground tabular-nums">
			{price(model, "inputPerM")}
			{hasFigures ? ` / ${price(model, "outputPerM")}` : null}
		</span>
	);
}
