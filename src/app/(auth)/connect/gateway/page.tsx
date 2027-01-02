import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { nextStep } from "../../../../../agent/lib/accounts/directory";
import { ConnectForm, type ConnectField } from "../connect-form";
import { signedIn } from "../session";

export const metadata: Metadata = {
	title: "Connect Vercel AI Gateway",
};

const FIELDS: ConnectField[] = [
	{
		name: "key",
		label: "API key",
		type: "password",
		hint: "Create one on your Vercel dashboard, under AI Gateway.",
	},
];

export default function ConnectGatewayPage() {
	return (
		<Suspense fallback={null}>
			<ConnectGateway />
		</Suspense>
	);
}

async function ConnectGateway() {
	const { workspaceId } = await signedIn();
	if ((await nextStep(workspaceId)) === "/connect/sandbox") redirect("/connect/sandbox");

	return (
		<ConnectForm
			service="gateway"
			step="Step 2 of 2"
			title="Connect Vercel AI Gateway"
			text="What your Bots use is billed to your Vercel account."
			backHref="/connect/sandbox"
			fields={FIELDS}
			action="Connect gateway"
			note="Stored encrypted. Your Bots never see it."
			nextHref="/connect/done"
		/>
	);
}
