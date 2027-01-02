import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";

import { readSession, SESSION_COOKIE } from "../../../../../agent/lib/accounts/accounts";
import { SandboxForm } from "./sandbox-form";

export const metadata: Metadata = {
	title: "Connect Vercel Sandbox",
};

export default function ConnectSandboxPage() {
	return (
		<Suspense fallback={null}>
			<ConnectSandbox />
		</Suspense>
	);
}

async function ConnectSandbox() {
	await connection();
	const token = (await cookies()).get(SESSION_COOKIE)?.value;
	const session = token === undefined ? null : readSession(token);
	if (session === null) redirect("/welcome");

	return <SandboxForm />;
}
