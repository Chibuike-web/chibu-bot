import { MonitorOffIcon } from "lucide-react";
import type { ReactNode } from "react";

import { AnimatedCollapse } from "@/components/ui/animated-collapse";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "@/components/ui/empty";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

export function ComputerState({
	loading = false,
	title,
	detail,
	className,
	children,
}: {
	loading?: boolean;
	title: string;
	detail: string;
	className?: string;
	children?: ReactNode;
}) {
	return (
		<Empty className={cn("rounded-none", className)}>
			<EmptyHeader>
				<EmptyMedia variant="icon" className="size-11 rounded-xl text-muted-foreground">
					{loading ? <Spinner className="size-5" /> : <MonitorOffIcon className="size-5" />}
				</EmptyMedia>
				<EmptyTitle>{title}</EmptyTitle>
				{loading ? (
					<EmptyDescription className="[overflow-wrap:anywhere]">{detail}</EmptyDescription>
				) : (
					<AnimatedCollapse>
						<EmptyDescription className="[overflow-wrap:anywhere]">{detail}</EmptyDescription>
					</AnimatedCollapse>
				)}
			</EmptyHeader>
			{children ? (
				<EmptyContent className="flex-row justify-center">{children}</EmptyContent>
			) : null}
		</Empty>
	);
}
