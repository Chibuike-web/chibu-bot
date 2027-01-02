import { io } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { SESSION_COOKIE, type Session } from "../../../../agent/lib/accounts/accounts";
import { findSession } from "../../../../agent/lib/accounts/directory";

export async function signedIn(): Promise<Session> {
	await io();
	const token = (await cookies()).get(SESSION_COOKIE)?.value;
	const session = token === undefined ? null : await findSession(token);
	if (session === null) redirect("/welcome");

	return session;
}
