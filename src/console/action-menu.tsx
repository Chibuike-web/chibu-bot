"use client";

import { useState } from "react";

import { Drawer } from "@base-ui/react/drawer";
import type { LucideIcon } from "lucide-react";
import type { ReactElement, ReactNode } from "react";

import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useMediaQuery } from "@/hooks/use-media-query";
import { cn } from "@/lib/utils";

export interface Action {
	readonly label: string;
	readonly icon?: LucideIcon;
	readonly danger?: boolean;
	readonly onSelect: () => void;
}

/** A short list of actions: a menu beside its button, or a drawer on a phone. */
export function ActionMenu({
	label,
	trigger,
	align,
	actions,
	finalFocus,
	children,
}: {
	label: string;
	trigger: ReactElement;
	align: "start" | "end";
	actions: readonly Action[];
	/** Where focus goes when the menu closes; `true` is back to its button. */
	finalFocus: () => HTMLElement | true;
	children: ReactNode;
}) {
	const isMobile = useMediaQuery("(width < 40rem)");
	const [open, setOpen] = useState(false);

	if (!isMobile) {
		return (
			<DropdownMenu>
				<DropdownMenuTrigger render={trigger}>{children}</DropdownMenuTrigger>
				<DropdownMenuContent align={align} className="w-auto min-w-46" finalFocus={finalFocus}>
					{actions.map(({ label: name, icon: Icon, danger, onSelect }) => (
						<DropdownMenuItem
							key={name}
							variant={danger ? "destructive" : "default"}
							onClick={onSelect}
						>
							{Icon ? <Icon /> : null}
							{name}
						</DropdownMenuItem>
					))}
				</DropdownMenuContent>
			</DropdownMenu>
		);
	}

	return (
		<Drawer.Root open={open} onOpenChange={setOpen} swipeDirection="down">
			<Drawer.Trigger render={trigger}>{children}</Drawer.Trigger>
			<Drawer.Portal>
				<Drawer.Backdrop
					forceRender
					className="fixed inset-0 z-50 bg-black/30 opacity-[calc(1_-_var(--drawer-swipe-progress))] transition-opacity duration-240 data-ending-style:opacity-0 data-starting-style:opacity-0"
				/>
				<Drawer.Viewport className="fixed inset-0 z-50 flex touch-none items-end">
					<Drawer.Popup
						aria-label={label}
						finalFocus={finalFocus}
						className="flex max-h-[70dvh] w-full translate-y-[max(0px,var(--drawer-swipe-movement-y))] touch-none flex-col rounded-t-3xl bg-panel pb-[max(1rem,env(safe-area-inset-bottom))] text-sm shadow-float outline-none transition-transform duration-240 ease-[cubic-bezier(0.2,0,0,1)] data-ending-style:translate-y-full data-starting-style:translate-y-full data-swiping:select-none data-swiping:duration-0"
					>
						<div className="flex h-4 flex-none items-center justify-center" aria-hidden>
							<span className="h-1 w-9 rounded-full bg-selected" />
						</div>
						<div className="min-h-0 flex-1 touch-auto overflow-y-auto px-2 pt-2">
							{actions.map(({ label: name, icon: Icon, danger, onSelect }) => (
								<Drawer.Close
									key={name}
									className={cn(
										"flex h-11 w-full items-center gap-2.5 rounded-lg px-3 text-left outline-none focus-visible:bg-accent active:bg-accent [&_svg]:size-4 [&_svg]:flex-none",
										danger ? "text-destructive" : "[&_svg]:text-muted-foreground",
									)}
									onClick={onSelect}
								>
									{Icon ? <Icon /> : null}
									{name}
								</Drawer.Close>
							))}
						</div>
					</Drawer.Popup>
				</Drawer.Viewport>
			</Drawer.Portal>
		</Drawer.Root>
	);
}
