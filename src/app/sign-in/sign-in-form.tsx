"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import { AuthScreen } from "@/components/auth/auth-screen";
import { PasswordInput } from "@/components/auth/password-input";
import { FormError } from "@/components/auth/form-error";
import { postAuth } from "@/components/auth/post-auth";
import { checkShown, SubmitButton, type SubmitState } from "@/components/auth/submit-button";

export function SignInForm() {
	const [email, setEmail] = useState("");
	const [password, setPassword] = useState("");
	const [error, setError] = useState("");
	const [state, setState] = useState<SubmitState>("idle");

	async function submit(event: FormEvent) {
		event.preventDefault();
		setState("busy");
		setError("");

		const reply = await postAuth("sign-in", { email, password });
		if (reply.ok) {
			setState("done");
			await checkShown();
			window.location.assign("/bot");
			return;
		}

		setError(reply.status === 401 ? "That email and password don't match." : reply.error);
		setState("idle");
	}

	return (
		<AuthScreen title="Sign in to Chibu" backHref="/welcome">
			<form className="mt-6 flex flex-col gap-6" onChange={() => setError("")} onSubmit={submit}>
				<div className="flex flex-col gap-2">
					<Label htmlFor="sign-in-email">Email</Label>
					<Input
						className="text-base sm:text-sm"
						id="sign-in-email"
						type="email"
						autoComplete="email"
						required
						value={email}
						onChange={(event) => setEmail(event.target.value)}
					/>
				</div>
				<div className="flex flex-col gap-2">
					<div className="flex items-center justify-between gap-3">
						<Label htmlFor="sign-in-password">Password</Label>
						<Link
							href="/reset-password"
							className="text-sm leading-none text-foreground no-underline"
						>
							Forgot password?
						</Link>
					</div>
					<PasswordInput
						id="sign-in-password"
						autoComplete="current-password"
						required
						aria-invalid={error !== ""}
						value={password}
						onChange={(event) => setPassword(event.target.value)}
					/>
					<FormError>{error}</FormError>
				</div>
				<SubmitButton state={state} className="mt-6">
					Sign in
				</SubmitButton>
			</form>
			<p className="mt-3 mb-0 text-center text-sm text-muted-foreground">
				New to Chibu?{" "}
				<Link href="/sign-up" className="text-foreground no-underline">
					Create an account
				</Link>
			</p>
		</AuthScreen>
	);
}
