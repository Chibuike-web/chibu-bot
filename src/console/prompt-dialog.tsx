"use client";

import { type FocusEvent, useEffect, useState } from "react";
import { Drawer } from "@base-ui/react/drawer";
import { Form } from "@base-ui/react/form";
import { cn } from "cn";

import { AnimatedCollapse } from "@/components/ui/animated-collapse";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogBody,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldError, FieldLabel, requireText } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useMediaQuery } from "@/hooks/use-media-query";

/** A small question for the person: a name to type, or a yes to a consequence. */
export interface Prompt {
	readonly title: string;
	readonly description?: string;
	/** With a label the dialog asks for text; without one it only confirms. */
	readonly label?: string;
	readonly defaultValue?: string;
	readonly placeholder?: string;
	readonly maxLength?: number;
	readonly confirm: string;
	/** The button that leaves things as they are; "Cancel" when absent. */
	readonly cancel?: string;
	readonly danger?: boolean;
	/** Returns an error to show, or null when done. */
	readonly onConfirm: (value: string) => Promise<string | null>;
}

export function PromptDialog({ prompt, onClose }: { prompt: Prompt | null; onClose: () => void }) {
	const isMobile = useMediaQuery("(width < 40rem)");
	const [error, setError] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);
	// What the dialog shows stays while it closes, so it does not empty mid-fade.
	const [shown, setShown] = useState<Prompt | null>(prompt);

	useEffect(() => {
		if (prompt !== null) {
			setShown(prompt);
			setError(null);
		}
	}, [prompt]);

	const isDrawer = isMobile && (prompt ?? shown)?.label !== undefined;
	const selectText = (event: FocusEvent<HTMLInputElement>) => {
		// A drawer cannot be swiped closed while its text is selected.
		if (!isDrawer) event.currentTarget.select();
	};
	const changeOpen = (next: boolean) => {
		if (!next) onClose();
	};

	const form = shown ? (
		<Form
			key={shown.title + (shown.defaultValue ?? "")}
			className="flex min-h-0 flex-col"
			onChange={() => setError(null)}
			onSubmit={async (event) => {
				event.preventDefault();
				const value = String(new FormData(event.currentTarget).get("value") ?? "").trim();
				setBusy(true);
				setError(null);
				try {
					const problem = await shown.onConfirm(value);
					if (problem === null) onClose();
					else setError(problem);
				} finally {
					setBusy(false);
				}
			}}
		>
			<DialogHeader className="h-auto border-b-0 px-4 pt-4 pb-0">
				<DialogTitle className="truncate">{shown.title}</DialogTitle>
			</DialogHeader>
			<DialogBody className="gap-3 px-4 pt-1 pb-0">
				{shown.description ? <DialogDescription>{shown.description}</DialogDescription> : null}
				{shown.label ? (
					<Field validate={requireText(`Enter a ${shown.label.toLowerCase()}.`)}>
						<FieldLabel htmlFor="prompt-value">{shown.label}</FieldLabel>
						<Input
							id="prompt-value"
							name="value"
							defaultValue={shown.defaultValue ?? ""}
							placeholder={shown.placeholder}
							maxLength={shown.maxLength ?? 120}
							aria-required
							autoComplete="off"
							autoFocus
							onFocus={selectText}
						/>
					</Field>
				) : null}
				<AnimatedCollapse gap={0.75}>
					{error ? <FieldError>{error}</FieldError> : null}
				</AnimatedCollapse>
			</DialogBody>
			<DialogFooter
				className={cn("border-t-0 pt-12", isDrawer ? "*:h-10" : "flex-row justify-end")}
			>
				<Button type="button" variant="secondary" disabled={busy} onClick={onClose}>
					{shown.cancel ?? "Cancel"}
				</Button>
				<Button
					type="submit"
					variant={shown.danger ? "destructive" : "default"}
					className={
						shown.danger
							? "bg-destructive text-white hover:bg-destructive/90 dark:bg-destructive dark:hover:bg-destructive/90"
							: undefined
					}
					disabled={busy}
					aria-busy={busy}
				>
					<span className="relative">
						<span className={cn(busy && "opacity-0")}>{shown.confirm}</span>
						{busy ? (
							<span
								aria-hidden="true"
								className="absolute inset-0 flex items-center justify-center gap-1 *:size-1 *:rounded-full *:bg-current *:motion-safe:animate-busy-dot"
							>
								<i />
								<i className="[animation-delay:0.2s]!" />
								<i className="[animation-delay:0.4s]!" />
							</span>
						) : null}
					</span>
				</Button>
			</DialogFooter>
		</Form>
	) : null;

	return (
		<>
			<Drawer.Root
				open={isDrawer && prompt !== null}
				onOpenChange={changeOpen}
				swipeDirection="down"
			>
				<Drawer.VirtualKeyboardProvider>
					<Drawer.Portal>
						<Drawer.Backdrop
							forceRender
							className="fixed inset-0 z-50 bg-black/30 opacity-[calc(1_-_var(--drawer-swipe-progress))] transition-opacity duration-240 data-ending-style:opacity-0 data-starting-style:opacity-0"
						/>
						<Drawer.Viewport className="fixed inset-0 z-50 flex touch-none items-end">
							<Drawer.Popup className="flex w-full translate-y-[max(0px,var(--drawer-swipe-movement-y))] touch-none flex-col rounded-t-3xl bg-panel pb-[env(safe-area-inset-bottom)] text-sm shadow-float outline-none transition-transform duration-240 ease-[cubic-bezier(0.2,0,0,1)] data-ending-style:translate-y-full data-starting-style:translate-y-full data-swiping:select-none data-swiping:duration-0">
								<div className="flex h-4 flex-none items-center justify-center" aria-hidden>
									<span className="h-1 w-9 rounded-full bg-selected" />
								</div>
								{form}
							</Drawer.Popup>
						</Drawer.Viewport>
					</Drawer.Portal>
				</Drawer.VirtualKeyboardProvider>
			</Drawer.Root>
			<Dialog open={!isDrawer && prompt !== null} onOpenChange={changeOpen}>
				<DialogContent showCloseButton={false} className="sm:max-w-[400px]">
					{form}
				</DialogContent>
			</Dialog>
		</>
	);
}
