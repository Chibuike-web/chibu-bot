import { z } from "zod";

import { avatars } from "./avatars";

export const profileSchema = z.object({
	name: z.string().max(200).optional(),
	photo: z
		.union([
			z.enum(avatars.map((avatar) => avatar.label)),
			z.literal("initials"),
			z
				.string()
				.max(300_000)
				.regex(/^data:image\/(webp|png);base64,[A-Za-z0-9+/]+=*$/),
			z.null(),
		])
		.optional(),
});

export const pageTitleSchema = z.object({
	connector: z.string().max(100),
	// An id only: Notion's fetch also takes any address.
	page: z.string().regex(/^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i),
});

export const signInStartSchema = z.object({
	// Only a path inside the console: anything looser would let a sign-in send the browser to another site.
	returnTo: z
		.string()
		.regex(/^\/bot(\/[^/\\\s]+)?$/)
		.optional(),
});
