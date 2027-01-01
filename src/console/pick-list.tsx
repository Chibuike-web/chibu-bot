"use client";

import { useRef, useState } from "react";

import { Drawer } from "@base-ui/react/drawer";
import { CheckIcon, ChevronDownIcon } from "lucide-react";

import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
	selectTriggerClass,
} from "@/components/ui/select";
import { useMediaQuery } from "@/hooks/use-media-query";
import { cn } from "@/lib/utils";

import { PhoneDrawer } from "./phone-drawer";

export function PickList<Value extends string>({
	label,
	options,
	value,
	placeholder,
	id,
	invalid,
	disabled,
	align,
	className,
	onPick,
}: {
	label: string;
	options: readonly { readonly value: Value; readonly label: string }[];
	value: Value;
	placeholder?: string;
	id?: string;
	invalid?: boolean;
	disabled?: boolean;
	align?: "start" | "end";
	className?: string;
	onPick: (value: Value) => void;
}) {
	const isMobile = useMediaQuery("(width < 40rem)");
	const [open, setOpen] = useState(false);
	const picked = useRef<HTMLButtonElement>(null);
	const text = options.find((option) => option.value === value)?.label ?? placeholder;
	const pick = (next: Value | null) => {
		if (next !== null) onPick(next);
	};

	if (!isMobile)
		return (
			<Select items={options} value={value} disabled={disabled} onValueChange={pick}>
				<SelectTrigger id={id} aria-label={label} aria-invalid={invalid} className={className}>
					<SelectValue placeholder={placeholder} />
				</SelectTrigger>
				<SelectContent align={align}>
					{options.map((option) => (
						<SelectItem key={option.value} value={option.value}>
							{option.label}
						</SelectItem>
					))}
				</SelectContent>
			</Select>
		);

	return (
		<>
			<button
				type="button"
				id={id}
				data-size="default"
				aria-label={`${label}: ${text}`}
				aria-invalid={invalid}
				aria-haspopup="dialog"
				aria-expanded={open}
				disabled={disabled}
				className={cn(selectTriggerClass, className)}
				onClick={() => setOpen(true)}
			>
				<span className="min-w-0 truncate">{text}</span>
				<ChevronDownIcon className="text-muted-foreground" />
			</button>
			<PhoneDrawer
				label={label}
				open={open}
				onClose={() => setOpen(false)}
				initialFocus={picked}
				className="max-h-[70dvh]"
			>
				<div className="min-h-0 flex-1 touch-auto overflow-y-auto px-2 pt-2 pb-4">
					{options.map((option) => (
						<Drawer.Close
							key={option.value}
							ref={option.value === value ? picked : undefined}
							aria-current={option.value === value}
							className="flex min-h-11 w-full items-center justify-between gap-3 rounded-lg px-3 text-left outline-none focus-visible:bg-accent active:bg-accent"
							onClick={() => onPick(option.value)}
						>
							{option.label}
							{option.value === value ? <CheckIcon className="size-4 flex-none" /> : null}
						</Drawer.Close>
					))}
				</div>
			</PhoneDrawer>
		</>
	);
}
