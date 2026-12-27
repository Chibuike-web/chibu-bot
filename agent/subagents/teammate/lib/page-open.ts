import { defineState } from "eve/context";
import { defineDynamic, type ToolDefinition } from "eve/tools";

/** Whether this session has opened a page, set by the tabs hook. */
export const pageOpen = defineState("browser.page-open", () => false);

/** A tool that acts on the page, listed once there is one. Until then it is found with `eve__search`. */
export const oncePageOpen = (tool: ToolDefinition<any, any>) =>
	defineDynamic(() => (pageOpen.get() ? tool : { ...tool, deferred: true }));
