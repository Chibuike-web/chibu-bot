"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { startTransition, useState, type FormEvent } from "react";

import { AuthScreen } from "@/components/auth/auth-screen";
import { PasswordInput } from "@/components/auth/password-input";
import { FormError } from "@/components/auth/form-error";
import { postAuth } from "@/components/auth/post-auth";
import { checkShown, SubmitButton, type SubmitState } from "@/components/auth/submit-button";
import { Label } from "@/components/ui/label";

export function NewPasswordForm() {
	const router = useRouter();
	const [password, setPassword] = useState("");
	const [error, setError] = useState("");
	const [state, setState] = useState<SubmitState>("idle");

	async function submit(event: FormEvent) {
		event.preventDefault();
		setError("");
		if (password.length < 8) {
			setError("That's too short. Use at least 8 characters.");
			return;
		}

		const token = new URLSearchParams(window.location.hash.slice(1)).get("token");
		if (!token) {
			setError("That reset link is wrong or has expired.");
			return;
		}

		setState("busy");
		const reply = await postAuth("reset", { token, password });
		if (!reply.ok) {
			setError(reply.error);
			setState("idle");
			return;
		}

		setState("done");
		await checkShown();
		startTransition(() => {
			router.replace("/reset-password/changed");
			setState("idle");
		});
	}

	return (
		<AuthScreen title="Choose a new password">
			<form className="mt-6 flex flex-col gap-4" onSubmit={submit}>
				<div className="flex flex-col gap-2">
					<Label htmlFor="new-password">New password</Label>
					<PasswordInput
						id="new-password"
						autoComplete="new-password"
						required
						maxLength={128}
						aria-invalid={error !== ""}
						value={password}
						onChange={(event) => setPassword(event.target.value)}
					/>
					<FormError>{error}</FormError>
				</div>
				<SubmitButton state={state} className="mt-8">
					Save password
				</SubmitButton>
			</form>
			<p className="mt-3 mb-0 text-center text-sm">
				<Link href="/reset-password" className="text-foreground no-underline">
					Ask for a new link
				</Link>
			</p>
		</AuthScreen>
	);
}
