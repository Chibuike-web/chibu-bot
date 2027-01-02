"use client";

import {
	ChevronRightIcon,
	DownloadIcon,
	EllipsisIcon,
	FileIcon,
	FolderIcon,
	Trash2Icon,
	UploadIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { AnimatedCollapse } from "@/components/ui/animated-collapse";
import { Button } from "@/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

import {
	api,
	errorMessage,
	isRecord,
	redirectToLogin,
	redirectToWelcome,
	SignedOutError,
	workspaceHeaders,
} from "../api";
import { bytes, shortWhen } from "../format";
import { PromptDialog, type Prompt } from "../prompt-dialog";
import { ComputerState } from "./computer-state";

interface Entry {
	readonly name: string;
	readonly path: string;
	readonly kind: "file" | "directory" | "link" | "other";
	readonly bytes: number;
	readonly modifiedAt: string;
}

interface Listing {
	readonly path: string;
	readonly entries: readonly Entry[];
	readonly truncated: boolean;
}

type Folder =
	| { readonly kind: "loading" }
	| { readonly kind: "starting"; readonly detail: string }
	| { readonly kind: "off"; readonly message: string }
	| { readonly kind: "failed"; readonly message: string }
	| { readonly kind: "ready"; readonly listing: Listing };

type Preview =
	| { readonly kind: "loading" }
	| { readonly kind: "text"; readonly text: string }
	| { readonly kind: "image"; readonly url: string }
	| { readonly kind: "none"; readonly reason: string };

const ROOT = "/workspace";
const IMAGE = /\.(png|jpe?g|gif|webp)$/i;
const TEXT = /\.(txt|md|csv|tsv|json|log|ya?ml|toml|xml|html|css|m?js|tsx?|py|sh|sql|ini)$/i;
const MAX_PREVIEW_BYTES = 512 * 1024;

const listUrl = (path: string) => `/bot/v1/computer/files?path=${encodeURIComponent(path)}`;

const contentUrl = (path: string, download = false) =>
	`/bot/v1/computer/files/content?path=${encodeURIComponent(path)}${download ? "&download=1" : ""}`;

const parentOf = (path: string) =>
	path === ROOT ? ROOT : path.slice(0, path.lastIndexOf("/")) || ROOT;

const indent = (depth: number) => ({ paddingLeft: 8 + depth * 16 });

/**
 * The computer's files: everything under `/workspace` — what Bots made, what
 * they downloaded, and what the team shares — as a tree beside a preview.
 */
export function FilesApp({ onSettings }: { onSettings: () => void }) {
	const [root, setRoot] = useState<Folder>({ kind: "loading" });
	const [inside, setInside] = useState<ReadonlyMap<string, Listing | "loading" | "failed">>(
		new Map(),
	);
	const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
	const [notice, setNotice] = useState<string | null>(null);
	const [selected, setSelected] = useState<Entry | null>(null);
	const [preview, setPreview] = useState<Preview>({ kind: "loading" });
	const [prompt, setPrompt] = useState<Prompt | null>(null);
	const [busy, setBusy] = useState(false);
	const [reload, setReload] = useState(0);
	const picker = useRef<HTMLInputElement>(null);

	useEffect(() => {
		let cancelled = false;
		let timer: number | undefined;
		const load = async () => {
			try {
				const response = await api(listUrl(ROOT));
				const body: unknown = await response.json().catch(() => null);
				if (cancelled) return;
				if (response.status === 202) {
					setRoot({
						kind: "starting",
						detail:
							isRecord(body) && typeof body.detail === "string"
								? body.detail
								: "The computer is starting…",
					});
					timer = window.setTimeout(() => void load(), 4_000);
					return;
				}
				if (response.ok) {
					setRoot({ kind: "ready", listing: body as Listing });
					return;
				}
				const message =
					isRecord(body) && typeof body.error === "string"
						? body.error
						: "Could not open this folder.";
				if (isRecord(body) && body.mode === "unavailable") {
					setRoot({ kind: "off", message });
					timer = window.setTimeout(() => void load(), 8_000);
				} else {
					setRoot({ kind: "failed", message });
				}
			} catch (caught) {
				if (!(caught instanceof SignedOutError) && !cancelled)
					setRoot({ kind: "off", message: "Could not reach the computer." });
			}
		};
		void load();
		return () => {
			cancelled = true;
			window.clearTimeout(timer);
		};
	}, [reload]);

	useEffect(() => {
		if (selected === null) return;
		if (IMAGE.test(selected.name)) {
			setPreview({ kind: "image", url: contentUrl(selected.path) });
			return;
		}
		if (!TEXT.test(selected.name)) {
			setPreview({ kind: "none", reason: "No preview for this kind of file." });
			return;
		}
		if (selected.bytes > MAX_PREVIEW_BYTES) {
			setPreview({ kind: "none", reason: "Too large to preview. Download it instead." });
			return;
		}
		let cancelled = false;
		setPreview({ kind: "loading" });
		void (async () => {
			try {
				const response = await api(contentUrl(selected.path));
				const text = response.ok
					? await response.text()
					: await errorMessage(response, "Could not open this file.");
				if (!cancelled)
					setPreview(response.ok ? { kind: "text", text } : { kind: "none", reason: text });
			} catch (caught) {
				if (!(caught instanceof SignedOutError) && !cancelled)
					setPreview({ kind: "none", reason: "Could not open this file." });
			}
		})();
		return () => {
			cancelled = true;
		};
	}, [selected]);

	const reloadRoot = () => setReload((count) => count + 1);

	const loadInside = async (path: string) => {
		try {
			const response = await api(listUrl(path));
			const listing = response.ok ? ((await response.json()) as Listing) : "failed";
			setInside((current) => new Map(current).set(path, listing));
		} catch (caught) {
			if (!(caught instanceof SignedOutError))
				setInside((current) => new Map(current).set(path, "failed"));
		}
	};

	const refresh = (path: string) => (path === ROOT ? reloadRoot() : void loadInside(path));

	const toggle = (folder: Entry) => {
		const next = new Set(open);
		if (next.has(folder.path)) {
			next.delete(folder.path);
		} else {
			next.add(folder.path);
			if (!inside.has(folder.path)) {
				setInside((current) => new Map(current).set(folder.path, "loading"));
				void loadInside(folder.path);
			}
		}
		setOpen(next);
	};

	const upload = async (file: File) => {
		const folder = selected === null ? ROOT : parentOf(selected.path);
		setBusy(true);
		try {
			const response = await fetch(listUrl(`${folder}/${file.name}`), {
				method: "POST",
				body: file,
				credentials: "same-origin",
				headers: { ...workspaceHeaders(), "content-type": "application/octet-stream" },
			});
			if (response.status === 401) {
				redirectToWelcome();
				return;
			}
			if (response.status === 503) {
				redirectToLogin();
				return;
			}
			if (response.ok) refresh(folder);
			else setNotice(await errorMessage(response, "Upload failed."));
		} catch {
			setNotice("Upload failed.");
		} finally {
			setBusy(false);
		}
	};

	const remove = async (entry: Entry): Promise<string | null> => {
		try {
			const response = await api(listUrl(entry.path), {
				method: "DELETE",
				body: JSON.stringify({ confirm: entry.name }),
			});
			if (!response.ok) return await errorMessage(response, "Could not delete that.");
			if (selected?.path === entry.path || selected?.path.startsWith(`${entry.path}/`))
				setSelected(null);
			refresh(parentOf(entry.path));
			return null;
		} catch (caught) {
			return caught instanceof SignedOutError ? null : "Could not delete that.";
		}
	};

	const askDelete = (entry: Entry) =>
		setPrompt({
			title: `Delete ${entry.name}?`,
			description:
				entry.kind === "directory"
					? "The folder and everything in it are removed from the team's computer for every Bot, and can't be brought back."
					: "It's removed from the team's computer for every Bot, and can't be brought back.",
			confirm: "Delete",
			danger: true,
			onConfirm: () => remove(entry),
		});

	const branch = (entries: readonly Entry[], depth: number) => (
		<ul className="m-0 flex list-none flex-col gap-px p-0">
			{entries.map((entry) => {
				const folder = entry.kind === "directory";
				const expanded = folder && open.has(entry.path);
				return (
					<li key={entry.path}>
						<div className="group/row relative">
							<button
								type="button"
								className={cn(
									"flex h-8 w-full items-center gap-1.5 rounded-md pr-2 text-left group-hover/row:bg-accent group-has-data-popup-open/row:bg-accent",
									selected?.path === entry.path &&
										"bg-selected group-hover/row:bg-selected group-has-data-popup-open/row:bg-selected",
								)}
								style={indent(depth)}
								aria-expanded={folder ? expanded : undefined}
								onClick={() => (folder ? toggle(entry) : setSelected(entry))}
							>
								<ChevronRightIcon
									className={cn(
										"size-3.5 flex-none text-muted-foreground transition-transform",
										!folder && "invisible",
										expanded && "rotate-90",
									)}
								/>
								{folder ? (
									<FolderIcon className="size-4 flex-none text-muted-foreground" />
								) : (
									<FileIcon className="size-4 flex-none text-muted-foreground" />
								)}
								<span className="min-w-0 flex-1 truncate pl-0.5">{entry.name}</span>
								{folder ? null : (
									<span className="flex-none text-muted-foreground group-hover/row:invisible group-has-focus-visible/row:invisible group-has-data-popup-open/row:invisible">
										{bytes(entry.bytes)}
									</span>
								)}
							</button>
							<DropdownMenu>
								<DropdownMenuTrigger
									render={
										<Button
											variant="ghost"
											size="icon"
											className="absolute top-1/2 right-1 size-6 -translate-y-1/2 rounded-md text-muted-foreground opacity-0 transition-none group-hover/row:opacity-100 group-has-focus-visible/row:opacity-100 data-popup-open:bg-selected data-popup-open:text-foreground data-popup-open:opacity-100"
											aria-label={`Options for ${entry.name}`}
										/>
									}
								>
									<EllipsisIcon />
								</DropdownMenuTrigger>
								<DropdownMenuContent align="end" className="w-44">
									{folder ? null : (
										<>
											<DropdownMenuItem
												render={<a href={contentUrl(entry.path, true)} download={entry.name} />}
											>
												<DownloadIcon /> Download
											</DropdownMenuItem>
											<DropdownMenuSeparator />
										</>
									)}
									<DropdownMenuItem variant="destructive" onClick={() => askDelete(entry)}>
										<Trash2Icon /> Delete
									</DropdownMenuItem>
								</DropdownMenuContent>
							</DropdownMenu>
						</div>
						{expanded ? contents(entry.path, depth + 1) : null}
					</li>
				);
			})}
		</ul>
	);

	const contents = (path: string, depth: number) => {
		const listing = inside.get(path);
		const hint = "flex h-8 items-center pr-2 text-muted-foreground";
		if (listing === undefined || listing === "loading")
			return (
				<p className={hint} style={indent(depth + 1)}>
					Loading…
				</p>
			);
		if (listing === "failed")
			return (
				<AnimatedCollapse>
					<p className={hint} style={indent(depth + 1)}>
						Could not open this folder.
					</p>
				</AnimatedCollapse>
			);
		if (listing.entries.length === 0)
			return (
				<p className={hint} style={indent(depth + 1)}>
					Empty
				</p>
			);
		return branch(listing.entries, depth);
	};

	const listing = root.kind === "ready" ? root.listing : null;

	return (
		<div className="absolute inset-0 flex bg-background text-sm flex-col sm:flex-row">
			{root.kind === "starting" ? (
				<ComputerState loading title="Starting the computer" detail={root.detail} />
			) : null}
			{root.kind === "off" ? (
				<ComputerState title="The computer is off" detail={root.message}>
					<Button size="sm" onClick={reloadRoot}>
						Try again
					</Button>
					<Button size="sm" variant="secondary" onClick={onSettings}>
						Open settings
					</Button>
				</ComputerState>
			) : null}
			{root.kind === "failed" ? (
				<ComputerState title="Could not open this folder" detail={root.message}>
					<Button size="sm" onClick={reloadRoot}>
						Try again
					</Button>
				</ComputerState>
			) : null}

			{root.kind === "loading" || listing !== null ? (
				<>
					<aside className="flex min-h-0 w-full flex-1 flex-col border-r-0 border-border bg-panel sm:min-h-auto sm:w-80 sm:flex-none sm:border-r">
						<div className="flex h-11 flex-none items-center gap-2 border-b border-border pr-2 pl-4">
							<span className="flex-1 font-medium">workspace</span>
							<Button
								variant="ghost"
								size="icon"
								className="size-7 rounded-lg text-muted-foreground hover:text-foreground"
								aria-label="Upload"
								title="Upload"
								disabled={busy || listing === null}
								onClick={() => picker.current?.click()}
							>
								<UploadIcon />
							</Button>
							<input
								ref={picker}
								type="file"
								hidden
								onChange={(event) => {
									const file = event.target.files?.[0];
									event.target.value = "";
									if (file !== undefined) void upload(file);
								}}
							/>
						</div>
						<AnimatedCollapse>
							{notice ? (
								<p
									role="alert"
									className="m-0 flex-none border-b border-border px-4 py-2 text-destructive"
								>
									{notice}
								</p>
							) : null}
						</AnimatedCollapse>
						<div className="min-h-0 flex-1 overflow-y-auto p-1.5">
							{listing === null ? (
								<ul className="m-0 list-none p-0" aria-busy="true" aria-label="Loading folder">
									{["w-28", "w-40", "w-24", "w-36", "w-32", "w-44"].map((width) => (
										<li key={width} className="flex h-8 items-center gap-2.5 px-2">
											<Skeleton className="size-4" />
											<Skeleton className={cn("h-2.5", width)} />
										</li>
									))}
								</ul>
							) : (
								branch(listing.entries, 0)
							)}
							{listing?.entries.length === 0 ? (
								<p className="p-2.5 text-muted-foreground">This folder is empty.</p>
							) : null}
							{listing?.truncated ? (
								<p className="p-2.5 text-muted-foreground">Showing the first 1,000 items.</p>
							) : null}
						</div>
					</aside>

					<section
						className={cn(
							"flex max-h-[55%] min-w-0 flex-none flex-col border-t border-border sm:max-h-none sm:flex-1 sm:border-t-0",
							selected === null && "hidden sm:flex",
						)}
						aria-label="Preview"
					>
						{selected === null ? (
							<p className="m-auto text-muted-foreground">Pick a file to see it here.</p>
						) : (
							<>
								<div className="flex h-11 flex-none items-center gap-3 border-b border-border px-4">
									<b className="min-w-0 truncate font-medium">{selected.name}</b>
									<span className="flex-none text-muted-foreground">{`${bytes(selected.bytes)} · ${shortWhen(selected.modifiedAt)}`}</span>
								</div>
								<div className="min-h-0 flex-1 overflow-auto px-5 py-4">
									{preview.kind === "text" ? (
										<pre className="m-0 font-mono text-sm leading-relaxed [overflow-wrap:anywhere] whitespace-pre-wrap">
											{preview.text}
										</pre>
									) : null}
									{/* Served sandboxed from the computer; next/image cannot fetch it with the session. */}
									{preview.kind === "image" ? (
										<img className="max-w-full rounded-md" src={preview.url} alt={selected.name} />
									) : null}
									<AnimatedCollapse>
										{preview.kind === "none" ? (
											<p className="m-0 text-muted-foreground">{preview.reason}</p>
										) : null}
									</AnimatedCollapse>
									{preview.kind === "loading" ? (
										<p className="m-0 text-muted-foreground">Loading…</p>
									) : null}
								</div>
							</>
						)}
					</section>
				</>
			) : null}

			<PromptDialog prompt={prompt} onClose={() => setPrompt(null)} />
		</div>
	);
}
