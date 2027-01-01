"use client";

import { Autocomplete as AutocompletePrimitive } from "@base-ui/react/autocomplete";
import { cn } from "cn";
import { XIcon } from "lucide-react";

import { Button } from "@/components/ui/button";

const Autocomplete = AutocompletePrimitive.Root;

function AutocompleteInput({ className, children, ...props }: AutocompletePrimitive.Input.Props) {
	return (
		<AutocompletePrimitive.InputGroup
			data-slot="autocomplete-input-group"
			className={cn(
				"flex h-8 items-center gap-2.5 rounded-lg bg-secondary px-3.5 text-muted-foreground focus-within:ring-2 focus-within:ring-ring [&>svg]:flex-none [&>svg:not([class*='size-'])]:size-4",
				className,
			)}
		>
			{children}
			<AutocompletePrimitive.Input
				data-slot="autocomplete-input"
				className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-faint"
				{...props}
			/>
			<AutocompletePrimitive.Clear
				data-slot="autocomplete-clear"
				aria-label="Clear search"
				render={
					<Button
						variant="ghost"
						size="icon"
						className="-mr-2 size-6 rounded-full text-muted-foreground"
					/>
				}
			>
				<XIcon />
			</AutocompletePrimitive.Clear>
		</AutocompletePrimitive.InputGroup>
	);
}

function AutocompleteContent({
	className,
	side = "bottom",
	sideOffset = 4,
	align = "start",
	alignOffset = 0,
	...props
}: AutocompletePrimitive.Popup.Props &
	Pick<AutocompletePrimitive.Positioner.Props, "side" | "sideOffset" | "align" | "alignOffset">) {
	return (
		<AutocompletePrimitive.Portal>
			<AutocompletePrimitive.Positioner
				className="isolate z-50 outline-none"
				side={side}
				sideOffset={sideOffset}
				align={align}
				alignOffset={alignOffset}
			>
				<AutocompletePrimitive.Popup
					data-slot="autocomplete-content"
					className={cn(
						"w-(--anchor-width) max-w-(--available-width) overflow-hidden rounded-xl bg-popover text-popover-foreground shadow-float outline-none",
						className,
					)}
					{...props}
				/>
			</AutocompletePrimitive.Positioner>
		</AutocompletePrimitive.Portal>
	);
}

function AutocompleteList({ className, ...props }: AutocompletePrimitive.List.Props) {
	return (
		<AutocompletePrimitive.List
			data-slot="autocomplete-list"
			className={cn(
				"max-h-[min(22rem,var(--available-height))] scroll-py-1 overflow-y-auto overscroll-contain p-1 outline-none data-empty:p-0",
				className,
			)}
			{...props}
		/>
	);
}

function AutocompleteItem({ className, ...props }: AutocompletePrimitive.Item.Props) {
	return (
		<AutocompletePrimitive.Item
			data-slot="autocomplete-item"
			className={cn(
				"flex cursor-default items-start gap-2.5 rounded-lg px-2.5 py-1.5 text-sm outline-none select-none data-highlighted:bg-selected [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
				className,
			)}
			{...props}
		/>
	);
}

const AutocompleteGroup = AutocompletePrimitive.Group;

const AutocompleteCollection = AutocompletePrimitive.Collection;

function AutocompleteGroupLabel({ className, ...props }: AutocompletePrimitive.GroupLabel.Props) {
	return (
		<AutocompletePrimitive.GroupLabel
			data-slot="autocomplete-group-label"
			className={cn("px-2.5 pt-2 pb-1 text-xs font-medium text-muted-foreground", className)}
			{...props}
		/>
	);
}

function AutocompleteEmpty({ className, ...props }: AutocompletePrimitive.Empty.Props) {
	return (
		<AutocompletePrimitive.Empty
			data-slot="autocomplete-empty"
			className={cn(
				"flex flex-col items-center gap-2 py-8 text-sm text-muted-foreground empty:hidden",
				className,
			)}
			{...props}
		/>
	);
}

export {
	Autocomplete,
	AutocompleteInput,
	AutocompleteContent,
	AutocompleteList,
	AutocompleteItem,
	AutocompleteGroup,
	AutocompleteGroupLabel,
	AutocompleteCollection,
	AutocompleteEmpty,
};
