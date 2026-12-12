import { Suspense, type ReactNode } from "react";
import { Console } from "@/console/console";

// Keep the board, dialogs and panel state mounted as the selected thread changes.
export default function ThreadLayout({ children }: { children: ReactNode }) {
	return (
		<>
			<Suspense fallback={null}>
				<Console />
			</Suspense>
			{children}
		</>
	);
}
