# Keeping it up to date

## Vercel

Vercel deploys every push to your repository's default branch.

## Standalone

Update the way you installed:

```bash
git pull && npm install && npm run build && npm start     # or: docker compose up -d --build
```

## Moving a workspace

A workspace can move between Vercel and your own machine, in either
direction. Everything the app keeps in its store travels: the roster, jobs
and their journals, memory, connectors, usage, and the computer's backups.

```bash
npm run export -- --out workspace.bot.gz        # on the checkout pointed at the old store
npm run import -- --in workspace.bot.gz --dry-run
npm run import -- --in workspace.bot.gz         # on the checkout pointed at the new store, server stopped
```

Without a checkout, a deployment with `BOT_EXPORT=on` offers **Export this
workspace** at the foot of the Usage sheet, which downloads the same file.

Each command reads the same environment the server does, so a checkout
with `npx vercel env pull` reads Vercel Blob and a standalone checkout reads
`.data/`. Add `--workspace <id>` to move one workspace, and
`--on-conflict skip` or `fail` to keep what the destination already has.

What does not move:

- **Live runs.** They live in eve's Workflow state, which stays where it
  is. An open job arrives with its run dropped, its thread says it moved,
  and the watchdog picks it up and continues from its journal.
- **Conversations' sessions.** Each thread starts a fresh session, which is
  told the thread's last 40 messages. Memory carries what the team knows.
- **The computer.** Its backup moves, and restores onto the new computer
  only when it is the same kind (Vercel Sandbox, or local Docker) and CPU.

The file holds connector keys and OAuth tokens, sealed, together with the
key they are sealed with, so treat it like a password. `--no-secrets`
leaves them out; reconnect the connectors after the import.

## Stored data

Stored data is carried forward. A release that changes what is stored reads
the old shape and writes the new one the first time it is needed, so a
deployment can skip versions. Some releases also need a decision from you.

## Upgrading to this version

- **Confirm HQ's connector reads.** HQ now uses only reads a person
  confirmed, so after the upgrade it has no tools from a custom connector, and
  only the catalog-vouched ones from a built-in. Open each connector under
  **Connectors**; where it says tools guessed as reads need your confirmation,
  click **Review**, untick anything that changes something, and confirm.
  Bots keep working meanwhile.
- **Check the email relay.** If `BOT_EMAIL_WEBHOOK` is set, make sure the
  relay dedupes on `Idempotency-Key` and answers as the
  [contract](configuration.md#outbound-email-relay) describes.
  `BOT_EMAIL_WEBHOOK_TIMEOUT_MS` sets how long Bot waits (`30000`).
- **Set a budget.** Without `BOT_BUDGET_MONTHLY_USD` (and optionally
  `BOT_BUDGET_DAILY_USD`) spend is tracked but not capped.
- **Standup room.** The standup now posts to HQ's `desk` by default. A
  `BOT_STANDUP_ROOM` that is not `desk` or a Bot's room (`bot-<id>`), such as
  the old example `standup`, is ignored with a warning; remove it or point it
  at a room the console shows.
- **eve 0.86.** Bot moved to eve 0.86, whose sessions record a new kind of
  event stream. A conversation started before the upgrade moves over the
  next time it gets a message: eve summarises its earlier messages for the
  model (the thread still shows them all) and starts it over on tool
  approvals it had remembered and on its usage limit. A Bot's job session left
  over from before is ended, and its job is picked up again by the watchdog.
  Going back to an earlier message only works for messages sent after the
  upgrade. Keep a deployment on the old version running until its
  conversations have moved, as eve's upgrade guide asks.
- **No microsandbox computer.** eve 0.86 no longer ships the microsandbox
  provider, so `BOT_COMPUTER_LOCAL=microsandbox` is refused with a message.
  Unset it to run the local computer in Docker.
