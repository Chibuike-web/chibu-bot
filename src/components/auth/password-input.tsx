"use client";

import { useState, type ComponentProps } from "react";

import { Input } from "@/components/ui/input";

export function PasswordInput(props: ComponentProps<typeof Input>) {
	const [shown, setShown] = useState(false);

	function toggle() {
		setShown(!shown);
	}

	return (
		<div className="relative">
			<Input
				{...props}
				type={shown ? "text" : "password"}
				autoCapitalize="none"
				spellCheck={false}
				className="pr-16 text-base sm:text-sm"
			/>
			<button
				type="button"
				aria-label={shown ? "Hide password" : "Show password"}
				className="absolute inset-y-0 right-1 my-auto h-6 cursor-pointer rounded-md border-0 bg-transparent px-2 text-sm font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
				onClick={toggle}
			>
				{shown ? "Hide" : "Show"}
			</button>
		</div>
	);
}
