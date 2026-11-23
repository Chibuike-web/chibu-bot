import { useCallback, useSyncExternalStore } from "react";

export function useMediaQuery(query: string, serverFallback = false): boolean {
	const subscribe = useCallback(
		(callback: () => void) => {
			const mediaQueryList = window.matchMedia(query);
			mediaQueryList.addEventListener("change", callback);
			return () => mediaQueryList.removeEventListener("change", callback);
		},
		[query],
	);

	const getSnapshot = () => window.matchMedia(query).matches;
	const getServerSnapshot = () => serverFallback;

	return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
