"use client";

import { AnimatePresence, motion } from "motion/react";
import type { ReactNode } from "react";
import { cn } from "cn";
import { useMediaQuery } from "@/hooks/use-media-query";

export function AnimatedCollapse({
	children,
	className,
	gap = 0,
}: {
	children: ReactNode;
	className?: string;
	gap?: number;
}) {
	const reduced = useMediaQuery("(prefers-reduced-motion: reduce)");
	if (reduced) {
		return children ? (
			<div className={cn("min-w-0 shrink-0 overflow-hidden", className)}>{children}</div>
		) : null;
	}
	// A flex parent's gap would otherwise appear before the first frame and disappear after the last.
	const collapsed = { height: 0, opacity: 0, marginTop: `-${gap}rem` };
	return (
		<AnimatePresence>
			{children ? (
				<motion.div
					className={cn("min-w-0 shrink-0 overflow-hidden", className)}
					initial={collapsed}
					animate={{ height: "auto", opacity: 1, marginTop: "0rem" }}
					exit={collapsed}
					transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
				>
					{children}
				</motion.div>
			) : null}
		</AnimatePresence>
	);
}
