import { defineDynamic, type ToolDefinition } from "eve/tools";

import { turnCapabilities } from "../lib/turn-tools";
import { pageOpen } from "../subagents/teammate/lib/page-open";
import browse from "../subagents/teammate/tools/browse";
import { tool as page_click } from "../subagents/teammate/tools/page_click";
import { tool as page_confirm } from "../subagents/teammate/tools/page_confirm";
import { tool as page_fill } from "../subagents/teammate/tools/page_fill";
import { tool as page_get } from "../subagents/teammate/tools/page_get";
import { tool as page_pilot } from "../subagents/teammate/tools/page_pilot";
import { tool as page_read } from "../subagents/teammate/tools/page_read";
import { tool as page_screenshot } from "../subagents/teammate/tools/page_screenshot";
import { tool as page_set } from "../subagents/teammate/tools/page_set";
import { tool as page_snapshot } from "../subagents/teammate/tools/page_snapshot";
import { tool as page_tool } from "../subagents/teammate/tools/page_tool";
import { tool as page_tools } from "../subagents/teammate/tools/page_tools";
import { tool as page_upload } from "../subagents/teammate/tools/page_upload";
import { tool as page_wait } from "../subagents/teammate/tools/page_wait";
import request_takeover from "../subagents/teammate/tools/request_takeover";

const start: Record<string, ToolDefinition<any, any>> = { browse, request_takeover };
const onPage: Record<string, ToolDefinition<any, any>> = {
	page_click,
	page_confirm,
	page_fill,
	page_get,
	page_pilot,
	page_read,
	page_screenshot,
	page_set,
	page_snapshot,
	page_tool,
	page_tools,
	page_upload,
	page_wait,
};

const offer = (tools: Record<string, ToolDefinition<any, any>>, listed: boolean) =>
	Object.fromEntries(
		Object.entries(tools).map(([name, tool]) => [
			name,
			{ ...tool, availableInSubagents: false, deferred: !listed },
		]),
	);

/** The Bots' browser, for HQ's own chat. */
export default defineDynamic(() => {
	const { browser } = turnCapabilities.get();
	return { ...offer(start, browser), ...offer(onPage, browser && pageOpen.get()) };
});
