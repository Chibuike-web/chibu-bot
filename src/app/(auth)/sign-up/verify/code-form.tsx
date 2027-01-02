"use client";

import { OTPField } from "@base-ui/react/otp-field";
import { useState, type FormEvent } from "react";

import { AuthScreen } from "@/components/auth/auth-screen";
import { AnimatedCollapse } from "@/components/ui/animated-collapse";
import { FormError } from "@/components/auth/form-error";
import { postAuth } from "@/components/auth/post-auth";
import { checkShown, SubmitButton, type SubmitState } from "@/components/auth/submit-button";

const DIGITS = [1, 2, 3, 4, 5, 6];

export function CodeForm({ email, challengeId }: { email: string; challengeId: string }) {
	const [code, setCode] = useState("");
	const [error, setError] = useState("");
	const [notice, setNotice] = useState("");
	const [state, setState] = useState<SubmitState>("idle");

	async function submit(event: FormEvent) {
		event.preventDefault();
		setState("busy");
		setError("");
		setNotice("");

		const reply = await postAuth("verify", { challengeId, code });
		if (reply.ok) {
			setState("done");
			await checkShown();
			window.location.assign("/bot");
			return;
		}

		setError(reply.error);
		setState("idle");
	}

	async function sendAgain() {
		setError("");
		setNotice("");

		const reply = await postAuth("resend", { challengeId });
		if (reply.ok) setNotice("Check your inbox for a new email.");
		else setError(reply.error);
	}

	return (
		<AuthScreen
			title="Check your email"
			text={`Enter the 6-digit code we sent to ${email}.`}
			backHref="/sign-up"
		>
			<form className="mt-6 flex flex-col" onSubmit={submit}>
				<label htmlFor="sign-up-code" className="sr-only">
					6-digit code
				</label>
				<OTPField.Root
					id="sign-up-code"
					length={DIGITS.length}
					value={code}
					onValueChange={setCode}
					className="grid grid-cols-6 gap-2"
				>
					{DIGITS.map((digit) => (
						<OTPField.Input
							key={digit}
							aria-label={`Digit ${digit} of the code`}
							aria-invalid={error !== ""}
							className="aspect-square w-full min-w-0 rounded-lg border border-input bg-transparent text-center text-base outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25 aria-invalid:border-destructive"
						/>
					))}
				</OTPField.Root>
				<FormError gap={0} className="pt-2">
					{error}
				</FormError>
				<SubmitButton state={state} className="mt-12" disabled={code.length < DIGITS.length}>
					Verify email
				</SubmitButton>
			</form>
			<p className="mt-3 mb-0 text-center text-sm text-muted-foreground">
				No email yet? Check spam, or{" "}
				<button
					type="button"
					className="cursor-pointer border-0 bg-transparent p-0 text-foreground"
					onClick={sendAgain}
				>
					send a new code
				</button>
			</p>
			<div role="status">
				<AnimatedCollapse>
					{notice ? (
						<p className="m-0 pt-2 text-center text-sm text-muted-foreground">{notice}</p>
					) : null}
				</AnimatedCollapse>
			</div>
		</AuthScreen>
	);
}
