"use client";

import { EyeIcon, TriangleAlertIcon } from "lucide-react";
import {
	startTransition,
	useCallback,
	useEffect,
	useMemo,
	useOptimistic,
	useState,
	type ReactNode,
} from "react";

import {
	Command,
	CommandEmpty,
	CommandGroup,
	CommandInput,
	CommandItem,
	CommandList,
} from "@/components/ui/command";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

import { api, errorMessage, SignedOutError } from "./api";
import { BrandMark } from "./brands";
import { Faint, PageBody, PageError, PageFrame, PageHeading, PageSection } from "./usage-page";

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
	readonly endpoint: string | null;
	readonly zdr: boolean;
	readonly freeOnly: boolean;
	readonly freeDefault: Chosen | null;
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

/** "Free", or what it costs per million tokens in and out. */
function price(model: CatalogModel | undefined): string {
	if (model === undefined) return "price unknown";
	if (model.free) return "Free";
	if (model.inputPerM === null || model.outputPerM === null) return "price varies";
	return `${usd(model.inputPerM)} / ${usd(model.outputPerM)} per M${model.priceVaries ? ", varies" : ""}`;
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
	const [picking, setPicking] = useState<Role | null>(null);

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

	return (
		<>
			{report === null ? (
				error ? (
					<PageError>{error}</PageError>
				) : null
			) : (
				<PageBody className="max-w-[760px]">
					<PageHeading title="Models">
						{report.endpoint === null ? (
							"From Vercel AI Gateway."
						) : (
							<>
								From <code>{report.endpoint}</code>.
							</>
						)}{" "}
						Changes apply to the next message or job.
						{report.editable ? null : " Set by this deployment, so read-only here."}
					</PageHeading>
					{error ? <p className="m-0 text-xs text-destructive">{error}</p> : null}
					{report.catalog.error ? (
						<Faint>
							{report.endpoint === null ? "AI Gateway's" : "Your provider's"} list could not be read
							({report.catalog.error}){report.catalog.at === null ? "" : "; showing the last one"}.
							You can still name a model.
						</Faint>
					) : null}

					{report.endpoint === null ? (
						<PageSection title="Cost">
							<List>
								<Row>
									<RowMain title="Free models only">
										{report.zdr
											? "Off because no free model offers Zero Data Retention."
											: "Every role uses a free model. Search and memory still cost."}
									</RowMain>
									<Switch
										checked={freeOnly}
										disabled={!report.editable || report.zdr}
										aria-label="Free models only"
										onCheckedChange={handleFreeOnlyChange}
									/>
								</Row>
							</List>
							{report.freeOnly && report.freeDefault !== null ? (
								<Faint>
									Other roles use {byId.get(report.freeDefault.id)?.name ?? report.freeDefault.id},
									a free model that can see screenshots.
								</Faint>
							) : null}
						</PageSection>
					) : null}

					<PageSection title="Roles">
						<List>
							{report.roles.map((row) => {
								const model = byId.get(row.resolved.id);
								return (
									<Row key={row.role} className="items-start">
										<RowMain title={ROLES[row.role].label}>
											{ROLES[row.role].purpose}
											{row.warnings.map((warning) => (
												<span key={warning} className="mt-1 flex items-start gap-1.5 text-warning">
													<TriangleAlertIcon className="mt-0.5 size-3.5 flex-none" />
													{warning}
												</span>
											))}
										</RowMain>
										<button
											type="button"
											className="flex max-w-[52%] flex-none cursor-pointer items-center gap-2.5 rounded-lg border border-input bg-background px-2.5 py-1.5 text-left hover:bg-accent disabled:cursor-default disabled:opacity-70"
											disabled={!report.editable}
											onClick={() => setPicking(row.role)}
											aria-label={`Model for ${ROLES[row.role].label}: ${model?.name ?? row.resolved.id}. Change`}
										>
											<BrandMark
												label={row.resolved.id.split("/")[0] ?? row.resolved.id}
												size={26}
											/>
											<span className="flex min-w-0 flex-col">
												<span className="truncate text-sm font-medium">
													{model?.name ?? row.resolved.id}
												</span>
												<span className="truncate text-xs text-muted-foreground">
													{row.resolved.source === "default"
														? "Default · "
														: row.resolved.source === "free"
															? "Free default · "
															: ""}
													{price(model)}
												</span>
											</span>
										</button>
									</Row>
								);
							})}
						</List>
						{report.at ? (
							<Faint>
								Last changed {new Date(report.at).toLocaleString()}
								{report.by ? ` by ${report.by}` : ""}.
							</Faint>
						) : null}
					</PageSection>
				</PageBody>
			)}

			{report !== null && picking !== null ? (
				<Picker
					report={report}
					role={picking}
					onClose={() => setPicking(null)}
					onPick={async (id) => {
						if (await save({ roles: { [picking]: id } })) setPicking(null);
					}}
				/>
			) : null}
		</>
	);
}

/** The model list for one role: search, free first, paid when allowed, any id by name, or the default. */
function Picker({
	report,
	role,
	onClose,
	onPick,
}: {
	report: Report;
	role: Role;
	onClose: () => void;
	onPick: (id: string | null) => void;
}) {
	const [query, setQuery] = useState("");
	const row = report.roles.find((candidate) => candidate.role === role)!;
	const free = report.catalog.models.filter((model) => model.free);
	const paid = report.freeOnly ? [] : report.catalog.models.filter((model) => !model.free);
	const typed = query.trim();
	const offerTyped =
		MODEL_ID.test(typed) && !report.catalog.models.some((model) => model.id === typed);
	const forBots = role === "standard" || role === "quick" || role === "deep";
	const defaultId = report.freeOnly ? (report.freeDefault?.id ?? row.default) : row.default;
	return (
		<Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
			<DialogContent className="sm:max-w-[560px]">
				<DialogHeader>
					<DialogTitle>Model for {ROLES[role].label}</DialogTitle>
				</DialogHeader>
				<Command className="min-h-0 flex-1 rounded-none bg-transparent p-0">
					<div className="flex-none px-4 pt-4 pb-2">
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
									<BrandMark label={typed.split("/")[0] ?? typed} size={22} />
									<span className="flex min-w-0 flex-1 flex-col">
										<span className="truncate">Use this model</span>
										<code className="truncate font-mono text-xs text-faint">{typed}</code>
									</span>
								</CommandItem>
							</CommandGroup>
						) : null}
						<CommandGroup heading="Default">
							<CommandItem
								value={`default ${defaultId}`}
								data-checked={row.setting === null}
								onSelect={() => onPick(null)}
							>
								<BrandMark label={defaultId.split("/")[0] ?? defaultId} size={22} />
								<span className="flex min-w-0 flex-1 flex-col">
									<span className="truncate">
										{report.freeOnly ? "The free default" : "The default"}
									</span>
									<code className="truncate font-mono text-xs text-faint">{defaultId}</code>
								</span>
							</CommandItem>
						</CommandGroup>
						{free.length === 0 ? null : (
							<CommandGroup heading="Free">
								{free.map((model) => (
									<Option
										key={model.id}
										model={model}
										current={row.setting !== null && row.resolved.id === model.id}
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
										current={row.setting !== null && row.resolved.id === model.id}
										needsVision={forBots}
										onPick={onPick}
									/>
								))}
							</CommandGroup>
						)}
					</CommandList>
				</Command>
			</DialogContent>
		</Dialog>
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
			<BrandMark label={model.provider} size={22} />
			<span className="flex min-w-0 flex-1 flex-col">
				<span className="truncate">{model.name}</span>
				<code className="truncate font-mono text-xs text-faint">{model.id}</code>
			</span>
			<span className="ml-auto flex flex-none items-center gap-2 text-xs text-muted-foreground">
				{model.vision ? (
					<EyeIcon className="size-3.5" aria-label="Sees images" />
				) : needsVision ? (
					<span className="text-faint">text only</span>
				) : null}
				<span className={cn(model.free && "font-medium text-success")}>{price(model)}</span>
			</span>
		</CommandItem>
	);
}

/** A boxed list of settings rows, as on the Connectors page. */
function List({ children }: { children: ReactNode }) {
	return (
		<div className="flex flex-col divide-y divide-border overflow-hidden rounded-2xl border border-input bg-card">
			{children}
		</div>
	);
}

function Row({ className, children }: { className?: string; children: ReactNode }) {
	return (
		<div
			className={cn(
				"flex min-h-12 w-full items-center gap-3 px-4 py-3 text-left text-sm",
				className,
			)}
		>
			{children}
		</div>
	);
}

function RowMain({ title, children }: { title: ReactNode; children?: ReactNode }) {
	return (
		<span className="flex min-w-0 flex-1 flex-col gap-0.5">
			<b className="font-medium">{title}</b>
			{children ? (
				<span className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{children}</span>
			) : null}
		</span>
	);
}
