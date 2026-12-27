import { defineTool } from "eve/tools";
import type { EditFileToolOutput } from "eve/tools/edit_file";

import { COMPUTER_PATHS } from "../../../lib/computer";
import { isolatedEditFile } from "../../../lib/computer/shell";
import { afterPoint, journal } from "../lib/journal";

const KEPT = [COMPUTER_PATHS.bots, COMPUTER_PATHS.shared];

export default defineTool({
	...isolatedEditFile,
	async execute(input, ctx) {
		// A rewind point saved in this same step is taken before this changes any file.
		await afterPoint(ctx);
		const output = (await isolatedEditFile.execute(input, ctx)) as EditFileToolOutput;
		if (KEPT.some((root) => output.path.startsWith(`${root}/`))) {
			await journal(ctx, {
				kind: "file",
				text: `Edited ${output.path}`,
				data: { path: output.path },
			});
		}
		return output;
	},
});
