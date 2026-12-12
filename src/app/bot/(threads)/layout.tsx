import { Suspense, type ReactNode } from "react";
import { Console } from "@/console/console";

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
