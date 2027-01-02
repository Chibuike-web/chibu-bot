"use client";

import { useRouter } from "next/navigation";
import { startTransition, useState, type ChangeEvent, type FormEvent } from "react";

import { AuthScreen } from "@/components/auth/auth-screen";
import { FormError } from "@/components/auth/form-error";
import { postAuth } from "@/components/auth/post-auth";
import { checkShown, SubmitButton, type SubmitState } from "@/components/auth/submit-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export interface ConnectField {
	readonly name: string;
	readonly label: string;
	readonly type: "password" | "text";
	readonly hint: string;
}

export function ConnectForm({
	service,
	step,
	title,
	text,
	backHref,
	fields,
	action,
	note,
	nextHref,
}: {
	service: "sandbox" | "gateway";
	step: string;
	title: string;
	text: string;
	backHref?: string;
	fields: readonly ConnectField[];
	action: string;
	note: string;
	nextHref: string;
}) {
	const router = useRouter();
	const [values, setValues] = useState<Record<string, string>>({});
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

		const reply = await postAuth(service, values);
		if (!reply.ok) {
			setRefused(reply);
			setState("idle");
			return;
		}

		setState("done");
		await checkShown();
		startTransition(() => {
			router.push(nextHref);
			setState("idle");
		});
	}

	return (
		<AuthScreen step={step} title={title} text={text} backHref={backHref}>
			<form className="mt-6 flex flex-col gap-4" onSubmit={submit}>
				{fields.map(({ name, label, type, hint }) => {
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
								value={values[name] ?? ""}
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
					{refused ? "Try again" : action}
				</SubmitButton>
			</form>
			<p className="mt-3 mb-0 text-center text-sm text-muted-foreground">{note}</p>
		</AuthScreen>
	);
}
