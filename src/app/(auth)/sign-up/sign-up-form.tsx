"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { startTransition, useState, type FormEvent } from "react";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "cn";

import { AuthScreen } from "@/components/auth/auth-screen";
import { PasswordInput } from "@/components/auth/password-input";
import { postAuth } from "@/components/auth/post-auth";
import { checkShown, SubmitButton, type SubmitState } from "@/components/auth/submit-button";

export function SignUpForm() {
	const router = useRouter();
	const [name, setName] = useState("");
	const [email, setEmail] = useState("");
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

		setState("busy");
		const reply = await postAuth("sign-up", { name, email, password });
		if (!reply.ok) {
			setError(reply.error);
			setState("idle");
			return;
		}

		setState("done");
		await checkShown();
		startTransition(() => {
			router.push("/sign-up/verify");
			setState("idle");
		});
	}

	return (
		<AuthScreen
			title="Create your account"
			backHref="/welcome"
			text="We'll email you a code to check the address is yours."
		>
			<form className="mt-6 flex flex-col gap-6" onChange={() => setError("")} onSubmit={submit}>
				<div className="flex flex-col gap-2">
					<Label htmlFor="sign-up-name">Name (optional)</Label>
					<Input
						className="text-base sm:text-sm"
						id="sign-up-name"
						autoComplete="name"
						maxLength={80}
						value={name}
						onChange={(event) => setName(event.target.value)}
					/>
				</div>
				<div className="flex flex-col gap-2">
					<Label htmlFor="sign-up-email">Email</Label>
					<Input
						className="text-base sm:text-sm"
						id="sign-up-email"
						type="email"
						autoComplete="email"
						required
						value={email}
						onChange={(event) => setEmail(event.target.value)}
					/>
				</div>
				<div className="flex flex-col gap-2">
					<Label htmlFor="sign-up-password">Password</Label>
					<PasswordInput
						id="sign-up-password"
						autoComplete="new-password"
						required
						maxLength={128}
						aria-invalid={error !== ""}
						value={password}
						onChange={(event) => setPassword(event.target.value)}
					/>
					<p
						role={error ? "alert" : undefined}
						className={cn("m-0 text-sm", error ? "text-destructive" : "text-muted-foreground")}
					>
						{error || "At least 8 characters."}
					</p>
				</div>
				<SubmitButton state={state} className="mt-6">
					Create account
				</SubmitButton>
			</form>
			<p className="mt-3 mb-0 text-center text-sm text-muted-foreground">
				Already have an account?{" "}
				<Link href="/sign-in" className="text-foreground no-underline">
					Sign in
				</Link>
			</p>
		</AuthScreen>
	);
}
