"use client";

import { useEffect, useState } from "react";
import { Form } from "@base-ui/react/form";
import { cn } from "cn";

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
	readonly danger?: boolean;
	/** Returns an error to show, or null when done. */
	readonly onConfirm: (value: string) => Promise<string | null>;
}

export function PromptDialog({ prompt, onClose }: { prompt: Prompt | null; onClose: () => void }) {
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

	return (
		<Dialog open={prompt !== null} onOpenChange={(next) => (next ? undefined : onClose())}>
			<DialogContent showCloseButton={false} className="sm:max-w-[400px]">
				{shown ? (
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
							{shown.description ? (
								<DialogDescription>{shown.description}</DialogDescription>
							) : null}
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
										onFocus={(event) => event.currentTarget.select()}
									/>
								</Field>
							) : null}
							{error ? <FieldError>{error}</FieldError> : null}
						</DialogBody>
						<DialogFooter className="border-t-0 pt-12 *:h-10 sm:*:h-8">
							<Button type="button" variant="secondary" disabled={busy} onClick={onClose}>
								Cancel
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
				) : null}
			</DialogContent>
		</Dialog>
	);
}
