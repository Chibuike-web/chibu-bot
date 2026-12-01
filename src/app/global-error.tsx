"use client";

import "./globals.css";

import { ErrorScreen } from "./error-screen";
import { THEME_SCRIPT } from "./theme-script";

/**
 * Replaces the root layout when that itself fails, so it brings its own
 * document, styles and theme script: none of the layout's reach it.
 */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
	return (
		<html lang="en" suppressHydrationWarning>
			<head>
				<title>Something went wrong · chibu-bot</title>
				<script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
			</head>
			<body>
				<ErrorScreen error={error} retry={retry} />
			</body>
		</html>
	);
}
