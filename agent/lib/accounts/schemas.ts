import { z } from "zod";

const email = z.string().trim().toLowerCase().pipe(z.email().max(254));
const newPassword = z.string().min(8).max(128);

export const accountSettingsSchema = z.object({
	BOT_ACCOUNT_KEY: z.string().min(32),
	BOT_APP_URL: z.url(),
	RESEND_API_KEY: z.string().optional(),
	BOT_EMAIL_FROM: z.string().optional(),
	VERCEL_APP_CLIENT_ID: z.string().trim().optional(),
	VERCEL_APP_CLIENT_SECRET: z.string().trim().optional(),
});

export const vercelTokenSchema = z.object({ access_token: z.string().min(1) });
export const vercelProfileSchema = z.object({
	sub: z.string().min(1),
	email,
	email_verified: z.boolean().default(false),
	name: z
		.string()
		.trim()
		.transform((name) => name.slice(0, 80))
		.nullish(),
});
export type VercelProfile = z.infer<typeof vercelProfileSchema>;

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
export const gatewaySchema = z.object({
	key: z
		.string()
		.trim()
		.min(1, "Paste your API key.")
		.max(200, "That key is too long.")
		.regex(/^[\w.-]+$/, "That doesn't look like an API key. Copy the whole key again."),
});
export const sandboxSchema = z.object({
	token: z.string().trim().min(1, "Paste your access token.").max(200, "That token is too long."),
	teamId: z
		.string()
		.trim()
		.regex(/^team_\w{1,60}$/, "A team ID starts with team_."),
	projectId: z
		.string()
		.trim()
		.regex(/^prj_\w{1,60}$/, "A project ID starts with prj_."),
});
