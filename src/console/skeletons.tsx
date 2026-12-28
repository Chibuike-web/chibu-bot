import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

export function RosterSkeleton({ className }: { className?: string }) {
	return (
		<div
			className={cn("flex min-h-0 min-w-0 justify-end overflow-hidden", className)}
			role="status"
			aria-label="Loading your Bots"
		>
			<div className="flex w-full flex-none flex-col bg-sidebar pt-[env(safe-area-inset-top)] sm:w-[300px] sm:border-r sm:px-1.5 sm:pb-3.5">
				<div className="flex flex-none items-center px-2.5 pt-3 pb-4 sm:h-14 sm:py-0">
					<Skeleton className="h-9 flex-1 rounded-full" />
				</div>
				<div className="px-2.5 pb-2">
					<div className="flex w-15.5 flex-col items-center gap-1.5 p-1">
						<Skeleton className="size-10 rounded-full" />
						<Skeleton className="my-1 h-3 w-8" />
					</div>
				</div>
				<div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-hidden px-2.5 pt-1">
					{["w-40", "w-32", "w-44"].map((width) => (
						<div key={width} className="flex items-center gap-3 px-2 py-1.5">
							<Skeleton className="size-12 flex-none rounded-full" />
							<div className="flex flex-col gap-2">
								<Skeleton className="h-3 w-16" />
								<Skeleton className={cn("h-3", width)} />
							</div>
						</div>
					))}
				</div>
				<div className="flex-none px-2.5 pt-1 pb-[max(1rem,env(safe-area-inset-bottom))] sm:pb-0">
					<div className="flex h-12 items-center gap-2 px-2">
						<Skeleton className="size-8 flex-none rounded-full" />
						<div className="flex flex-col gap-2">
							<Skeleton className="h-3 w-12" />
							<Skeleton className="h-3 w-32" />
						</div>
					</div>
				</div>
			</div>
		</div>
	);
}

/** Sits at the bottom of the chat, above the message box, where the latest messages land. */
export function MessagesSkeleton() {
	return (
		<div
			className="absolute inset-x-0 bottom-28 mx-auto flex max-w-[760px] flex-col gap-3 px-4 sm:px-5"
			role="status"
			aria-label="Loading messages"
		>
			<Skeleton className="h-10 w-2/5 self-end rounded-[20px]" />
			<Skeleton className="h-22 w-3/4 rounded-[20px]" />
			<Skeleton className="h-10 w-1/2 self-end rounded-[20px]" />
			<Skeleton className="h-34 w-4/5 rounded-[20px]" />
			<Skeleton className="h-10 w-1/4 self-end rounded-[20px]" />
			<Skeleton className="h-16 w-3/5 rounded-[20px]" />
		</div>
	);
}

export function ThreadSkeleton() {
	return (
		<>
			<main className="relative min-h-0 min-w-0 overflow-hidden bg-chat">
				<MessagesSkeleton />
				<div className="absolute inset-x-0 top-0 box-content flex h-14 items-center justify-center bg-chat pt-[env(safe-area-inset-top)]">
					<Skeleton className="h-9 w-24 rounded-full" />
				</div>
				<div className="absolute inset-x-0 bottom-0 px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
					<Skeleton className="mx-auto h-12 max-w-[760px] rounded-3xl" />
				</div>
			</main>
			<div className="hidden w-(--saved-panel-width,300px) overflow-hidden bg-panel lg:block">
				<div className="flex h-full flex-col items-center border-l px-4 pt-19">
					<Skeleton className="h-10 w-15 rounded-full" />
					<Skeleton className="mt-8 h-3 w-14" />
					<Skeleton className="mt-2.5 h-3 w-48" />
					<Skeleton className="mt-3 h-3 w-10" />
					<Skeleton className="mt-5 h-9 w-54 rounded-xl" />
					<Skeleton className="mt-10 h-13 w-full rounded-xl" />
					<Skeleton className="mt-10 h-18 w-full rounded-xl" />
				</div>
			</div>
		</>
	);
}
