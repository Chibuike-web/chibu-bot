<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Working with the owner

- Deliberate first. When the owner reports a problem or asks for a change, look into it and explain what you found and what you would change, in plain words, then stop.
- Write code only on the owner's go-ahead. Reading files, running the app, measuring and testing are fine; editing, committing and pushing wait for a clear "go ahead" (or "yes, do it") for that change.
- A go-ahead covers only the change it was given for. A new request, or a follow-up idea of your own, needs its own go-ahead.

# Writing code

- Comments are warnings only: a gotcha that would break something if ignored. Never restate the code.
- Keep code explicit, simple and clean. Never write something only its author would understand.
- Research better patterns before implementing something: how the library's docs and similar projects do it.
- Rewrite the code that broke in a simpler way instead of patching the bug.

# Testing with models

- Test with made-up model replies first: replace `fetch` for the AI Gateway in a test copy that has its own `BOT_DATA_DIR`. It is free, and it shows what each step sends.
- Use live models only for the last check. Read the AI Gateway balance and tell the owner what the check will cost before running it, then report what it did cost.

# Design from the user's perspective

- Start with the user's goal. What brought them here? What do they need to know to make a decision or take the next step?
- Give each visible field, label, and section a purpose. Omit data that adds no value to the current task. Put occasional details behind a relevant action.
- After each action, make the outcome clear. Show what changed, what needs attention, and how to recover if something went wrong.
- Keep an empty state only when it explains something the user would miss or helps them get started. For example, when no services are connected, show the available services and omit the empty Connected section.

# Responsive design

- Mobile first. Write the phone layout as the base classes and add larger screens with `sm:`, `lg:` and so on.
- Never use `max-` variants (`max-sm:`, `max-[760px]:`) for responsive layout, and no arbitrary pixel breakpoints.
- Use Tailwind's own breakpoints. `sm` (640px) is where the console switches from the phone layout to the desktop one, so keep script breakpoints (`useMediaQuery`) on the same width, `(width < 40rem)`.

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
