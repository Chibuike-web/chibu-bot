import type { Metadata } from "next";
import { Suspense } from "react";

import { ConnectForm, type ConnectField } from "../connect-form";
import { signedIn } from "../session";
import { SignOutButton } from "../sign-out-button";

export const metadata: Metadata = {
	title: "Connect Vercel Sandbox",
};

const FIELDS: ConnectField[] = [
	{
		name: "token",
		label: "Access token",
		type: "password",
		hint: "In your account settings, under Tokens. Limit it to one project you only use for Chibu, and set an expiry date.",
	},
	{ name: "teamId", label: "Team ID", type: "text", hint: "Team settings, under General." },
	{
		name: "projectId",
		label: "Project ID",
		type: "text",
		hint: "Project settings, under General.",
	},
];

export default function ConnectSandboxPage() {
	return (
		<Suspense fallback={null}>
			<ConnectSandbox />
		</Suspense>
	);
}

async function ConnectSandbox() {
	await signedIn();

	return (
		<>
			<SignOutButton />
			<ConnectForm
				service="sandbox"
				step="Step 1 of 2"
				title="Connect Vercel Sandbox"
				text="Your Bots' computer runs on your Vercel account, and Vercel bills you for it."
				fields={FIELDS}
				action="Connect sandbox"
				note="Stored encrypted. Your Bots never see them."
				nextHref="/connect/gateway"
			/>
		</>
	);
}
