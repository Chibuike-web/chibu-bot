"use client";

import { ChevronLeftIcon, FileIcon, FolderIcon, UploadIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

import { api, errorMessage, isRecord, redirectToLogin, SignedOutError } from "../api";
import { bytes, shortWhen } from "../format";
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

const contentUrl = (path: string, download = false) =>
	`/bot/v1/computer/files/content?path=${encodeURIComponent(path)}${download ? "&download=1" : ""}`;

const parentOf = (path: string) =>
	path === ROOT ? ROOT : path.slice(0, path.lastIndexOf("/")) || ROOT;

/**
 * The computer's files: everything under `/workspace` — what Bots made, what
 * they downloaded, and what the team shares.
 */
export function FilesApp({ onSettings }: { onSettings: () => void }) {
	const [path, setPath] = useState(ROOT);
	const [folder, setFolder] = useState<Folder>({ kind: "loading" });
	const [notice, setNotice] = useState<string | null>(null);
	const [selected, setSelected] = useState<Entry | null>(null);
	const [preview, setPreview] = useState<Preview>({ kind: "loading" });
	const [confirm, setConfirm] = useState("");
	const [busy, setBusy] = useState(false);
	const [reload, setReload] = useState(0);
	const picker = useRef<HTMLInputElement>(null);

	useEffect(() => {
		let cancelled = false;
		let timer: number | undefined;
		const load = async () => {
			try {
				const response = await api(`/bot/v1/computer/files?path=${encodeURIComponent(path)}`);
				const body: unknown = await response.json().catch(() => null);
				if (cancelled) return;
				if (response.status === 202) {
					setFolder({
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
					setFolder({ kind: "ready", listing: body as Listing });
					return;
				}
				const message =
					isRecord(body) && typeof body.error === "string"
						? body.error
						: "Could not open this folder.";
				if (isRecord(body) && body.mode === "unavailable") {
					setFolder({ kind: "off", message });
					timer = window.setTimeout(() => void load(), 8_000);
				} else {
					setFolder({ kind: "failed", message });
				}
			} catch (caught) {
				if (!(caught instanceof SignedOutError) && !cancelled)
					setFolder({ kind: "off", message: "Could not reach the computer." });
			}
		};
		setSelected(null);
		setFolder({ kind: "loading" });
		setNotice(null);
		void load();
		return () => {
			cancelled = true;
			window.clearTimeout(timer);
		};
	}, [path, reload]);

	useEffect(() => {
		setConfirm("");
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

	const reloadFolder = () => setReload((count) => count + 1);

	const upload = async (file: File) => {
		setBusy(true);
		try {
			const target = `${listing?.path ?? path}/${file.name}`;
			const response = await fetch(`/bot/v1/computer/files?path=${encodeURIComponent(target)}`, {
				method: "POST",
				body: file,
				credentials: "same-origin",
				headers: { "content-type": "application/octet-stream" },
			});
			if (response.status === 401) {
				redirectToLogin();
				return;
			}
			if (response.ok) reloadFolder();
			else setNotice(await errorMessage(response, "Upload failed."));
		} catch {
			setNotice("Upload failed.");
		} finally {
			setBusy(false);
		}
	};

	const remove = async (entry: Entry) => {
		setBusy(true);
		try {
			const response = await api(`/bot/v1/computer/files?path=${encodeURIComponent(entry.path)}`, {
				method: "DELETE",
				body: JSON.stringify({ confirm }),
			});
			if (response.ok) reloadFolder();
			else setNotice(await errorMessage(response, "Could not delete that."));
		} catch (caught) {
			if (!(caught instanceof SignedOutError)) setNotice("Could not delete that.");
		} finally {
			setBusy(false);
		}
	};

	const listing = folder.kind === "ready" ? folder.listing : null;
	const shown = listing?.path ?? path;
	const crumbs = shown
		.split("/")
		.filter((segment) => segment !== "")
		.map((segment, index, all) => ({
			label: segment,
			path: `/${all.slice(0, index + 1).join("/")}`,
		}));

	return (
		<div className="absolute inset-0 flex flex-col bg-card text-sm">
			<div className="flex h-10 flex-none items-center gap-1.5 border-b border-border px-2.5">
				<Button
					variant="ghost"
					size="icon"
					className="text-muted-foreground hover:text-foreground disabled:opacity-30"
					aria-label="Up one folder"
					disabled={shown === ROOT}
					onClick={() => setPath(parentOf(shown))}
				>
					<ChevronLeftIcon />
				</Button>
				<nav
					className="flex min-w-0 items-center overflow-hidden whitespace-nowrap"
					aria-label="Folder"
				>
					{crumbs.map((crumb, index) => (
						<span key={crumb.path}>
							{index === 0 ? null : <span className="text-muted-foreground/50">/</span>}
							<button
								type="button"
								className="rounded-md px-1.5 py-1 text-muted-foreground enabled:hover:bg-accent enabled:hover:text-foreground"
								disabled={crumb.path.length < ROOT.length}
								onClick={() => setPath(crumb.path)}
							>
								{crumb.label}
							</button>
						</span>
					))}
				</nav>
				<span className="flex-1" />
				<Button
					variant="secondary"
					size="sm"
					disabled={busy || listing === null}
					onClick={() => picker.current?.click()}
				>
					<UploadIcon data-icon="inline-start" /> Upload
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

			{notice ? (
				<p className="m-0 flex-none border-b border-border px-4 py-2 text-xs text-destructive">
					{notice}
				</p>
			) : null}

			<div className="flex min-h-0 flex-1 flex-col">
				{folder.kind === "loading" ? (
					<ul className="m-0 flex-1 list-none p-1.5" aria-busy="true" aria-label="Loading folder">
						{["w-40", "w-64", "w-28", "w-48", "w-32", "w-56"].map((width) => (
							<li
								key={width}
								className="grid grid-cols-[18px_minmax(0,1fr)_64px] items-center gap-2.5 px-2 py-2"
							>
								<Skeleton className="size-4" />
								<Skeleton className={cn("h-2.5 max-w-full", width)} />
								<Skeleton className="ml-auto h-2.5 w-10" />
							</li>
						))}
					</ul>
				) : null}
				{folder.kind === "starting" ? (
					<ComputerState loading title="Starting the computer" detail={folder.detail} />
				) : null}
				{folder.kind === "off" ? (
					<ComputerState title="The computer is off" detail={folder.message}>
						<Button size="sm" onClick={reloadFolder}>
							Try again
						</Button>
						<Button size="sm" variant="secondary" onClick={onSettings}>
							Open settings
						</Button>
					</ComputerState>
				) : null}
				{folder.kind === "failed" ? (
					<ComputerState title="Could not open this folder" detail={folder.message}>
						<Button size="sm" onClick={reloadFolder}>
							Try again
						</Button>
					</ComputerState>
				) : null}
				{listing !== null ? (
					<ul className="m-0 min-h-0 flex-1 list-none overflow-y-auto p-1.5">
						{listing.entries.map((entry) => (
							<li key={entry.path}>
								<button
									type="button"
									className={cn(
										"grid w-full grid-cols-[18px_minmax(0,1fr)_64px] items-center gap-2.5 rounded-md px-2 py-1.5 text-left hover:bg-accent",
										selected?.path === entry.path && "bg-secondary hover:bg-secondary",
									)}
									onClick={() =>
										entry.kind === "directory" ? setPath(entry.path) : setSelected(entry)
									}
								>
									{entry.kind === "directory" ? (
										<FolderIcon className="size-4" />
									) : (
										<FileIcon className="size-4" />
									)}
									<span className="truncate">{entry.name}</span>
									<span className="text-right text-xs text-muted-foreground">
										{entry.kind === "directory" ? "" : bytes(entry.bytes)}
									</span>
								</button>
							</li>
						))}
						{listing.entries.length === 0 ? (
							<li className="p-2.5 text-muted-foreground">This folder is empty.</li>
						) : null}
						{listing.truncated ? (
							<li className="p-2.5 text-muted-foreground">Showing the first 1,000 items.</li>
						) : null}
					</ul>
				) : null}

				{selected ? (
					<aside
						className="flex max-h-[55%] min-h-0 flex-none flex-col border-t border-border"
						aria-label="Preview"
					>
						<div className="border-b border-border px-3 py-2.5">
							<b className="block font-medium [overflow-wrap:anywhere]">{selected.name}</b>
							<span className="text-xs text-muted-foreground">{`${bytes(selected.bytes)} · ${shortWhen(selected.modifiedAt)}`}</span>
						</div>
						<div className="min-h-0 flex-1 overflow-auto px-3 py-2.5">
							{preview.kind === "text" ? (
								<pre className="m-0 font-mono text-xs leading-normal [overflow-wrap:anywhere] whitespace-pre-wrap">
									{preview.text}
								</pre>
							) : null}
							{/* Served sandboxed from the computer; next/image cannot fetch it with the session. */}
							{preview.kind === "image" ? (
								<img className="max-w-full rounded-md" src={preview.url} alt={selected.name} />
							) : null}
							{preview.kind === "none" ? (
								<p className="m-0 text-xs text-muted-foreground">{preview.reason}</p>
							) : null}
							{preview.kind === "loading" ? (
								<p className="m-0 text-xs text-muted-foreground">Loading…</p>
							) : null}
						</div>
						<div className="flex flex-wrap items-center gap-1.5 border-t border-border px-3 py-2.5">
							<a
								className={buttonVariants({ variant: "secondary", size: "sm" })}
								href={contentUrl(selected.path, true)}
								download={selected.name}
							>
								Download
							</a>
							<Input
								className="h-7 min-w-[120px] flex-1 rounded-md bg-muted px-2 text-xs md:text-xs"
								value={confirm}
								aria-label={`Type ${selected.name} to delete it`}
								placeholder={`Type ${selected.name} to delete`}
								onChange={(event) => setConfirm(event.target.value)}
							/>
							<Button
								variant="destructive"
								size="sm"
								disabled={busy || confirm !== selected.name}
								onClick={() => void remove(selected)}
							>
								Delete
							</Button>
						</div>
					</aside>
				) : null}
			</div>
		</div>
	);
}
