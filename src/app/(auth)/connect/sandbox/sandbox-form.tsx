"use client";

import { useRouter } from "next/navigation";
import { startTransition, useState, type ChangeEvent, type FormEvent } from "react";

import { AuthScreen } from "@/components/auth/auth-screen";
import { FormError } from "@/components/auth/form-error";
import { postAuth } from "@/components/auth/post-auth";
import { checkShown, SubmitButton, type SubmitState } from "@/components/auth/submit-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Field = "token" | "teamId" | "projectId";

const FIELDS: { name: Field; label: string; type: string; hint: string }[] = [
	{
		name: "token",
		label: "Access token",
		type: "password",
		hint: "In your account settings, under Tokens. Limit it to one project you only use for Chibu, and set an expiry date.",
	},
	{ name: "teamId", label: "Team ID", type: "text", hint: "Team settings, under General." },
	{
		name: "projectId",
		label: "Project ID",
		type: "text",
		hint: "Project settings, under General.",
	},
];

export function SandboxForm() {
	const router = useRouter();
	const [values, setValues] = useState({ token: "", teamId: "", projectId: "" });
	const [refused, setRefused] = useState<{ field?: string; error: string } | null>(null);
	const [state, setState] = useState<SubmitState>("idle");

	function change(event: ChangeEvent<HTMLInputElement>) {
		const { name, value } = event.target;
		setValues({ ...values, [name]: value });
		setRefused(null);
	}

	async function submit(event: FormEvent) {
		event.preventDefault();
		setRefused(null);
		setState("busy");

		const reply = await postAuth("sandbox", values);
		if (!reply.ok) {
			setRefused(reply);
			setState("idle");
			return;
		}

		setState("done");
		await checkShown();
		startTransition(() => {
			router.push("/bot");
			setState("idle");
		});
	}

	return (
		<AuthScreen
			title="Connect Vercel Sandbox"
			text="Your Bots' computer runs on your Vercel account, and Vercel bills you for it."
		>
			<form className="mt-6 flex flex-col gap-4" onSubmit={submit}>
				{FIELDS.map(({ name, label, type, hint }) => {
					const wrong = refused?.field === name;

					return (
						<div key={name} className="flex flex-col gap-2">
							<Label htmlFor={name} className={wrong ? "text-destructive" : undefined}>
								{label}
							</Label>
							<Input
								className="text-base sm:text-sm"
								id={name}
								name={name}
								type={type}
								autoComplete="off"
								autoCapitalize="none"
								spellCheck={false}
								required
								aria-invalid={wrong}
								value={values[name]}
								onChange={change}
							/>
							{wrong ? (
								<p role="alert" className="m-0 text-sm text-destructive">
									{refused.error}
								</p>
							) : (
								<p className="m-0 text-sm text-muted-foreground">{hint}</p>
							)}
						</div>
					);
				})}
				<FormError>{refused && !refused.field ? refused.error : ""}</FormError>
				<SubmitButton state={state} className="mt-4">
					{refused ? "Try again" : "Connect sandbox"}
				</SubmitButton>
			</form>
			<p className="mt-3 mb-0 text-center text-sm text-muted-foreground">
				Stored encrypted. Your Bots never see them.
			</p>
		</AuthScreen>
	);
}
