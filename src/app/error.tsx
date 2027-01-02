"use client";

import { ErrorScreen } from "./error-screen";

export default function ErrorPage({ retry }: { retry: () => void }) {
	return <ErrorScreen retry={retry} />;
}
