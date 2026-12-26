const realFetch = globalThis.fetch;

const usage = {
	inputTokens: { total: 10, noCache: 10, cacheRead: 0 },
	outputTokens: { total: 5, text: 5, reasoning: 0 },
};
const finishReason = { unified: "stop", raw: "stop" };

function lastUserText(prompt) {
	const message = prompt.findLast((entry) => entry.role === "user");
	return message.content.findLast((part) => part.type === "text").text;
}

function streamed(text) {
	const parts = [
		{ type: "stream-start", warnings: [] },
		{ type: "text-start", id: "reply" },
		{ type: "text-delta", id: "reply", delta: text },
		{ type: "text-end", id: "reply" },
		{ type: "finish", finishReason, usage },
	];
	const lines = parts.map((part) => `data: ${JSON.stringify(part)}\n\n`);
	return new Response(`${lines.join("")}data: [DONE]\n\n`, {
		headers: { "content-type": "text/event-stream" },
	});
}

globalThis.fetch = async (input, init) => {
	const url = new URL(input instanceof Request ? input.url : input);
	if (url.hostname !== "ai-gateway.vercel.sh") return realFetch(input, init);
	if (!url.pathname.endsWith("/language-model"))
		return new Response("The pretend model only answers model calls.", { status: 503 });

	const request = new Request(input, init);
	const { prompt } = await request.json();
	const reply = `You said: ${lastUserText(prompt)}`;
	if (request.headers.get("ai-language-model-streaming") === "true") return streamed(reply);
	return Response.json({
		content: [{ type: "text", text: reply }],
		finishReason,
		usage,
		warnings: [],
	});
};
