import { createHash, randomBytes } from "node:crypto";

import { accountConfig } from "./config";
import { type VercelProfile, vercelProfileSchema, vercelTokenSchema } from "./schemas";

const AUTHORIZE_URL = "https://vercel.com/oauth/authorize";
const TOKEN_URL = "https://api.vercel.com/login/oauth/token";
const PROFILE_URL = "https://api.vercel.com/login/oauth/userinfo";

/** The app registered in the Vercel dashboard, or null when this server has none. */
export function vercelApp() {
	const config = accountConfig();
	const clientId = config.VERCEL_APP_CLIENT_ID;
	const clientSecret = config.VERCEL_APP_CLIENT_SECRET;
	if (!clientId || !clientSecret) return null;

	const redirectUri = new URL("/bot/v1/auth/vercel/callback", config.BOT_APP_URL).href;
	return { clientId, clientSecret, redirectUri };
}

type VercelApp = NonNullable<ReturnType<typeof vercelApp>>;

export function startVercelSignIn({ clientId, redirectUri }: VercelApp) {
	const state = randomBytes(32).toString("base64url");
	const verifier = randomBytes(32).toString("base64url");

	const url = new URL(AUTHORIZE_URL);
	url.search = new URLSearchParams({
		client_id: clientId,
		redirect_uri: redirectUri,
		response_type: "code",
		scope: "openid email profile",
		state,
		code_challenge: createHash("sha256").update(verifier).digest("base64url"),
		code_challenge_method: "S256",
	}).toString();

	return { url: url.href, state, verifier };
}

export async function vercelProfile(
	{ clientId, clientSecret, redirectUri }: VercelApp,
	code: string,
	verifier: string,
): Promise<VercelProfile> {
	const tokenResponse = await fetch(TOKEN_URL, {
		method: "POST",
		body: new URLSearchParams({
			grant_type: "authorization_code",
			client_id: clientId,
			client_secret: clientSecret,
			code,
			code_verifier: verifier,
			redirect_uri: redirectUri,
		}),
		signal: AbortSignal.timeout(15_000),
	});
	if (!tokenResponse.ok)
		throw new Error(`Vercel refused the sign-in code (${tokenResponse.status}).`);
	const { access_token } = vercelTokenSchema.parse(await tokenResponse.json());

	const profileResponse = await fetch(PROFILE_URL, {
		headers: { authorization: `Bearer ${access_token}` },
		signal: AbortSignal.timeout(15_000),
	});
	if (!profileResponse.ok)
		throw new Error(`Vercel refused the profile request (${profileResponse.status}).`);
	return vercelProfileSchema.parse(await profileResponse.json());
}
