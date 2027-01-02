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

const accountsSecret = z.string().min(32);

export const accountsServerSchema = z.object({
	BOT_ACCOUNTS_URL: z.url(),
	BOT_ACCOUNTS_SECRET: accountsSecret,
});
export const accountsListenSchema = z.object({
	PORT: z.coerce.number().default(3000),
	BOT_ACCOUNTS_SECRET: accountsSecret,
});

export const questionSchema = z.discriminatedUnion("ask", [
	z.object({ ask: z.literal("session"), token: z.string() }),
	z.object({ ask: z.literal("step"), workspaceId: z.string() }),
	z.object({
		ask: z.literal("secret"),
		workspaceId: z.string(),
		service: z.enum(["sandbox", "gateway"]),
	}),
	z.object({ ask: z.literal("rename"), email: z.string(), name: z.string().nullable() }),
	z.object({ ask: z.literal("vercel") }),
]);
export type Question = z.infer<typeof questionSchema>;

export const sessionSchema = z
	.object({ email: z.string(), name: z.string().nullable(), workspaceId: z.string() })
	.nullable();
export const answerSchema = z.string().nullable();
export const savedSchema = z.literal(true);
export const vercelReadySchema = z.boolean();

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
