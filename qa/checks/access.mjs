import { expect } from "../harness.mjs";

/** The console API is the whole product's front door: it has to open. */
export default [
	{
		name: "access: the console opens",
		run: async ({ call }) => {
			const state = await call("/bot/v1/state");
			expect(state.status, 200, "a read", { body: state.body });
			expect(Array.isArray(state.body?.members), true, "the state has a roster", {
				body: state.body,
			});
			return `${state.body.members.length} members`;
		},
	},
];
