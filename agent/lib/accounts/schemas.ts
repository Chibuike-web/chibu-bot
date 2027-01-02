import { z } from "zod";

const email = z.string().trim().toLowerCase().pipe(z.email().max(254));
const newPassword = z.string().min(8).max(128);

export const accountSettingsSchema = z.object({
	BOT_ACCOUNT_KEY: z.string().min(32),
	BOT_APP_URL: z.url(),
	RESEND_API_KEY: z.string().optional(),
	BOT_EMAIL_FROM: z.string().optional(),
});

export const signUpSchema = z.object({
	email,
	password: newPassword,
	name: z.string().trim().max(80).default(""),
});
export const signInSchema = z.object({ email, password: z.string().min(1).max(128) });
export const resendSchema = z.object({ challengeId: z.uuid() });
export const verifySchema = z.object({ challengeId: z.uuid(), code: z.string().regex(/^\d{6}$/) });
export const pendingSignUpSchema = z.object({ challengeId: z.uuid(), email });
export const resetRequestSchema = z.object({ email });
export const resetSchema = z.object({ token: z.string().min(1).max(100), password: newPassword });
