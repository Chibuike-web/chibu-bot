import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { SIGN_UP_COOKIE } from "../../../../../agent/lib/accounts/accounts";
import { pendingSignUpSchema } from "../../../../../agent/lib/accounts/schemas";
import { CodeForm } from "./code-form";

export const metadata: Metadata = {
	title: "Check your email",
};

export default function VerifyPage() {
	return (
		<Suspense fallback={null}>
			<Verify />
		</Suspense>
	);
}

async function Verify() {
	const value = (await cookies()).get(SIGN_UP_COOKIE)?.value;
	const pending = pendingSignUpSchema.safeParse(Object.fromEntries(new URLSearchParams(value)));
	if (!pending.success) redirect("/sign-up");

	const { challengeId, email } = pending.data;
	return <CodeForm key={challengeId} email={email} challengeId={challengeId} />;
}
