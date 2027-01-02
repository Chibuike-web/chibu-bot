import type { Metadata } from "next";
import Link from "next/link";

import { AuthScreen } from "@/components/auth/auth-screen";
import { buttonVariants } from "@/components/ui/button";

export const metadata: Metadata = {
	title: "Your password is changed",
};

export default function PasswordChangedPage() {
	return (
		<AuthScreen title="Your password is changed" text="You're signed out everywhere.">
			<Link href="/sign-in" className={buttonVariants({ className: "mt-12" })}>
				Sign in
			</Link>
		</AuthScreen>
	);
}
