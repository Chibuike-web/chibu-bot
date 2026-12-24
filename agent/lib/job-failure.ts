import { NO_IMAGES } from "./gateway-errors";

export function lostConnection(error: string): boolean {
	return /Gateway request (?:failed|timed out)|Cannot connect to API/i.test(error);
}

export function jobFailure(error: string): string {
	if (/docker daemon/i.test(error)) return "The team computer is off.";
	if (lostConnection(error)) return "The internet connection was lost.";
	if (/rate limit exceeded|rate-limited the request/i.test(error))
		return "Too many requests right now. Wait a minute.";
	if (NO_IMAGES.test(error) || /reads text only/.test(error))
		return "This model can't see the screen. Choose one that can read images.";
	if (/connectOverCDP|Timeout \d+ms exceeded/i.test(error))
		return "The browser didn't respond in time.";
	if (/no longer on the roster/.test(error)) return "The Bot that had it is no longer on the team.";
	if (/The bot ended without a result/.test(error)) return "It ended without a result.";
	return "Something went wrong along the way.";
}
