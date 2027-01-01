"use client";

import { Drawer } from "@base-ui/react/drawer";
import type { ReactNode, RefObject } from "react";

import { cn } from "@/lib/utils";

export function PhoneDrawer({
	label,
	open,
	onClose,
	initialFocus,
	className,
	children,
}: {
	label: string;
	open: boolean;
	onClose: () => void;
	initialFocus?: RefObject<HTMLElement | null>;
	className?: string;
	children: ReactNode;
}) {
	const changeOpen = (next: boolean) => {
		if (!next) onClose();
	};
	return (
		<Drawer.Root open={open} onOpenChange={changeOpen} swipeDirection="down">
			<Drawer.VirtualKeyboardProvider>
				<Drawer.Portal>
					<Drawer.Backdrop
						forceRender
						className="fixed inset-0 z-50 bg-black/30 opacity-[calc(1_-_var(--drawer-swipe-progress))] transition-opacity duration-240 data-ending-style:opacity-0 data-starting-style:opacity-0"
					/>
					<Drawer.Viewport className="fixed inset-0 z-50 flex touch-none items-end">
						<Drawer.Popup
							aria-label={label}
							initialFocus={initialFocus}
							className={cn(
								"flex max-h-[calc(100dvh-0.5rem-env(safe-area-inset-top))] w-full translate-y-[max(0px,var(--drawer-swipe-movement-y))] touch-none flex-col overflow-hidden rounded-t-3xl bg-panel pb-[env(safe-area-inset-bottom)] text-sm shadow-float outline-none transition-transform duration-240 ease-[cubic-bezier(0.2,0,0,1)] data-ending-style:translate-y-full data-starting-style:translate-y-full data-swiping:select-none data-swiping:duration-0",
								className,
							)}
						>
							<div className="flex h-4 flex-none items-center justify-center" aria-hidden>
								<span className="h-1 w-9 rounded-full bg-selected" />
							</div>
							{children}
						</Drawer.Popup>
					</Drawer.Viewport>
				</Drawer.Portal>
			</Drawer.VirtualKeyboardProvider>
		</Drawer.Root>
	);
}
