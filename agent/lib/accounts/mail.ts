import { accountConfig } from "./config";

interface Email {
	readonly to: string;
	readonly subject: string;
	readonly text: string;
}

export async function sendEmail(email: Email): Promise<void> {
	const { RESEND_API_KEY, BOT_EMAIL_FROM } = accountConfig();

	if (!RESEND_API_KEY || !BOT_EMAIL_FROM) {
		// The log holds live codes and reset links, so never print them on a deployed server.
		if (process.env.NODE_ENV === "production")
			throw new Error("Set RESEND_API_KEY and BOT_EMAIL_FROM to send account emails.");
		console.log(`[accounts] Email to ${email.to}\n${email.subject}\n${email.text}`);
		return;
	}

	const response = await fetch("https://api.resend.com/emails", {
		method: "POST",
		headers: {
			authorization: `Bearer ${RESEND_API_KEY}`,
			"content-type": "application/json",
		},
		body: JSON.stringify({ from: BOT_EMAIL_FROM, ...email }),
		signal: AbortSignal.timeout(10_000),
	});

	if (!response.ok)
		throw new Error(`Resend refused an account email with status ${response.status}.`);
}
