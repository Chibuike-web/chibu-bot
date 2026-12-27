import { defineDynamic } from "eve/tools";

import { turnCapabilities } from "../lib/turn-tools";
import tool from "../subagents/teammate/tools/save_artifact";

export default defineDynamic(() => ({
	...tool,
	availableInSubagents: false,
	deferred: !turnCapabilities.get().files,
}));
