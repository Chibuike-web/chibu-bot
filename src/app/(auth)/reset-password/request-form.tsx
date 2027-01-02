"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { startTransition, useState, type FormEvent } from "react";

import { AuthScreen } from "@/components/auth/auth-screen";
import { FormError } from "@/components/auth/form-error";
import { postAuth } from "@/components/auth/post-auth";
import { checkShown, SubmitButton, type SubmitState } from "@/components/auth/submit-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function RequestForm() {
	const router = useRouter();
	const [email, setEmail] = useState("");
	const [error, setError] = useState("");
	const [state, setState] = useState<SubmitState>("idle");

	async function submit(event: FormEvent) {
		event.preventDefault();
		setState("busy");
		setError("");

		const reply = await postAuth("reset-request", { email });
		if (!reply.ok) {
			setError(reply.error);
			setState("idle");
			return;
		}

		setState("done");
		await checkShown();
		startTransition(() => {
			router.push("/reset-password/sent");
			setState("idle");
		});
	}

	return (
		<AuthScreen title="Reset your password" text="We'll email you a link to choose a new one.">
			<form className="mt-6 flex flex-col gap-4" onChange={() => setError("")} onSubmit={submit}>
				<div className="flex flex-col gap-2">
					<Label htmlFor="reset-email">Email</Label>
					<Input
						className="text-base sm:text-sm"
						id="reset-email"
						type="email"
						autoComplete="email"
						required
						aria-invalid={error !== ""}
						value={email}
						onChange={(event) => setEmail(event.target.value)}
					/>
					<FormError>{error}</FormError>
				</div>
				<SubmitButton state={state} className="mt-8">
					Send link
				</SubmitButton>
			</form>
			<p className="mt-3 mb-0 text-center text-sm">
				<Link href="/sign-in" className="text-foreground no-underline">
					Back to sign in
				</Link>
			</p>
		</AuthScreen>
	);
}
