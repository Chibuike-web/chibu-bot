export function lostConnection(error: string): boolean {
	return /Gateway request (?:failed|timed out)|Cannot connect to API/i.test(error);
}

export function jobFailure(error: string): string {
	if (/docker daemon/i.test(error)) return "The team computer is off.";
	if (lostConnection(error)) return "The internet connection was lost.";
	if (/connectOverCDP|Timeout \d+ms exceeded/i.test(error))
		return "The browser didn't respond in time.";
	if (/no longer on the roster/.test(error)) return "The Bot that had it is no longer on the team.";
	if (/The bot ended without a result/.test(error)) return "It ended without a result.";
	return "Something went wrong along the way.";
}
