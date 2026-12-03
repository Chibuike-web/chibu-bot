import { useCallback, useState } from "react";

export function useMeasure<T extends HTMLElement>() {
	const [bounds, setBounds] = useState({ width: 0, height: 0 });

	const ref = useCallback((element: T | null) => {
		if (!element) return;
		const measure = () => setBounds({ width: element.offsetWidth, height: element.offsetHeight });
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(element);
		return () => observer.disconnect();
	}, []);

	return [ref, bounds] as const;
}
