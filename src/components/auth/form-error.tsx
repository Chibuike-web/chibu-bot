import { AnimatedCollapse } from "@/components/ui/animated-collapse";
import { cn } from "cn";

export function FormError({
	children,
	gap = 0.5,
	className,
}: {
	children: string;
	gap?: number;
	className?: string;
}) {
	return (
		<AnimatedCollapse gap={gap}>
			{children ? (
				<p role="alert" className={cn("m-0 text-sm text-destructive", className)}>
					{children}
				</p>
			) : null}
		</AnimatedCollapse>
	);
}
