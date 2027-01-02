import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { AuthScreen } from "@/components/auth/auth-screen";

import { RESET_COOKIE } from "../../../../../agent/lib/accounts/accounts";

export const metadata: Metadata = {
	title: "Check your email",
};

export default function SentPage() {
	return (
		<Suspense fallback={null}>
			<Sent />
		</Suspense>
	);
}

async function Sent() {
	const email = (await cookies()).get(RESET_COOKIE)?.value;
	if (!email) redirect("/reset-password");

	return (
		<AuthScreen
			title="Check your email"
			text={`If ${email} has an account, we sent it a link to choose a new password.`}
			backHref="/reset-password"
		/>
	);
}
