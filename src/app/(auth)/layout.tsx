import { redirect } from "next/navigation";
import { connection } from "next/server";
import { type ReactNode, Suspense } from "react";

import { accountsEnabled } from "../../../agent/lib/accounts/config";

export default function AuthLayout({ children }: { children: ReactNode }) {
	return (
		<main className="grid min-h-dvh place-items-center px-4 py-6">
			<Suspense fallback={null}>
				<AccountsOnly>{children}</AccountsOnly>
			</Suspense>
		</main>
	);
}

async function AccountsOnly({ children }: { children: ReactNode }) {
	await connection();
	if (!accountsEnabled()) redirect("/sign-in");

	return children;
}
