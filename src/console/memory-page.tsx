"use client";

import {
	type KeyboardEvent,
	type ReactNode,
	type Ref,
	useCallback,
	useEffect,
	useImperativeHandle,
	useState,
} from "react";

import type { AutocompleteRootChangeEventDetails } from "@base-ui/react/autocomplete";
import {
	BookOpenIcon,
	CheckIcon,
	ChevronRightIcon,
	EllipsisIcon,
	HistoryIcon,
	PencilIcon,
	PinIcon,
	PlusIcon,
	SearchIcon,
	Trash2Icon,
	UsersIcon,
} from "lucide-react";
import { AnimatePresence, motion, MotionConfig } from "motion/react";
import { flushSync } from "react-dom";

import { AnimatedCollapse } from "@/components/ui/animated-collapse";
import {
	Autocomplete,
	AutocompleteCollection,
	AutocompleteContent,
	AutocompleteEmpty,
	AutocompleteGroup,
	AutocompleteGroupLabel,
	AutocompleteInput,
	AutocompleteItem,
	AutocompleteList,
} from "@/components/ui/autocomplete";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { useMediaQuery } from "@/hooks/use-media-query";
import { cn } from "@/lib/utils";

import { type Action, ActionMenu } from "./action-menu";
import { Avatar } from "./avatar";
import {
	bringBack,
	type Edit,
	type Item,
	type List,
	loadMemory,
	type MemorySection,
	type MemoryView,
	removeItem,
	type Reply,
	restoreItem,
	saveEdit,
	sectionsOf,
	setAside,
	setPinned,
	shareLesson,
	unshareLesson,
} from "./memory-data";
import { type Prompt, PromptDialog } from "./prompt-dialog";
import { Marked } from "./settings-page";
import type { Member } from "./types";
import { PageFrame } from "./usage-page";

export interface MemoryHandle {
	/** Closes the page, asking first when a change is not saved. */
	readonly close: () => void;
}

interface Toast {
	readonly text: string;
	readonly undo: () => Promise<Reply>;
}

interface RowError {
	readonly key: string;
	readonly text: string;
	readonly retry: (() => void) | null;
}

interface Found {
	readonly section: MemorySection;
	readonly item: Item;
}

interface FoundGroup {
	readonly value: string;
	readonly items: readonly Found[];
}

const SECTION_ICONS: Readonly<Record<string, typeof UsersIcon>> = {
	everyone: UsersIcon,
	recipes: BookOpenIcon,
	older: HistoryIcon,
};

const COPY = {
	memory: { add: "Add memory", removed: "Memory forgotten", failed: "Couldn't forget this." },
	detail: { removed: "Detail deleted", failed: "Couldn't delete this." },
	instruction: {
		add: "Add instruction",
		removed: "Instruction deleted",
		failed: "Couldn't delete this.",
	},
	lesson: { add: "Add lesson", removed: "Lesson deleted", failed: "Couldn't delete this." },
	recipe: { removed: "Recipe deleted", failed: "Couldn't delete this." },
};

const EDITOR_ID = "memory-editor";
const SLIDE = { duration: 0.22, ease: [0.22, 1, 0.36, 1] as const };

const rowId = (item: Item) => `memory-row-${item.key}`;
const isChanged = (edit: Edit) => edit.draft.trim() !== (edit.item?.text ?? "");
const editorOrButton = () => document.getElementById(EDITOR_ID) ?? true;

function searchGroups(sections: readonly MemorySection[]): readonly FoundGroup[] {
	return sections.flatMap((section) =>
		section.lists
			.filter((list) => list.items.length > 0)
			.map((list) => {
				const names = section.id === "everyone" ? [list.title] : [section.label, list.title];
				return {
					value: names.filter((name) => name !== null).join(" · "),
					items: list.items.map((item) => ({ section, item })),
				};
			}),
	);
}

export function MemoryPage({
	ref,
	initialListKey,
	onClose,
	members,
}: {
	ref: Ref<MemoryHandle>;
	initialListKey: string | null;
	onClose: () => void;
	members: readonly Member[];
}) {
	const isMobile = useMediaQuery("(width < 40rem)");
	const [view, setView] = useState<MemoryView | null>(null);
	const [failed, setFailed] = useState(false);
	const [sectionId, setSectionId] = useState<string | null>(null);
	// A phone shows the list of sections first, then one section at a time.
	const [inside, setInside] = useState(initialListKey !== null);
	const [query, setQuery] = useState("");
	const [edit, setEdit] = useState<Edit | null>(null);
	const [fullList, setFullList] = useState<string | null>(null);
	const [openRecipe, setOpenRecipe] = useState<string | null>(null);
	const [savedKey, setSavedKey] = useState<string | null>(null);
	const [rowError, setRowError] = useState<RowError | null>(null);
	const [toast, setToast] = useState<Toast | null>(null);
	const [prompt, setPrompt] = useState<Prompt | null>(null);

	const load = useCallback(async () => {
		const fresh = await loadMemory();
		setFailed(fresh === null);
		if (fresh !== null) setView(fresh);
		return fresh;
	}, []);

	useEffect(() => {
		void load();
		const timer = window.setInterval(() => void load(), 20_000);
		return () => window.clearInterval(timer);
	}, [load]);

	useEffect(() => {
		if (savedKey === null) return;
		const timer = window.setTimeout(() => setSavedKey(null), 1_400);
		return () => window.clearTimeout(timer);
	}, [savedKey]);

	useEffect(() => {
		if (toast === null) return;
		const timer = window.setTimeout(() => setToast(null), 6_000);
		return () => window.clearTimeout(timer);
	}, [toast]);

	const sections = view === null ? [] : sectionsOf(view);
	const initialSection = sections.find((entry) =>
		entry.lists.some((list) => list.key === initialListKey),
	);
	const section = sections.find((entry) => entry.id === sectionId) ?? initialSection ?? sections[0];

	const loaded = view !== null;
	useEffect(() => {
		if (loaded && initialListKey !== null)
			document.getElementById(initialListKey)?.scrollIntoView();
	}, [loaded, initialListKey]);

	/** Goes on with `next`, asking first when a change would be lost. */
	const leave = (next: () => void) => {
		if (edit?.saving) return;
		if (edit === null || !isChanged(edit)) {
			setEdit(null);
			next();
			return;
		}
		setPrompt({
			title: "Discard your changes?",
			description: "What you typed hasn't been saved and will be lost.",
			confirm: "Discard",
			cancel: "Keep editing",
			danger: true,
			onConfirm: async () => {
				setEdit(null);
				next();
				return null;
			},
		});
	};

	const close = () => leave(onClose);
	useImperativeHandle(ref, () => ({ close }));

	const showSection = (id: string) => {
		setSectionId(id);
		setInside(true);
		setFullList(null);
		setRowError(null);
	};

	const openFound = ({ section: target, item }: Found) =>
		leave(() => {
			setQuery("");
			flushSync(() => {
				showSection(target.id);
				if (item.kind === "recipe") setOpenRecipe(item.key);
			});
			const row = document.getElementById(rowId(item));
			if (row === null) return;
			row.scrollIntoView({ block: "center" });
			row.animate([{ backgroundColor: "var(--selected)" }, { backgroundColor: "transparent" }], {
				duration: 1600,
				easing: "ease-out",
			});
		});

	const handleQueryChange = (value: string, details: AutocompleteRootChangeEventDetails) => {
		if (details.reason !== "item-press") setQuery(value);
	};

	const startEdit = (list: List, item: Item) => {
		setRowError(null);
		setFullList(null);
		setEdit({
			list,
			item,
			field: item.kind === "detail" ? item.field : null,
			draft: item.text,
			saving: false,
			error: null,
			current: null,
		});
	};

	const startNew = (list: List, field: Edit["field"]) => {
		setRowError(null);
		const isFull = field === null && "full" in list && list.full !== null;
		setFullList(isFull ? list.key : null);
		if (isFull) return;
		setEdit({ list, item: null, field, draft: "", saving: false, error: null, current: null });
	};

	const showSaved = (fresh: MemoryView | null, listKey: string, text: string) => {
		if (fresh === null) return;
		const lists = sectionsOf(fresh).flatMap((entry) => entry.lists);
		const items = lists.find((list) => list.key === listKey)?.items ?? [];
		setSavedKey(items.findLast((item) => item.text === text)?.key ?? null);
	};

	const submit = async () => {
		if (edit === null || edit.saving || !isChanged(edit)) return;
		const text = edit.draft.trim().replace(/\s+/g, " ");
		if (text === "") {
			setEdit(null);
			if (edit.item !== null) void remove(edit.item);
			return;
		}
		setEdit({ ...edit, draft: text, saving: true, error: null });
		const reply = await saveEdit(edit, text);
		if (!reply.ok) {
			setEdit({
				...edit,
				draft: text,
				error: reply.error ?? "Couldn't save. Try again.",
				current: typeof reply.body.current === "string" ? reply.body.current : null,
			});
			return;
		}
		const fresh = await load();
		setEdit(null);
		showSaved(fresh, edit.list.key, text);
	};

	const takeCurrent = async () => {
		if (edit === null || edit.current === null) return;
		const { list, current } = edit;
		const fresh = await load();
		setEdit(null);
		showSaved(fresh, list.key, current);
	};

	/** Makes one change to a row; a failure shows under that row. */
	const change = async (
		item: Item,
		request: () => Promise<Reply>,
		problem: string,
		done?: (reply: Reply) => Toast,
	) => {
		setRowError(null);
		setFullList(null);
		const reply = await request();
		if (!reply.ok) {
			const retry = () => void change(item, request, problem, done);
			setRowError({
				key: item.key,
				text: reply.error ?? problem,
				retry: reply.error === null ? retry : null,
			});
			return;
		}
		await load();
		setToast(done ? done(reply) : null);
	};

	const remove = async (item: Item) => {
		if (item.kind === "older") {
			await change(item, () => removeItem(item), "Couldn't delete this.");
			return;
		}
		await change(
			item,
			() => removeItem(item),
			COPY[item.kind].failed,
			() => ({ text: COPY[item.kind].removed, undo: () => restoreItem(item) }),
		);
	};

	const undo = async () => {
		if (toast === null) return;
		setToast(null);
		const reply = await toast.undo();
		if (reply.ok) await load();
		else setToast({ ...toast, text: "Couldn't undo. Try again." });
	};

	const actionsFor = (list: List, item: Item): readonly Action[] => {
		const editing: Action = {
			label: "Edit",
			icon: PencilIcon,
			onSelect: () => leave(() => startEdit(list, item)),
		};
		const removing: Action = {
			label: item.kind === "memory" ? "Forget" : "Delete",
			icon: Trash2Icon,
			danger: true,
			onSelect: () => leave(() => void remove(item)),
		};
		switch (item.kind) {
			case "memory": {
				const pinning: Action = {
					label: item.pinned ? "Unpin" : "Pin",
					icon: PinIcon,
					onSelect: () =>
						leave(
							() => void change(item, () => setPinned(item, !item.pinned), "Couldn't change this."),
						),
				};
				return [editing, pinning, removing];
			}
			case "lesson": {
				const sharing: Action = {
					label: "Share with everyone",
					icon: UsersIcon,
					onSelect: () =>
						leave(
							() =>
								void change(
									item,
									() => shareLesson(item),
									"Couldn't share this.",
									(reply) => ({
										text: "Shared with everyone",
										undo: () => unshareLesson(item, reply),
									}),
								),
						),
				};
				return [editing, sharing, removing];
			}
			case "older":
				return [
					{
						label: "Delete for good",
						icon: Trash2Icon,
						danger: true,
						onSelect: () =>
							setPrompt({
								title: "Delete this memory for good?",
								description: "You can't get it back after this.",
								confirm: "Delete",
								danger: true,
								onConfirm: async () => {
									await remove(item);
									return null;
								},
							}),
					},
				];
			case "recipe":
				return [removing];
			default:
				return [editing, removing];
		}
	};

	const handleEditorKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
		if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
			event.preventDefault();
			void submit();
		}
		if (event.key === "Escape" && !edit?.saving) {
			event.preventDefault();
			event.stopPropagation();
			setEdit(null);
		}
	};

	const editor =
		edit === null ? null : (
			<Row key={edit.item?.key ?? "new"}>
				<Editor
					edit={edit}
					onChange={(draft) => setEdit({ ...edit, draft, error: null, current: null })}
					onKeyDown={handleEditorKey}
					onCancel={() => setEdit(null)}
					onSave={() => void submit()}
					onTakeCurrent={() => void takeCurrent()}
				/>
			</Row>
		);

	const renderItem = (list: List, item: Item) => {
		if (edit?.item?.key === item.key) return editor;
		const isOpen = openRecipe === item.key;
		const text = (
			<>
				{item.kind === "detail" ? (
					<span className="w-26 flex-none text-muted-foreground sm:w-32">{item.field.label}</span>
				) : null}
				<span className="min-w-0 [overflow-wrap:anywhere]">{item.text}</span>
			</>
		);
		const textClass = "flex min-w-0 flex-1 items-baseline py-3.5 text-left sm:py-3";
		const handlePress = () =>
			leave(() => {
				if (item.kind === "recipe") setOpenRecipe(isOpen ? null : item.key);
				else startEdit(list, item);
			});
		return (
			<Row key={item.key} highlights>
				<div
					id={rowId(item)}
					className={cn(
						"flex min-h-12 items-center gap-1 rounded-lg pr-1 pl-3 transition-colors sm:min-h-11 [@media(hover:hover)]:hover:bg-secondary",
						savedKey === item.key && "motion-safe:animate-row-saved",
					)}
				>
					{item.kind === "recipe" ? (
						<ChevronRightIcon
							className={cn(
								"mr-1.5 size-4 flex-none text-muted-foreground motion-safe:transition-transform motion-safe:duration-200",
								isOpen && "rotate-90",
							)}
						/>
					) : null}
					{item.kind === "older" ? (
						<div className={textClass}>{text}</div>
					) : (
						<button
							type="button"
							className={cn(
								textClass,
								"cursor-pointer rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring",
							)}
							aria-expanded={item.kind === "recipe" ? isOpen : undefined}
							onClick={handlePress}
						>
							{text}
						</button>
					)}
					{item.kind === "memory" && item.pinned ? (
						<PinIcon role="img" aria-label="Pinned" className="mx-1 size-4 flex-none text-brand" />
					) : null}
					{item.kind === "older" ? (
						<Button
							variant="ghost"
							onClick={() =>
								void change(
									item,
									() => bringBack(item),
									"Couldn't bring this back.",
									() => ({ text: "Back in Everyone", undo: () => setAside(item) }),
								)
							}
						>
							Bring back
						</Button>
					) : null}
					{savedKey === item.key ? (
						<span role="status" className="grid size-8 flex-none place-items-center text-success">
							<CheckIcon className="size-4" />
							<span className="sr-only">Saved</span>
						</span>
					) : (
						<ActionMenu
							label={item.text}
							align="end"
							actions={actionsFor(list, item)}
							finalFocus={editorOrButton}
							trigger={
								<Button
									variant="ghost"
									size="icon"
									className="size-8 rounded-lg text-muted-foreground"
									aria-label="More"
								/>
							}
						>
							<EllipsisIcon />
						</ActionMenu>
					)}
				</div>
				<AnimatedCollapse>
					{item.kind === "recipe" && isOpen ? (
						<p className="m-0 pr-3 pb-4 pl-9.5 whitespace-pre-wrap [overflow-wrap:anywhere]">
							{item.recipe.brief}
						</p>
					) : null}
				</AnimatedCollapse>
				<AnimatedCollapse>
					{rowError?.key === item.key ? (
						<div role="alert" className="flex items-center gap-2 px-3 pb-3 text-destructive">
							<span className="min-w-0 flex-1">{rowError.text}</span>
							{rowError.retry ? (
								<Button variant="secondary" onClick={rowError.retry}>
									Try again
								</Button>
							) : null}
						</div>
					) : null}
				</AnimatedCollapse>
			</Row>
		);
	};

	const renderList = (list: List) => {
		const details = list.items.filter((item) => item.kind === "detail");
		const others = list.items.filter((item) => item.kind !== "detail");
		const isHere = edit?.list.key === list.key;
		// A row someone else removed during the edit keeps its editor, so the draft is not lost.
		const isLoose = isHere && !list.items.some((item) => item.key === edit.item?.key);
		const isDetail = isHere && edit.field !== null;
		return (
			<section key={list.key} id={list.key} className="scroll-mt-4">
				{list.title === null ? null : (
					<motion.h3
						layout="position"
						transition={SLIDE}
						className="m-0 px-3 py-1.5 text-sm font-medium"
					>
						{list.title}
					</motion.h3>
				)}
				<ul className={cn("m-0 list-none p-0", list.title === null && "first:*:before:hidden")}>
					<AnimatePresence initial={false}>
						{details.map((item) => renderItem(list, item))}
						{isLoose && isDetail ? editor : null}
						{others.map((item) => renderItem(list, item))}
						{isLoose && !isDetail ? editor : null}
					</AnimatePresence>
				</ul>
				{list.kind === "recipe" || list.kind === "older" ? null : (
					<motion.div layout="position" transition={SLIDE} className="flex gap-1 pt-1">
						<Button
							variant="ghost"
							className="h-9 gap-2 px-3"
							onClick={() => leave(() => startNew(list, null))}
						>
							<PlusIcon />
							{COPY[list.kind].add}
						</Button>
						{list.kind === "memory" && list.freeFields.length > 0 ? (
							<ActionMenu
								label="Add detail"
								align="start"
								actions={list.freeFields.map((field) => ({
									label: field.label,
									onSelect: () => leave(() => startNew(list, field)),
								}))}
								finalFocus={editorOrButton}
								trigger={<Button variant="ghost" className="h-9 gap-2 px-3" />}
							>
								<PlusIcon />
								Add detail
							</ActionMenu>
						) : null}
					</motion.div>
				)}
				{fullList === list.key && "full" in list ? (
					<p role="alert" className="m-0 px-3 pt-2 text-destructive">
						{list.full}
					</p>
				) : null}
			</section>
		);
	};

	const navRow = (entry: MemorySection) => {
		const Icon = SECTION_ICONS[entry.id];
		const member = members.find((candidate) => candidate.id === entry.id);
		const isCurrent = entry.id === section?.id;
		return (
			<button
				key={entry.id}
				type="button"
				aria-current={isCurrent ? "page" : undefined}
				className={cn(
					"relative flex h-11 w-full flex-none cursor-pointer items-center gap-2.5 rounded-lg px-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-8",
					isCurrent
						? "sm:font-medium sm:text-brand"
						: "hover:bg-secondary sm:text-muted-foreground",
				)}
				onClick={() => leave(() => showSection(entry.id))}
			>
				{isCurrent ? (
					<motion.span
						layoutId="memory-section"
						transition={{ ...SLIDE, duration: 0.2 }}
						className="absolute inset-0 hidden rounded-lg bg-brand/12 sm:block"
					/>
				) : null}
				{Icon ? <Icon className="size-4 flex-none" /> : null}
				{member ? <Avatar member={member} size={16} /> : null}
				<span className="min-w-0 flex-1 truncate">{entry.label}</span>
				<ChevronRightIcon className="size-4 flex-none text-muted-foreground sm:hidden" />
			</button>
		);
	};

	const isEmpty = section?.empty && section.lists.every((list) => list.items.length === 0);
	const isInside = isMobile && inside;

	return (
		<MotionConfig reducedMotion="user">
			<PageFrame
				title={isInside && section ? section.label : "Memory"}
				label="Memory"
				onClose={close}
				onBack={isInside ? () => leave(() => setInside(false)) : undefined}
				backLabel="Back to Memory"
			>
				<div className="relative flex h-full text-sm">
					<nav
						aria-label="Memory"
						className={cn(
							"min-h-0 w-full flex-none flex-col overflow-y-auto p-4 sm:flex sm:w-[200px] sm:border-r sm:p-2",
							inside ? "hidden" : "flex",
						)}
					>
						<Autocomplete
							items={searchGroups(sections)}
							itemToStringValue={(found: Found) => found.item.text}
							value={query}
							onValueChange={handleQueryChange}
							autoHighlight
						>
							<AutocompleteInput placeholder="Search memory" aria-label="Search memory">
								<SearchIcon />
							</AutocompleteInput>
							<AutocompleteContent className="sm:w-75">
								<AutocompleteEmpty>Nothing found</AutocompleteEmpty>
								<AutocompleteList>
									{(group: FoundGroup) => (
										<AutocompleteGroup key={group.value} items={group.items}>
											<AutocompleteGroupLabel>{group.value}</AutocompleteGroupLabel>
											<AutocompleteCollection>
												{(found: Found) => (
													<AutocompleteItem
														key={found.item.key}
														value={found}
														className="py-3 [overflow-wrap:anywhere] sm:py-2"
														onClick={() => openFound(found)}
													>
														<span className="min-w-0">
															<Marked text={found.item.text} query={query} />
														</span>
													</AutocompleteItem>
												)}
											</AutocompleteCollection>
										</AutocompleteGroup>
									)}
								</AutocompleteList>
							</AutocompleteContent>
						</Autocomplete>
						<div className="mt-3 flex flex-col sm:mt-2 sm:gap-0.5">
							{sections.slice(0, 3).map(navRow)}
							{sections.length > 3 ? (
								<h2 className="m-0 px-3 pt-5 pb-2 text-xs font-medium text-muted-foreground">
									Bots
								</h2>
							) : null}
							{sections.slice(3).map(navRow)}
						</div>
					</nav>
					<motion.div
						layoutScroll
						key={section?.id}
						className={cn(
							"min-h-0 min-w-0 flex-1 overflow-y-auto sm:block",
							inside ? "block" : "hidden",
						)}
					>
						<div className="mx-auto flex w-full max-w-[744px] flex-col gap-7 px-4 pt-4 pb-22 motion-safe:animate-in motion-safe:duration-240 motion-safe:ease-smooth-out fade-in-0 slide-in-from-right-6 sm:pt-6 sm:slide-in-from-right-0">
							{view === null && !failed ? <Loading /> : null}
							{view === null && failed ? (
								<Message>
									Memory couldn&apos;t open.
									<Button variant="secondary" onClick={() => void load()}>
										Try again
									</Button>
								</Message>
							) : null}
							{isEmpty ? <Message>{section.empty}</Message> : section?.lists.map(renderList)}
						</div>
					</motion.div>
					{toast ? (
						<div
							key={toast.text}
							role="status"
							className="absolute inset-x-0 bottom-6 z-10 mx-auto flex w-fit items-center gap-3 rounded-xl bg-popover py-1.5 pr-1.5 pl-4 whitespace-nowrap shadow-float motion-safe:animate-in motion-safe:duration-240 motion-safe:ease-smooth-out fade-in-0 slide-in-from-bottom-2"
						>
							{toast.text}
							<Button variant="secondary" onClick={() => void undo()}>
								Undo
							</Button>
						</div>
					) : null}
				</div>
			</PageFrame>
			<PromptDialog prompt={prompt} onClose={() => setPrompt(null)} />
		</MotionConfig>
	);
}

/** One line of a list. It slides to its new place when a line above it comes or goes. */
function Row({ highlights = false, children }: { highlights?: boolean; children: ReactNode }) {
	return (
		<motion.li
			layout="position"
			initial={{ opacity: 0, y: -6 }}
			animate={{ opacity: 1, y: 0 }}
			transition={SLIDE}
			className={cn(
				"relative before:absolute before:inset-x-3 before:top-0 before:h-px before:bg-border before:transition-opacity",
				highlights
					? "hover:before:opacity-0 hover:[&+li]:before:opacity-0"
					: "before:hidden [&+li]:before:hidden",
			)}
		>
			{children}
		</motion.li>
	);
}

function Editor({
	edit,
	onChange,
	onKeyDown,
	onCancel,
	onSave,
	onTakeCurrent,
}: {
	edit: Edit;
	onChange: (draft: string) => void;
	onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
	onCancel: () => void;
	onSave: () => void;
	onTakeCurrent: () => void;
}) {
	const moveCursorToEnd = (field: HTMLTextAreaElement) =>
		field.setSelectionRange(field.value.length, field.value.length);
	return (
		<div className="flex flex-col gap-2 px-3 pt-2 pb-3">
			{edit.field ? <span className="text-muted-foreground">{edit.field.label}</span> : null}
			<Textarea
				id={EDITOR_ID}
				rows={1}
				autoFocus
				value={edit.draft}
				readOnly={edit.saving}
				maxLength={maxLengthOf(edit)}
				aria-label={edit.field?.label ?? "Text"}
				aria-invalid={edit.error !== null}
				aria-describedby={edit.error === null ? undefined : `${EDITOR_ID}-error`}
				className="min-h-0 resize-none bg-secondary"
				onFocus={(event) => moveCursorToEnd(event.currentTarget)}
				onChange={(event) => onChange(event.target.value)}
				onKeyDown={onKeyDown}
			/>
			<AnimatedCollapse gap={0.5}>
				{edit.error ? (
					<p id={`${EDITOR_ID}-error`} role="alert" className="m-0 text-destructive">
						{edit.error}
					</p>
				) : null}
			</AnimatedCollapse>
			<div className="flex justify-end gap-2">
				{edit.current === null ? (
					<Button variant="ghost" disabled={edit.saving} onClick={onCancel}>
						Cancel
					</Button>
				) : (
					<Button variant="ghost" onClick={onTakeCurrent}>
						Use the new one
					</Button>
				)}
				<Button disabled={edit.saving || !isChanged(edit)} aria-busy={edit.saving} onClick={onSave}>
					<span className="relative">
						<span className={cn(edit.saving && "opacity-0")}>
							{edit.current === null ? "Save" : "Save mine"}
						</span>
						{edit.saving ? <Spinner className="absolute inset-0 m-auto" /> : null}
					</span>
				</Button>
			</div>
		</div>
	);
}

function maxLengthOf({ list, field }: Edit): number {
	if (field !== null) return 200;
	if (list.kind === "lesson") return 300;
	if (list.kind === "instruction") return 4_000;
	return 500;
}

function Message({ children }: { children: ReactNode }) {
	return (
		<div className="flex flex-col items-center gap-3 py-40 text-center text-muted-foreground">
			{children}
		</div>
	);
}

function Loading() {
	return ["first", "second", "third"].map((name) => (
		<div key={name} aria-busy className="flex flex-col gap-7 px-3 py-2.5">
			<Skeleton className="h-3 w-28" />
			<Skeleton className="h-3 w-3/4" />
			<Skeleton className="h-3 w-1/2" />
		</div>
	));
}
