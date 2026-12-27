# Safety model

What stops a Bot from doing something nobody meant, and what does not. The
store decisions behind it are in
[decisions/0001-state-store.md](decisions/0001-state-store.md).

## Run fencing

A job is worked by one run at a time, the holder of its lease. A Bot's session
is bound to that run when it starts, and every job write and every
outward action (email, connector call, browser action, `create_bot`) checks it
still is. A run whose lease lapsed and was taken over, or whose job was
cancelled, is refused, even holding an approval it was given earlier. So is a
Bot at work whose run has not started.

HQ, and a Bot answering in its own thread, can do the same work right in the
chat. A chat has no job, so there is no run to check; every approval below
applies to it just the same. A Bot paused or removed meanwhile is refused in its
chat too, even holding an approval.

Every lease also names the build of the code that holds it. Outside Vercel
the Workflow state cannot resume a run across a code change, so after a
rebuild a lease from the old build is dead at once: the job is due again, a
sweep a minute after start (or the console opening) re-dispatches it, and the
thread says the server restarted. On Vercel the old deployment keeps its runs
alive, so there the clock still rules.

## Cancellation

Stop in the console (`DELETE /bot/v1/jobs/:id`) cancels the job durably and
stops its sessions immediately. Cancelling from a chat (HQ's `cancel_job`)
refuses all of the Bot's actions immediately, kills the run's shell commands,
and stops the Bot before its next model call (a context compaction included);
a run waiting on an approval card ends within a minute. Either way nothing can
mark the job done afterwards.

Stop in a thread ends its turn and cancels a one-off job that was about to
start there.

Pausing a Bot stops its running jobs the same way but keeps them: they wait,
its thread takes no messages, and each job carries on from its journal when the
Bot is resumed.

## Connectors

Every tool has a recorded effect, read or change. A tool nobody classified,
one the server grew since its last check, or one whose name says it can run
anything (SQL, HTTP, shell) counts as a change and needs approval under the
"before changes" gate. HQ and the Bots have the same tools and the same gate.

Every call re-reads the connector, so switching it or a tool off, re-marking a
tool, or rotating a key bites on the next call. An approval is recorded with
the permission version the person was asked under, only if the settings have
not changed since, and stops counting once any of them change. An approval
that lands after the job was cancelled or taken over, or for a tool switched
off or a connector removed since the request, is rejected: the call never
runs, and the person denies the card.

Approvals are structured answers sent through the signed-in console
(`/respond`); a plain "yes" typed into a chat is a new message, not an
approval.

## Browser

Every click, Enter, selection, checkbox and upload is decided once, before it
happens. What it does then is not watched or held back.

| Action                                                                                                                                                                                                                                                                | What happens                                        |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| Words that send, pay, publish, share, delete or confirm; submitting a non-GET form or one posting to another site; a button, or Enter outside a search, on a checkout or payment page; a file upload; Enter in a message, reply or comment field, or one with no name | asks, on every site                                 |
| A button that cannot be read, such as one with no words that opens no menu, or in a frame from another site                                                                                                                                                           | asks, on every site                                 |
| Links, tabs, menus, "Close", "Show more", filters and typing                                                                                                                                                                                                          | goes ahead                                          |
| Any other button ("New page", "Save", "Continue"), switches, and Enter in any other field outside a search                                                                                                                                                            | goes ahead on a site you allowed, asks on any other |

You allow a site on the approval card ("Always allow on www.notion.so") or in
Settings, Browser (`BOT_BROWSER_WORK_SITES`). It holds for every Bot in the
workspace. A Bot or a page cannot add one.

Words and structure cannot see a button labelled "Continue" or "Done" whose
page script posts an order, or a chat box whose name does not say it is one. On
a site you have not allowed it asks; on one you have, it goes ahead. Allow only
sites where ordinary edits are fine.

An approval is bound to the exact page address (query and fragment included)
and the element as it looked: its role, name, form target, its row and
position among same-named elements, and the field's value for an Enter. If
any of that changed, or the page renumbered the ref, it asks again.

Some pages offer agents tools of their own (WebMCP: a shop's search, a mail
app's draft). A Bot can list and call them (`page_tools`, `page_tool`), and a
call goes through the same gate as a button. It asks on every site when the
tool's name reads like send, pay or delete, when the page marks the tool
destructive, and on payment pages; any other call goes ahead on a site you
allowed and asks on the rest. A page that says its tool
only reads gets no say: that is the page's claim. The approval card shows
everything the tool is given, field by field, and a Bot that passes on anything
else is refused before a person is asked. An approval holds for that page and
for the tool as it described itself (name, description, schema); a page that
changed its tool since gets asked about again.

Use an egress allow-list for anything sensitive.

## Email

Each send is recorded in an action ledger before it goes out, with an id bound
to the run (in a chat, the turn) and the exact payload, and the relay receives
it as `Idempotency-Key`. Delivery toward the relay is at least once, so the
relay must dedupe; see [Outbound email relay](configuration.md#outbound-email-relay).

## Budgets

`BOT_BUDGET_MONTHLY_USD` and `BOT_BUDGET_DAILY_USD` cap what the workspace
spends on models, per UTC month and day. A run reserves an estimate before it
starts; one that would not fit is blocked with the reason. Spend is counted
after each model step, so the limit can be overshot by the steps in flight
when it runs out: a run past its reservation with no budget left is halted
before its next step. A step whose provider reported no cost is counted and
shown as unknown, never as free.

Vercel Sandbox runtime is charged to the workspace once you set its rate
(`BOT_COMPUTER_USD_PER_HOUR` and friends): each session the computer ran is
charged once it stops, swept before the next run is admitted and whenever the
usage page loads (and by the tick); until a rate is set it is shown as
unpriced. `BOT_JOB_COST_LIMIT_USD` and `BOT_HQ_COST_LIMIT_USD` still cap each
session.

An AI Gateway budget, set in the Vercel dashboard for the team, project or
API key, is a second ceiling under these: Gateway refuses calls once it is
used up, and a job stopped that way is blocked with the reason, as above.

## Data controls

`BOT_ZDR=1` asks AI Gateway for Zero Data Retention on every call that goes
through it: HQ, the teammate, memory, introductions, roster proposals,
embeddings and Jev. Only providers with a no-retention agreement serve those
calls; per request it is free, on Pro and Enterprise teams. `BOT_INFERENCE_REGION=us`
keeps inference in the US for the same calls, at Gateway's higher regional
price. Either can leave a model with no provider: the call fails with a
message naming the setting rather than running somewhere else. Neither
applies to free stealth models, which may keep prompts.

## Rewind

Rewinding a job puts back only what that job owns on the shared computer:
its Bot's folder and the files its journal lists elsewhere. Other Bots'
work is never touched. Files the Bot wrote through the shell outside its
own folder are not in the journal, so a rewind does not restore them.

A rewind cannot undo anything outside the computer. Emails sent after the
chosen step stay sent; the next run's brief lists them as done and not to
repeat. Changes made through connectors (a ticket filed, a page edited) are
not in the action ledger yet, so they are neither undone nor listed: check
the journal before rewinding past one.

## Shell

The Bots' shell runs as a separate unprivileged user behind a network fence,
so it cannot reach the browser, the team's sign-ins, or the gateway key. See
[The Bots' shell](configuration.md#the-bots-shell).

## Limits

- One computer per deployment, shared by every Bot and workspace. Sign-ins are
  pooled. Use separate deployments for work that must be isolated.
- Backups can be up to `BOT_BACKUP_EVERY_MINUTES` old; browser profiles are not
  archived, the team's sign-ins are. With `BOT_COMPUTER_DRIVE=on` (Vercel) the
  work folders and the browser profiles live on a Vercel Drive instead, so a
  lost machine loses nothing written before it, and only the machine's own
  software and scratch (`/workspace/sessions`) start over. The drive itself is
  open to the computer's root only; a Bot's shell reaches the work folders
  through the same paths and access as before, and never the profiles.
- Egress is open by default so the browser can install itself. Set an
  allow-list before pointing a Bot at anything sensitive.
- Page content is untrusted. An allow-list is the control that holds, not the
  instruction to ignore text on a page.
- HQ can read a page in the same chat that runs the team. A page that talks it
  into something still cannot send, buy, publish, hire or retire without a
  person, but assigning a job, changing or pausing a Bot, and remembering
  something do not ask. The activity feed shows them.
- A local computer's Chrome runs without its own sandbox unless eve is given
  the seccomp wrapper in `scripts/`; Docker Compose does this by default.
- Delivery is at-least-once. Anything a Bot does outwardly should be idempotent
  or gated on approval.
