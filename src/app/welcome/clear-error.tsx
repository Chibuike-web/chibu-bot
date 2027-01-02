"use client";

import { useEffect } from "react";

export function ClearError() {
	useEffect(() => {
		window.history.replaceState(null, "", "/welcome");
	}, []);

	return null;
}
