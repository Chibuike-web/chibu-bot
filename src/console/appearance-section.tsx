"use client";

import { Tabs, TabsIndicator, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { type ThemePreference, useThemePreference } from "./theme";
import { PageBody, PageHeading } from "./usage-page";

const THEMES: readonly { readonly value: ThemePreference; readonly label: string }[] = [
	{ value: "system", label: "System" },
	{ value: "light", label: "Light" },
	{ value: "dark", label: "Dark" },
];

export function AppearanceSection() {
	const [themePreference, changeThemePreference] = useThemePreference();

	return (
		<PageBody className="max-w-[760px] gap-4">
			<PageHeading title="Appearance" />
			<ul className="m-0 list-none p-0">
				<li className="flex items-center justify-between gap-4 border-b border-border px-1.5 py-4 text-sm">
					<span>Theme</span>
					<Tabs value={themePreference} onValueChange={changeThemePreference}>
						<TabsList
							aria-label="Theme"
							className="relative gap-0.5 rounded-xl bg-secondary p-1 group-data-horizontal/tabs:h-9 group-data-vertical/tabs:h-9 group-data-vertical/tabs:flex-row"
						>
							{THEMES.map((theme) => (
								<TabsTrigger
									key={theme.value}
									value={theme.value}
									className="relative z-1 h-7 rounded-lg px-3 text-sm text-muted-foreground group-data-vertical/tabs:w-auto group-data-vertical/tabs:justify-center data-active:bg-transparent data-active:text-foreground group-data-[variant=default]/tabs-list:data-active:shadow-none dark:data-active:border-transparent dark:data-active:bg-transparent"
								>
									{theme.label}
								</TabsTrigger>
							))}
							<TabsIndicator className="rounded-lg bg-card shadow-raised dark:bg-selected dark:shadow-none" />
						</TabsList>
					</Tabs>
				</li>
			</ul>
		</PageBody>
	);
}
