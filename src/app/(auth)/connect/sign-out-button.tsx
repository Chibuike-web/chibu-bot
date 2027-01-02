"use client";

import { useState } from "react";

import { postAuth } from "@/components/auth/post-auth";
import { Button } from "@/components/ui/button";

export function SignOutButton() {
	const [error, setError] = useState("");

	async function signOut() {
		const reply = await postAuth("sign-out", {});
		if (!reply.ok) {
			setError(reply.error);
			return;
		}

		window.location.assign("/welcome");
	}

	return (
		<div className="fixed top-[max(1rem,env(safe-area-inset-top))] left-2 flex items-center gap-2 sm:left-4">
			<Button variant="ghost" onClick={signOut}>
				Sign out
			</Button>
			{error && (
				<p role="alert" className="m-0 text-sm text-destructive">
					{error}
				</p>
			)}
		</div>
	);
}
