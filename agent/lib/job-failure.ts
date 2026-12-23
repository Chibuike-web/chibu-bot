export function jobFailure(error: string): string {
	if (/docker daemon/i.test(error)) return "The team computer is off.";
	if (/connectOverCDP|Timeout \d+ms exceeded/i.test(error))
		return "The browser didn't respond in time.";
	if (/no longer on the roster/.test(error)) return "The Bot that had it is no longer on the team.";
	if (/The bot ended without a result/.test(error)) return "It ended without a result.";
	return "Something went wrong along the way.";
}
