import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "cn";

export type SubmitState = "idle" | "busy" | "done";

export const checkShown = () => new Promise((resolve) => setTimeout(resolve, 600));

export function SubmitButton({
	state,
	disabled,
	className,
	children,
}: {
	state: SubmitState;
	disabled?: boolean;
	className?: string;
	children: string;
}) {
	return (
		<Button
			type="submit"
			className={cn("w-full", state !== "idle" && "disabled:opacity-100", className)}
			disabled={disabled || state !== "idle"}
		>
			{state === "idle" && children}
			{state === "busy" && <Spinner />}
			{state === "done" && (
				<svg
					role="status"
					aria-label="Done"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					strokeWidth={2}
					strokeLinecap="round"
					strokeLinejoin="round"
					className="size-4"
				>
					<path
						pathLength={1}
						d="M20 6 9 17l-5-5"
						className="animate-[draw-submit-check_300ms_cubic-bezier(0.23,1,0.32,1)_both] [stroke-dasharray:1] motion-reduce:animate-none"
					/>
				</svg>
			)}
		</Button>
	);
}
