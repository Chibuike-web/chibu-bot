"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { Drawer } from "@base-ui/react/drawer";
import {
	ArrowUpIcon,
	ChevronLeftIcon,
	ChevronRightIcon,
	LayoutGridIcon,
	LightbulbIcon,
	MicIcon,
	PaperclipIcon,
	PlusIcon,
	SettingsIcon,
	SquareIcon,
} from "lucide-react";
import { MotionConfig, motion } from "motion/react";

import { AnimatedCollapse } from "@/components/ui/animated-collapse";
import { Button } from "@/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuSub,
	DropdownMenuSubContent,
	DropdownMenuSubTrigger,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useMeasure } from "@/hooks/use-measure";
import { useMediaQuery } from "@/hooks/use-media-query";
import { cn } from "@/lib/utils";

import type { CatalogEntry } from "../../agent/lib/catalog";
import {
	api,
	errorMessage,
	redirectToLogin,
	redirectToWelcome,
	SignedOutError,
	workspaceHeaders,
} from "./api";
import { Avatar } from "./avatar";
import { BrandMark } from "./brands";
import { mentionChoices, typedMention, useTeam } from "./mentions";
import { sendMessage, prewarmRoom, cancelTurn, type RoomStore } from "./room-store";
import { suggestionsFor } from "./suggestions";
import type { Member } from "./types";
import { signInAddress } from "./sign-in-address";

interface Dictated extends ArrayLike<{ readonly transcript: string }> {
	readonly isFinal: boolean;
}
interface Dictation {
	lang: string;
	continuous: boolean;
	interimResults: boolean;
	onresult:
		| ((event: { readonly resultIndex: number; readonly results: ArrayLike<Dictated> }) => void)
		| null;
	onstart: (() => void) | null;
	onerror: ((event: { readonly error: string }) => void) | null;
	onend: (() => void) | null;
	start(): void;
	stop(): void;
	abort(): void;
}
type DictationConstructor = new () => Dictation;

interface App {
	readonly id: string;
	readonly label: string;
	readonly catalog: string | null;
	readonly url: string;
	readonly enabled: boolean;
}

function dictationApi(): DictationConstructor | undefined {
	const scope = window as unknown as {
		SpeechRecognition?: DictationConstructor;
		webkitSpeechRecognition?: DictationConstructor;
	};
	return scope.SpeechRecognition ?? scope.webkitSpeechRecognition;
}

const ONE_LINE_PX = 36;

export function Composer({
	member,
	live,
	offering,
	store,
}: {
	member: Member;
	live: boolean;
	offering: boolean;
	store: RoomStore;
}) {
	const [text, setText] = useState("");
	const [menuOpen, setMenuOpen] = useState(false);
	const [inside, setInside] = useState(false);
	const [sub, setSub] = useState<"apps" | "suggestions">("suggestions");
	const [apps, setApps] = useState<readonly App[] | null>(null);
	const [catalog, setCatalog] = useState<readonly CatalogEntry[]>([]);
	const [menuViewRef, menuView] = useMeasure<HTMLDivElement>();
	const [subViewRef, subView] = useMeasure<HTMLDivElement>();
	const backRef = useRef<HTMLButtonElement>(null);
	const appsRef = useRef<HTMLButtonElement>(null);
	const suggestionsRef = useRef<HTMLButtonElement>(null);
	const [uploading, setUploading] = useState(false);
	const [notice, setNotice] = useState<string | null>(null);
	const [listening, setListening] = useState(false);
	const [expanded, setExpanded] = useState(false);
	const isMobile = useMediaQuery("(width < 40rem)");
	const area = useRef<HTMLTextAreaElement>(null);
	const picker = useRef<HTMLInputElement>(null);
	const recognition = useRef<Dictation | null>(null);
	const keepListening = useRef(false);
	const Recognition = dictationApi();
	const team = useTeam();
	const [caret, setCaret] = useState(0);
	const [pick, setPick] = useState(0);
	const [tagClosed, setTagClosed] = useState<number | null>(null);
	// Read from the box itself: a stale caret would put the tag in the wrong place.
	const tagAt = (value: string, at: number) => {
		if (/^[\p{L}\p{N}_]/u.test(value.slice(at))) return null;
		const found = typedMention(value, at);
		return found === null || tagClosed === found.start ? null : found;
	};
	const typed = tagAt(text, caret);
	const choices = typed === null ? [] : mentionChoices(team, typed.query, member.id);
	const tagging = typed !== null && choices.length > 0;

	const insertTag = (chosen: Member) => {
		const element = area.current;
		const value = element?.value ?? text;
		const at = element?.selectionStart ?? caret;
		const live = tagAt(value, at);
		if (live === null) return;
		const before = value.slice(0, live.start);
		const after = value.slice(at);
		const tag = `@${chosen.name} `;
		setText(`${before}${tag}${after.replace(/^\s+/, "")}`);
		const next = before.length + tag.length;
		setCaret(next);
		setPick(0);
		requestAnimationFrame(() => {
			area.current?.focus();
			area.current?.setSelectionRange(next, next);
		});
	};

	useEffect(() => {
		if (window.innerWidth >= 640) area.current?.focus({ preventScroll: true });
	}, []);

	useEffect(
		() => () => {
			keepListening.current = false;
			recognition.current?.stop();
		},
		[],
	);

	useEffect(() => {
		if (notice === null) return;
		const timer = window.setTimeout(() => setNotice(null), 8_000);
		return () => window.clearTimeout(timer);
	}, [notice]);

	// Collapse only when empty: the wider row would make text near the limit flip back and forth.
	useLayoutEffect(() => {
		const wrapped = area.current !== null && area.current.scrollHeight > ONE_LINE_PX;
		if (listening || wrapped) setExpanded(true);
		else if (text === "") setExpanded(false);
	}, [text, listening]);

	const send = async (value: string) => {
		const message = value.trim();
		if (message === "") return;
		// Not stop(): its last result would put the sent words back in the box.
		keepListening.current = false;
		recognition.current?.abort();
		setText("");
		setCaret(0);
		setMenuOpen(false);
		await sendMessage(store, message);
	};

	// The focused row turns inert, so focus must move or it is lost.
	const openSub = (next: "apps" | "suggestions") => {
		flushSync(() => {
			setSub(next);
			setInside(true);
		});
		backRef.current?.focus();
	};
	const closeSub = () => {
		flushSync(() => setInside(false));
		(sub === "apps" ? appsRef : suggestionsRef).current?.focus();
	};

	const loadApps = async () => {
		try {
			const response = await api("/bot/v1/connectors");
			const body = (await response.json().catch(() => null)) as {
				connectors?: App[];
				catalog?: CatalogEntry[];
			} | null;
			if (response.ok && body?.connectors) {
				setApps(body.connectors);
				setCatalog(body.catalog ?? []);
			} else setNotice("Could not load your apps.");
		} catch (caught) {
			if (!(caught instanceof SignedOutError)) setNotice("Could not load your apps.");
		}
	};

	const openMenu = (open: boolean) => {
		setMenuOpen(open);
		if (open) void loadApps();
	};

	const switchApp = async (app: App, enabled: boolean) => {
		const setEnabled = (value: boolean) =>
			setApps(
				(current) =>
					current?.map((entry) => (entry.id === app.id ? { ...entry, enabled: value } : entry)) ??
					null,
			);
		const fallback = `Could not switch ${app.label} ${enabled ? "on" : "off"}.`;
		setEnabled(enabled);
		try {
			const response = await api(`/bot/v1/connectors/${encodeURIComponent(app.id)}`, {
				method: "PATCH",
				body: JSON.stringify({ enabled }),
			});
			if (response.ok) return;
			setNotice(await errorMessage(response, fallback));
		} catch (caught) {
			if (caught instanceof SignedOutError) return;
			setNotice(fallback);
		}
		setEnabled(!enabled);
	};

	const openConnectors = async (entry?: CatalogEntry) => {
		setMenuOpen(false);
		if (entry?.key.kind !== "oauth") {
			window.location.assign(entry === undefined ? "#connectors" : `#connectors/add/${entry.id}`);
			return;
		}

		const fallback = `Could not connect ${entry.label}.`;
		try {
			const url = await signInAddress(entry.id);
			if (url === null) setNotice(fallback);
			else window.location.assign(url);
		} catch (caught) {
			if (!(caught instanceof SignedOutError)) setNotice(fallback);
		}
	};

	const chooseFiles = () => {
		setMenuOpen(false);
		picker.current?.click();
	};

	const addFiles = async (files: File[]) => {
		setUploading(true);
		setNotice(null);
		const added: string[] = [];
		try {
			for (const file of files) {
				const path = `/workspace/${file.name}`;
				const response = await fetch(`/bot/v1/computer/files?path=${encodeURIComponent(path)}`, {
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
				if (!response.ok) {
					setNotice(await errorMessage(response, `Couldn't add ${file.name}.`));
					break;
				}
				added.push(path);
			}
		} catch {
			setNotice("Couldn't add the files.");
		} finally {
			setUploading(false);
			if (added.length > 0) {
				setText((current) => `${current}${current.trim() === "" ? "" : " "}${added.join(" ")} `);
				area.current?.focus();
			}
		}
	};

	const dictate = () => {
		if (recognition.current !== null) {
			keepListening.current = false;
			recognition.current.stop();
			return;
		}
		if (Recognition === undefined) return;
		const session = new Recognition();
		let settled = "";
		let shown = "";
		session.lang = navigator.language;
		session.continuous = true;
		session.interimResults = true;
		session.onstart = () => {
			shown = area.current?.value ?? "";
			settled = /\S$/.test(shown) ? `${shown} ` : shown;
			setListening(true);
		};
		session.onresult = (event) => {
			const written = area.current?.value ?? "";
			if (written !== shown) settled = written;
			let hearing = "";
			for (const result of Array.from(event.results).slice(event.resultIndex)) {
				const words = result[0]?.transcript ?? "";
				if (result.isFinal) settled += words;
				else hearing += words;
			}
			shown = settled + hearing;
			// The next result compares the box with this text, so it must be in the box by then.
			flushSync(() => setText(shown));
		};
		session.onerror = (event) => {
			if (event.error === "no-speech") return;
			keepListening.current = false;
			switch (event.error) {
				case "aborted":
					return;
				case "not-allowed":
				case "service-not-allowed":
					setNotice(
						"Your browser is blocking dictation. Allow the microphone for this site, or try another browser such as Chrome.",
					);
					return;
				case "audio-capture":
					setNotice("Could not find a microphone. Check that one is connected.");
					return;
				case "network":
					setNotice(
						"Could not reach your browser's dictation service. Check your connection, or try another browser such as Chrome.",
					);
					return;
				default:
					setNotice("Dictation stopped. Try again.");
			}
		};
		const finish = () => {
			recognition.current = null;
			setListening(false);
		};
		session.onend = () => {
			if (!keepListening.current) {
				finish();
				return;
			}
			// Browsers end a long silence themselves. Without the wait, one that keeps ending would loop.
			window.setTimeout(() => {
				if (keepListening.current) session.start();
				else finish();
			}, 300);
		};
		recognition.current = session;
		keepListening.current = true;
		setNotice(null);
		session.start();
	};

	const hasText = text.trim() !== "";

	const picked = Math.min(pick, choices.length - 1);
	const suggestions = suggestionsFor(member);
	const subTitle = sub === "apps" ? "Apps" : "Suggestions";
	const noApps = apps !== null && apps.length === 0;
	const offered =
		apps === null
			? []
			: catalog.filter((entry) => !apps.some((app) => app.catalog === entry.id)).slice(0, 3);
	const hasConnectedApps = Boolean(apps?.length);
	const hasOfferedApps = offered.length > 0;
	const plusButton = (
		<Button
			type="button"
			variant="ghost"
			size="icon"
			className="bg-secondary hover:bg-selected data-popup-open:bg-selected"
			aria-label="Add files, apps or a suggestion"
			disabled={uploading}
		/>
	);
	const sheetRow =
		"flex min-h-9 w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm outline-none active:bg-accent focus-visible:bg-accent [&_svg]:size-4 [&_svg]:flex-none [&_svg]:text-muted-foreground";

	return (
		<div className="flex-none">
			<AnimatedCollapse>
				{notice ? (
					<p className="mx-auto mb-2 max-w-[760px] px-3 text-sm text-destructive" role="alert">
						{notice}
					</p>
				) : null}
			</AnimatedCollapse>
			<form
				className={cn(
					"composer relative mx-auto flex max-w-[760px] items-end gap-2 rounded-3xl bg-composer p-1.5 shadow-composer transition-shadow duration-150 focus-within:shadow-composer-focus",
					expanded && "flex-wrap",
				)}
				autoComplete="off"
				onSubmit={(event) => {
					event.preventDefault();
					void send(text);
				}}
			>
				{tagging ? (
					<div
						className="mention-menu absolute bottom-[calc(100%+8px)] left-0 z-20 w-[min(320px,100%)] rounded-xl bg-popover p-1 text-popover-foreground shadow-float"
						role="listbox"
						aria-label="Tag a teammate"
					>
						<h4 className="px-2 py-1.5 text-xs font-medium text-faint">Tag a teammate</h4>
						{choices.map((choice, index) => (
							<button
								key={choice.id}
								type="button"
								role="option"
								aria-selected={index === picked}
								className={cn(
									"flex h-8 w-full min-w-0 items-center gap-2 rounded-lg px-2 text-left",
									index === picked && "bg-accent text-accent-foreground",
								)}
								onPointerDown={(event) => event.preventDefault()}
								onPointerEnter={() => setPick(index)}
								onClick={() => insertTag(choice)}
							>
								<Avatar member={choice} size={20} />
								<span className="flex-none text-sm">{choice.name}</span>
								<span className="min-w-0 truncate text-sm text-faint">{choice.title}</span>
							</button>
						))}
					</div>
				) : null}
				{isMobile ? (
					<Drawer.Root
						open={menuOpen}
						onOpenChange={openMenu}
						onOpenChangeComplete={(open) => {
							if (!open) setInside(false);
						}}
						swipeDirection="down"
					>
						<Drawer.Trigger render={plusButton}>
							{uploading ? <Spinner /> : <PlusIcon />}
						</Drawer.Trigger>
						<Drawer.Portal>
							<Drawer.Backdrop className="fixed inset-0 z-50 bg-black/30 opacity-[calc(1_-_var(--drawer-swipe-progress))] transition-opacity duration-240 data-ending-style:opacity-0 data-starting-style:opacity-0" />
							<Drawer.Viewport className="fixed inset-0 z-50 flex touch-none items-end">
								<Drawer.Popup
									aria-label={inside ? subTitle : "Add to your message"}
									className="flex max-h-[85dvh] w-full translate-y-[max(0px,var(--drawer-swipe-movement-y))] touch-none flex-col rounded-t-3xl bg-panel pb-[max(1rem,env(safe-area-inset-bottom))] shadow-float outline-none transition-transform duration-240 ease-[cubic-bezier(0.2,0,0,1)] data-ending-style:translate-y-full data-starting-style:translate-y-full data-swiping:select-none data-swiping:duration-0"
								>
									<div className="flex h-4 flex-none items-center justify-center" aria-hidden>
										<span className="h-1 w-9 rounded-full bg-selected" />
									</div>
									<div className="min-h-0 flex-1 touch-auto overflow-y-auto">
										<div
											className="overflow-clip transition-[height] duration-250 ease-[cubic-bezier(0.2,0,0,1)] motion-reduce:transition-none"
											style={{
												height: (inside ? subView : menuView).height || undefined,
											}}
										>
											<div
												className={cn(
													"flex items-start transition-transform duration-400 ease-[cubic-bezier(0.2,0,0,1)] motion-reduce:transition-none",
													inside && "-translate-x-full",
												)}
											>
												<div
													ref={menuViewRef}
													inert={inside}
													className={cn(
														"w-full shrink-0 px-2 pt-1 transition-opacity duration-400",
														inside && "opacity-0",
													)}
												>
													<button type="button" className={sheetRow} onClick={chooseFiles}>
														<PaperclipIcon />
														Add files
													</button>
													<button
														ref={appsRef}
														type="button"
														className={sheetRow}
														onClick={() => openSub("apps")}
													>
														<LayoutGridIcon />
														<span className="flex-1">Apps</span>
														<ChevronRightIcon />
													</button>
													<button
														ref={suggestionsRef}
														type="button"
														className={sheetRow}
														onClick={() => openSub("suggestions")}
													>
														<LightbulbIcon />
														<span className="flex-1">Suggestions</span>
														<ChevronRightIcon />
													</button>
												</div>
												<div
													ref={subViewRef}
													inert={!inside}
													className={cn(
														"w-full shrink-0 px-2 pt-1 transition-opacity duration-400",
														!inside && "opacity-0",
													)}
												>
													<button
														ref={backRef}
														type="button"
														className={sheetRow}
														onClick={closeSub}
													>
														<ChevronLeftIcon />
														<span className="font-medium">{subTitle}</span>
													</button>
													{sub === "apps" ? (
														<>
															{apps?.map((app) => (
																<label key={app.id} className={cn(sheetRow, "min-h-11")}>
																	<span
																		className={cn(
																			"flex flex-1 items-center gap-3",
																			!app.enabled && "opacity-50",
																		)}
																	>
																		<BrandMark
																			brand={app.catalog}
																			label={app.label}
																			url={app.url}
																			size={24}
																		/>
																		{app.label}
																	</span>
																	<Switch
																		checked={app.enabled}
																		onCheckedChange={(enabled) => void switchApp(app, enabled)}
																	/>
																</label>
															))}
															{hasConnectedApps && hasOfferedApps ? (
																<hr className="my-1 border-border" />
															) : null}
															{offered.map((entry) => (
																<button
																	key={entry.id}
																	type="button"
																	className={cn(sheetRow, "min-h-11")}
																	onClick={() => openConnectors(entry)}
																>
																	<BrandMark brand={entry.id} label={entry.label} size={24} />
																	<span className="flex-1">{entry.label}</span>
																	<span className="text-muted-foreground">Connect</span>
																</button>
															))}
															{hasConnectedApps || hasOfferedApps ? (
																<hr className="my-1 border-border" />
															) : null}
															<button
																type="button"
																className={sheetRow}
																onClick={() => openConnectors()}
															>
																{noApps ? <PlusIcon /> : <SettingsIcon />}
																{noApps ? "Add an app" : "Manage apps"}
															</button>
														</>
													) : (
														suggestions.map((suggestion) => (
															<button
																key={suggestion}
																type="button"
																className={sheetRow}
																onClick={() => void send(suggestion)}
															>
																{suggestion}
															</button>
														))
													)}
												</div>
											</div>
										</div>
									</div>
								</Drawer.Popup>
							</Drawer.Viewport>
						</Drawer.Portal>
					</Drawer.Root>
				) : (
					<DropdownMenu open={menuOpen} onOpenChange={openMenu}>
						<DropdownMenuTrigger render={plusButton}>
							{uploading ? <Spinner /> : <PlusIcon />}
						</DropdownMenuTrigger>
						<DropdownMenuContent side="top" align="start" sideOffset={10} className="w-52">
							<DropdownMenuItem onClick={chooseFiles}>
								<PaperclipIcon />
								Add files
							</DropdownMenuItem>
							<DropdownMenuSub>
								<DropdownMenuSubTrigger>
									<LayoutGridIcon />
									Apps
								</DropdownMenuSubTrigger>
								<DropdownMenuSubContent
									className="w-60"
									sideOffset={10}
									align="end"
									alignOffset={-36}
								>
									{apps?.map((app) => (
										<DropdownMenuItem
											key={app.id}
											closeOnClick={false}
											aria-label={`${app.label}, ${app.enabled ? "on" : "off"}`}
											onClick={() => void switchApp(app, !app.enabled)}
										>
											<span
												className={cn(
													"flex flex-1 items-center gap-2",
													!app.enabled && "opacity-50",
												)}
											>
												<BrandMark brand={app.catalog} label={app.label} url={app.url} size={20} />
												{app.label}
											</span>
											<Switch
												checked={app.enabled}
												tabIndex={-1}
												aria-hidden
												className="pointer-events-none"
											/>
										</DropdownMenuItem>
									))}
									{hasConnectedApps && hasOfferedApps ? <DropdownMenuSeparator /> : null}
									{offered.map((entry) => (
										<DropdownMenuItem key={entry.id} onClick={() => openConnectors(entry)}>
											<span className="flex flex-1 items-center gap-2">
												<BrandMark brand={entry.id} label={entry.label} size={20} />
												{entry.label}
											</span>
											<span className="text-muted-foreground">Connect</span>
										</DropdownMenuItem>
									))}
									{hasConnectedApps || hasOfferedApps ? <DropdownMenuSeparator /> : null}
									<DropdownMenuItem onClick={() => openConnectors()}>
										{noApps ? <PlusIcon /> : <SettingsIcon />}
										{noApps ? "Add an app" : "Manage apps"}
									</DropdownMenuItem>
								</DropdownMenuSubContent>
							</DropdownMenuSub>
							<DropdownMenuSub>
								<DropdownMenuSubTrigger>
									<LightbulbIcon />
									Suggestions
								</DropdownMenuSubTrigger>
								<DropdownMenuSubContent
									className="w-[300px]"
									sideOffset={10}
									align="end"
									alignOffset={-4}
								>
									{suggestions.map((suggestion) => (
										<DropdownMenuItem
											key={suggestion}
											className="h-auto min-h-8 py-1.5 whitespace-normal"
											onClick={() => void send(suggestion)}
										>
											{suggestion}
										</DropdownMenuItem>
									))}
								</DropdownMenuSubContent>
							</DropdownMenuSub>
						</DropdownMenuContent>
					</DropdownMenu>
				)}
				<input
					ref={picker}
					type="file"
					multiple
					hidden
					onChange={(event) => {
						const files = Array.from(event.target.files ?? []);
						event.target.value = "";
						if (files.length > 0) void addFiles(files);
					}}
				/>
				<MotionConfig
					transition={{ type: "spring", duration: 0.25, bounce: 0 }}
					reducedMotion="user"
				>
					<motion.div
						layout="position"
						layoutDependency={expanded}
						className={cn("min-w-0 flex-1", expanded && "order-first basis-full")}
					>
						<Textarea
							ref={area}
							rows={1}
							enterKeyHint="send"
							value={text}
							className="field-sizing-content max-h-[200px] min-h-0 resize-none overflow-y-auto rounded-none border-0 bg-transparent px-2 py-1.5 text-sm leading-6 shadow-none placeholder:truncate placeholder:text-faint focus-visible:ring-0 md:text-sm dark:bg-transparent [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
							placeholder={offering ? "Ask for a change" : `Message ${member.name}`}
							onChange={(event) => {
								setText(event.target.value);
								if (event.target.value.trim() !== "") prewarmRoom(store);
								setCaret(event.target.selectionStart ?? event.target.value.length);
								setPick(0);
								setTagClosed(null);
							}}
							onSelect={(event) => setCaret(event.currentTarget.selectionStart ?? 0)}
							onKeyUp={(event) => setCaret(event.currentTarget.selectionStart ?? 0)}
							onClick={(event) => setCaret(event.currentTarget.selectionStart ?? 0)}
							onKeyDown={(event) => {
								const liveTag = tagAt(
									event.currentTarget.value,
									event.currentTarget.selectionStart ?? 0,
								);
								if (tagging && liveTag !== null) {
									if (event.key === "ArrowDown" || event.key === "ArrowUp") {
										event.preventDefault();
										setPick(
											(current) =>
												(current + (event.key === "ArrowDown" ? 1 : choices.length - 1)) %
												choices.length,
										);
										return;
									}
									if (
										(event.key === "Enter" || event.key === "Tab") &&
										!event.nativeEvent.isComposing
									) {
										event.preventDefault();
										const chosen = choices[picked];
										if (chosen !== undefined) insertTag(chosen);
										return;
									}
									if (event.key === "Escape") {
										event.preventDefault();
										setTagClosed(liveTag.start);
										return;
									}
								}
								if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
									event.preventDefault();
									void send(text);
								}
							}}
						/>
					</motion.div>
				</MotionConfig>
				<div className="ml-auto flex gap-2">
					{Recognition !== undefined ? (
						<Button
							type="button"
							variant="ghost"
							size="icon"
							className={cn(
								"text-muted-foreground",
								listening &&
									"bg-secondary text-destructive hover:bg-selected hover:text-destructive",
							)}
							aria-label={listening ? "Stop dictating" : "Dictate"}
							onClick={dictate}
						>
							{listening ? <SquareIcon className="size-3.5 fill-current" /> : <MicIcon />}
						</Button>
					) : null}
					{live && !hasText ? (
						<Button
							type="button"
							size="icon"
							className="bg-(--thread-color) text-white transition-transform hover:bg-(--thread-color) hover:brightness-90 active:scale-92"
							aria-label="Stop"
							title="Stop"
							onClick={() => void cancelTurn(store)}
						>
							<SquareIcon className="size-3.5 fill-current" />
						</Button>
					) : (
						<Button
							type="submit"
							size="icon"
							disabled={!hasText}
							className="bg-(--thread-color) text-white transition-transform hover:bg-(--thread-color) hover:brightness-90 active:scale-92"
							aria-label="Send"
							title="Send (Enter)"
						>
							<ArrowUpIcon />
						</Button>
					)}
				</div>
			</form>
		</div>
	);
}
