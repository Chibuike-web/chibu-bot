/**
 * Every setting the console can change, keyed by the environment variable it
 * stands in for (see `docs/plan/settings-ui.md`).
 *
 * A saved value is stored as the same string the variable would hold, and
 * `effectiveEnv` lays the saved values over `process.env`, so each reader keeps
 * parsing it exactly as it parses the variable. What is not listed here stays
 * an environment variable only: what the console itself depends on (where
 * settings are stored, who may sign in, build switches) and security fences.
 */

export type SettingScope = "deployment" | "workspace";

/** When a change takes effect: at once (or from the next turn or job), at the computer's or browser's next start, or with the next build. */
export type SettingTier = "live" | "next-start" | "rebuild";

export type SettingKind =
	| {
			readonly type: "number";
			readonly min?: number;
			readonly max?: number;
			readonly integer?: boolean;
			readonly unit?: string;
	  }
	| { readonly type: "switch" }
	| { readonly type: "text"; readonly placeholder?: string; readonly max?: number }
	| { readonly type: "list"; readonly placeholder?: string }
	| {
			readonly type: "choice";
			readonly options: readonly { readonly value: string; readonly label: string }[];
	  }
	| { readonly type: "secret" };

export type SettingArea =
	| "Spend"
	| "Models"
	| "Memory & decisions"
	| "Team computer"
	| "Browser"
	| "Email"
	| "Background work"
	| "Team"
	| "Data controls"
	| "Web search"
	| "Server"
	| "Updates";

/**
 * Where a setting means anything: everywhere, on Vercel's computer, on a local
 * one, with the background worker deployed on, on a copy Vercel builds from
 * its own GitHub repository (which can update itself), on any Vercel
 * deployment, on a standalone server, with models on AI Gateway, with models on your own endpoint, or
 * on a computer that can fence its network (Vercel Sandbox; not
 * Docker, which can only allow everything or nothing).
 */
export type SettingWhere =
	| "always"
	| "vercel-computer"
	| "local-computer"
	| "worker"
	| "copy"
	| "vercel"
	| "standalone"
	| "gateway"
	| "endpoint"
	| "fenced-computer";

export interface SettingDef {
	readonly env: string;
	readonly area: SettingArea;
	readonly label: string;
	readonly help: string;
	readonly scope: SettingScope;
	readonly tier: SettingTier;
	readonly kind: SettingKind;
	/** The default in words, for the page: what applies when neither the console nor the environment sets it. */
	readonly fallback: string;
	readonly where?: SettingWhere;
	/** Shown only to the owner, never to a tenant: it can carry an address or a token. */
	readonly sensitive?: boolean;
	/** Edited on its own page (the Models page), not the generic one. */
	readonly page?: "models";
}

const usd = { type: "number", min: 0, unit: "USD" } as const;
const minutes = (max: number) =>
	({ type: "number", min: 1, max, integer: true, unit: "minutes" }) as const;
const ms = (max: number) => ({ type: "number", min: 0, max, integer: true, unit: "ms" }) as const;
const SWITCH = { type: "switch" } as const;
const REASONING = {
	type: "choice",
	options: [
		{ value: "off", label: "Off" },
		{ value: "low", label: "Low" },
		{ value: "medium", label: "Medium" },
		{ value: "high", label: "High" },
		{ value: "xhigh", label: "Extra high" },
	],
} as const;

export const SETTINGS: readonly SettingDef[] = [
	// ─── Spend ───────────────────────────────────────────────────────────────
	{
		env: "BOT_BUDGET_MONTHLY_USD",
		area: "Spend",
		label: "Monthly budget",
		help: "Most the workspace can spend in a month.",
		scope: "workspace",
		tier: "live",
		kind: usd,
		fallback: "No limit",
	},
	{
		env: "BOT_BUDGET_DAILY_USD",
		area: "Spend",
		label: "Daily budget",
		help: "Most the workspace can spend in a day.",
		scope: "workspace",
		tier: "live",
		kind: usd,
		fallback: "No limit",
	},
	{
		env: "BOT_HQ_COST_LIMIT_USD",
		area: "Spend",
		label: "Most one HQ thread may spend",
		help: "Stops one HQ conversation that runs away.",
		scope: "deployment",
		tier: "rebuild",
		kind: usd,
		fallback: "$10",
	},
	{
		env: "BOT_JOB_COST_LIMIT_USD",
		area: "Spend",
		label: "Most one job may spend",
		help: "Stops one Bot job that runs away.",
		scope: "deployment",
		tier: "rebuild",
		kind: usd,
		fallback: "$5",
	},
	{
		env: "BOT_HQ_INPUT_TOKEN_LIMIT",
		area: "Spend",
		label: "HQ input token cap",
		help: "For endpoints without prices. 0 means no cap.",
		scope: "deployment",
		tier: "rebuild",
		kind: { type: "number", min: 0, integer: true, unit: "tokens" },
		fallback: "40,000,000",
		where: "endpoint",
	},
	{
		env: "BOT_HQ_OUTPUT_TOKEN_LIMIT",
		area: "Spend",
		label: "HQ output token cap",
		help: "For endpoints without prices.",
		scope: "deployment",
		tier: "rebuild",
		kind: { type: "number", min: 0, integer: true, unit: "tokens" },
		fallback: "2,000,000",
		where: "endpoint",
	},
	{
		env: "BOT_JOB_INPUT_TOKEN_LIMIT",
		area: "Spend",
		label: "Job input token cap",
		help: "For endpoints without prices.",
		scope: "deployment",
		tier: "rebuild",
		kind: { type: "number", min: 0, integer: true, unit: "tokens" },
		fallback: "10,000,000",
		where: "endpoint",
	},
	{
		env: "BOT_JOB_OUTPUT_TOKEN_LIMIT",
		area: "Spend",
		label: "Job output token cap",
		help: "For endpoints without prices.",
		scope: "deployment",
		tier: "rebuild",
		kind: { type: "number", min: 0, integer: true, unit: "tokens" },
		fallback: "500,000",
		where: "endpoint",
	},
	{
		env: "BOT_COMPUTER_USD_PER_HOUR",
		area: "Spend",
		label: "Computer cost per hour",
		help: "Counts the computer's running time in the budget.",
		scope: "deployment",
		tier: "live",
		kind: usd,
		fallback: "Not counted",
		where: "vercel-computer",
	},
	{
		env: "BOT_COMPUTER_USD_PER_CPU_HOUR",
		area: "Spend",
		label: "Computer cost per active CPU hour",
		help: "Added to the hourly cost.",
		scope: "deployment",
		tier: "live",
		kind: usd,
		fallback: "Not counted",
		where: "vercel-computer",
	},
	{
		env: "BOT_COMPUTER_USD_PER_GB_HOUR",
		area: "Spend",
		label: "Computer cost per GB-hour of memory",
		help: "Added to the hourly cost.",
		scope: "deployment",
		tier: "live",
		kind: usd,
		fallback: "Not counted",
		where: "vercel-computer",
	},
	{
		env: "BOT_MODEL_PRICES",
		area: "Spend",
		label: "Model prices off AI Gateway",
		help: "model=input/output in USD per million tokens.",
		scope: "deployment",
		tier: "live",
		kind: { type: "text", placeholder: "my/model=0.5/1.5" },
		fallback: "Read from OpenRouter, else unknown",
		where: "endpoint",
	},

	// ─── Models (edited on the Models page) ──────────────────────────────────
	{
		env: "BOT_HQ_MODEL",
		area: "Models",
		label: "HQ's model",
		help: "",
		scope: "workspace",
		tier: "live",
		kind: { type: "text" },
		fallback: "deepseek/deepseek-v4.1-flash",
		page: "models",
	},
	{
		env: "BOT_TEAMMATE_MODEL",
		area: "Models",
		label: "Every job's model",
		help: "",
		scope: "workspace",
		tier: "live",
		kind: { type: "text" },
		fallback: "By effort",
		page: "models",
	},
	{
		env: "BOT_MODEL_QUICK",
		area: "Models",
		label: "Quick jobs' model",
		help: "",
		scope: "workspace",
		tier: "live",
		kind: { type: "text" },
		fallback: "mistral/ministral-14b",
		page: "models",
	},
	{
		env: "BOT_MODEL_STANDARD",
		area: "Models",
		label: "Standard jobs' model",
		help: "",
		scope: "workspace",
		tier: "live",
		kind: { type: "text" },
		fallback: "deepseek/deepseek-v4.1-flash",
		page: "models",
	},
	{
		env: "BOT_MODEL_DEEP",
		area: "Models",
		label: "Deep jobs' model",
		help: "",
		scope: "workspace",
		tier: "live",
		kind: { type: "text" },
		fallback: "alibaba/qwen4-max",
		page: "models",
	},
	{
		env: "BOT_MEMORY_MODEL",
		area: "Models",
		label: "Helper's model",
		help: "",
		scope: "workspace",
		tier: "live",
		kind: { type: "text" },
		fallback: "mistral/ministral-14b",
		page: "models",
	},
	{
		env: "BOT_HQ_REASONING",
		area: "Models",
		label: "HQ's reasoning",
		help: "How hard HQ thinks. Turn off if tool calls fail.",
		scope: "workspace",
		tier: "live",
		kind: REASONING,
		fallback: "Low",
		where: "gateway",
	},
	{
		env: "BOT_TEAMMATE_REASONING",
		area: "Models",
		label: "Bots' reasoning",
		help: "How hard Bots think. Turn off if tool calls fail.",
		scope: "workspace",
		tier: "live",
		kind: REASONING,
		fallback: "Medium",
		where: "gateway",
	},

	// ─── Models: your own provider ───────────────────────────────────────────
	{
		env: "BOT_MODEL_BASE_URL",
		area: "Models",
		label: "Your own model provider",
		help: "Any OpenAI-compatible API, like Ollama or OpenRouter.",
		scope: "deployment",
		tier: "rebuild",
		kind: { type: "text", placeholder: "http://localhost:11434/v1" },
		fallback: "AI Gateway",
		sensitive: true,
	},
	{
		env: "BOT_MODEL",
		area: "Models",
		label: "Its model",
		help: "Used for every role unless one picks another.",
		scope: "deployment",
		tier: "rebuild",
		kind: { type: "text", placeholder: "qwen3:8b" },
		fallback: "Not set",
	},
	{
		env: "BOT_MODEL_API_KEY",
		area: "Models",
		label: "Its API key",
		help: "Stored sealed and never shown again.",
		scope: "deployment",
		tier: "live",
		kind: { type: "secret" },
		fallback: "None",
		sensitive: true,
	},
	{
		env: "BOT_MODEL_CONTEXT_TOKENS",
		area: "Models",
		label: "Its context window",
		help: "How much the model can read at once.",
		scope: "deployment",
		tier: "rebuild",
		kind: { type: "number", min: 1000, integer: true, unit: "tokens" },
		fallback: "128,000",
	},

	// ─── Memory & decisions ──────────────────────────────────────────────────
	{
		env: "BOT_MEMORY_FLOOR",
		area: "Memory & decisions",
		label: "How sure memory must be",
		help: "How sure, from 0 to 1, before a memory is kept.",
		scope: "workspace",
		tier: "live",
		kind: { type: "number", min: 0, max: 1 },
		fallback: "Jev's own floor",
	},
	{
		env: "BOT_MEMORY_EMBEDDINGS",
		area: "Memory & decisions",
		label: "Find memories by meaning",
		help: "Matches memories by meaning. Costs a little each.",
		scope: "deployment",
		tier: "live",
		kind: SWITCH,
		fallback: "On",
	},
	{
		env: "BOT_MEMORY_EMBEDDING_MODEL",
		area: "Memory & decisions",
		label: "Embedding model",
		help: "On Ollama, try nomic-embed-text.",
		scope: "deployment",
		tier: "live",
		kind: { type: "text", placeholder: "openai/text-embedding-3-small" },
		fallback: "openai/text-embedding-3-small",
	},
	{
		env: "BOT_JEV",
		area: "Memory & decisions",
		label: "Second opinion on small decisions",
		help: "A small model makes quick yes-or-no checks.",
		scope: "deployment",
		tier: "live",
		kind: SWITCH,
		fallback: "On",
	},
	{
		env: "BOT_JEV_MODEL",
		area: "Memory & decisions",
		label: "Decision model",
		help: "The model that makes those checks.",
		scope: "deployment",
		tier: "live",
		kind: { type: "text", placeholder: "typesafe-ai/jev" },
		fallback: "typesafe-ai/jev",
	},
	{
		env: "BOT_JEV_CONFIDENCE",
		area: "Memory & decisions",
		label: "How sure a decision must be",
		help: "Below this, from 0 to 1, a check is skipped.",
		scope: "deployment",
		tier: "live",
		kind: { type: "number", min: 0, max: 1 },
		fallback: "0.8",
	},

	// ─── Team computer ───────────────────────────────────────────────────────
	{
		env: "BOT_COMPUTER_IDLE_MINUTES",
		area: "Team computer",
		label: "Stop an idle browser after",
		help: "It starts again when needed.",
		scope: "deployment",
		tier: "live",
		kind: minutes(24 * 60),
		fallback: "15 minutes",
	},
	{
		env: "BOT_COMPUTER_MAX_SCREENS",
		area: "Team computer",
		label: "Screens at once",
		help: "One per Bot, about 0.5 GB each.",
		scope: "deployment",
		tier: "live",
		kind: { type: "number", min: 1, max: 9, integer: true },
		fallback: "4",
	},
	{
		env: "BOT_COMPUTER_CONTROL_MINUTES",
		area: "Team computer",
		label: "Longest a person may take over",
		help: "How long one person can control a Bot's browser.",
		scope: "deployment",
		tier: "live",
		kind: minutes(240),
		fallback: "30 minutes",
	},
	{
		env: "BOT_COMPUTER_TOKEN_TTL_SECONDS",
		area: "Team computer",
		label: "Live view links last",
		help: "How long a live view link works.",
		scope: "deployment",
		tier: "live",
		kind: { type: "number", min: 10, max: 600, integer: true, unit: "seconds" },
		fallback: "60 seconds",
	},
	{
		env: "BOT_BACKUP_EVERY_MINUTES",
		area: "Team computer",
		label: "Back the computer up every",
		help: "It also backs up when a job ends.",
		scope: "deployment",
		tier: "live",
		kind: minutes(24 * 60),
		fallback: "10 minutes (60 with a drive)",
	},
	{
		env: "BOT_BACKUP_MAX_MB",
		area: "Team computer",
		label: "Largest backup",
		help: "Larger backups are refused.",
		scope: "deployment",
		tier: "live",
		kind: { type: "number", min: 16, max: 4096, integer: true, unit: "MB" },
		fallback: "512 MB",
	},
	{
		env: "BOT_COMPUTER_DRIVE",
		area: "Team computer",
		label: "Keep work on a Vercel Drive",
		help: "Keeps work safe if the machine is lost.",
		scope: "deployment",
		tier: "next-start",
		kind: SWITCH,
		fallback: "Off",
		where: "vercel-computer",
	},
	{
		env: "BOT_COMPUTER_DRIVE_GB",
		area: "Team computer",
		label: "Drive size",
		help: "Set when the drive is created.",
		scope: "deployment",
		tier: "next-start",
		kind: { type: "number", min: 1, integer: true, unit: "GB" },
		fallback: "Vercel's default",
		where: "vercel-computer",
	},
	{
		env: "BOT_SANDBOX_VCPUS",
		area: "Team computer",
		label: "CPUs",
		help: "Each CPU comes with 2 GB of memory.",
		scope: "deployment",
		tier: "next-start",
		kind: { type: "number", min: 1, max: 8, integer: true },
		fallback: "4",
		where: "vercel-computer",
	},
	{
		env: "BOT_SANDBOX_TIMEOUT_MINUTES",
		area: "Team computer",
		label: "Computer stays up for",
		help: "How long it keeps running between uses.",
		scope: "deployment",
		tier: "next-start",
		kind: minutes(5 * 60),
		fallback: "30 minutes",
		where: "vercel-computer",
	},
	{
		env: "BOT_SANDBOX_ALLOW_DOMAINS",
		area: "Team computer",
		label: "Sites the computer may reach",
		help: "Comma separated. Empty allows all.",
		scope: "deployment",
		tier: "next-start",
		kind: { type: "list", placeholder: "*.github.com, api.linear.app" },
		fallback: "Everything",
		where: "fenced-computer",
	},
	{
		env: "BOT_COMPUTER_CHROME_FLAGS",
		area: "Team computer",
		label: "Extra Chrome flags",
		help: "For example --lang=en-GB.",
		scope: "deployment",
		tier: "next-start",
		kind: { type: "text", placeholder: "--lang=en-GB" },
		fallback: "None",
	},
	{
		env: "BOT_COMPUTER_APT_MIRROR",
		area: "Team computer",
		label: "Package mirror",
		help: "Used when Ubuntu's archive can't be reached.",
		scope: "deployment",
		tier: "next-start",
		kind: { type: "text", placeholder: "https://mirrors.edge.kernel.org/ubuntu" },
		fallback: "mirrors.edge.kernel.org",
	},
	{
		env: "BOT_BROWSER_PROXY",
		area: "Team computer",
		label: "Browser proxy",
		help: "All browser traffic goes through it.",
		scope: "deployment",
		tier: "next-start",
		kind: { type: "text", placeholder: "http://proxy.example:8080" },
		fallback: "None",
		sensitive: true,
	},
	{
		env: "BOT_SHELL_TCP_PORTS",
		area: "Team computer",
		label: "Extra ports the shell may reach",
		help: "Comma separated, like 5432, 6379.",
		scope: "deployment",
		tier: "next-start",
		kind: { type: "list", placeholder: "5432, 6379" },
		fallback: "The defaults",
	},
	{
		env: "BOT_COMPUTER_IMAGE",
		area: "Team computer",
		label: "Computer image",
		help: "A Vercel Container Registry image. Empty uses the default.",
		scope: "deployment",
		tier: "rebuild",
		kind: { type: "text", placeholder: "vcr.vercel.com/team/project/bot-computer:latest" },
		fallback: "Installed on first boot on Vercel, the Dockerfile locally",
	},
	{
		env: "BOT_COMPUTER",
		area: "Team computer",
		label: "Where the computer runs",
		help: "",
		scope: "deployment",
		tier: "rebuild",
		kind: {
			type: "choice",
			options: [
				{ value: "vercel", label: "Vercel Sandbox" },
				{ value: "local", label: "This machine" },
			],
		},
		fallback: "Vercel Sandbox",
	},
	{
		env: "BOT_COMPUTER_LOCAL_PORT",
		area: "Team computer",
		label: "Local live view port",
		help: "",
		scope: "deployment",
		tier: "rebuild",
		kind: { type: "number", min: 1024, max: 65535, integer: true },
		fallback: "16080",
		where: "local-computer",
	},
	{
		env: "BOT_COMPUTER_LOCAL_BIND",
		area: "Team computer",
		label: "Local live view address",
		help: "0.0.0.0 lets other devices watch.",
		scope: "deployment",
		tier: "rebuild",
		kind: { type: "text", placeholder: "127.0.0.1" },
		fallback: "127.0.0.1",
		where: "local-computer",
	},
	{
		env: "BOT_COMPUTER_FORWARDER_IMAGE",
		area: "Team computer",
		label: "Local forwarder image",
		help: "The container that publishes the live view.",
		scope: "deployment",
		tier: "rebuild",
		kind: { type: "text", placeholder: "alpine/socat" },
		fallback: "alpine/socat",
		where: "local-computer",
	},

	// ─── Browser ─────────────────────────────────────────────────────────────
	{
		env: "BOT_BROWSER_ALLOWED_DOMAINS",
		area: "Browser",
		label: "Sites Bots may open",
		help: "Comma separated. Empty allows all.",
		scope: "deployment",
		tier: "live",
		kind: { type: "list", placeholder: "*.notion.so, linear.app" },
		fallback: "Everything",
	},
	{
		env: "BOT_BROWSER_PAGE_CHARS",
		area: "Browser",
		label: "How much of a page a Bot reads per look",
		help: "",
		scope: "deployment",
		tier: "live",
		kind: { type: "number", min: 1000, max: 100_000, integer: true, unit: "characters" },
		fallback: "8,000",
	},
	{
		env: "BOT_BROWSER_SETTLE_MS",
		area: "Browser",
		label: "Wait for the page to settle",
		help: "Before each look.",
		scope: "deployment",
		tier: "live",
		kind: ms(10_000),
		fallback: "300 ms",
	},
	{
		env: "BOT_BROWSER_GUARD_MS",
		area: "Browser",
		label: "Watch what a click sends for",
		help: "How long to watch the network after a click.",
		scope: "deployment",
		tier: "live",
		kind: { type: "number", min: 200, max: 10_000, integer: true, unit: "ms" },
		fallback: "1,200 ms",
	},
	{
		env: "BOT_BROWSER_MAX_OUTPUT",
		area: "Browser",
		label: "Longest browser answer",
		help: "Longer answers are cut.",
		scope: "deployment",
		tier: "live",
		kind: { type: "number", min: 1000, max: 200_000, integer: true, unit: "characters" },
		fallback: "20,000",
	},
	{
		env: "BOT_BROWSER_RECORDING",
		area: "Browser",
		label: "Record each job's browser",
		help: "Saves a video of the Bot's tab with the job.",
		scope: "deployment",
		tier: "live",
		kind: SWITCH,
		fallback: "Off",
	},
	{
		env: "BOT_PILOT_SECONDS",
		area: "Browser",
		label: "Longest page pilot",
		help: "How long a Bot can drive a page in one go.",
		scope: "deployment",
		tier: "live",
		kind: { type: "number", min: 10, max: 600, integer: true, unit: "seconds" },
		fallback: "60 seconds",
	},

	// ─── Email ───────────────────────────────────────────────────────────────
	{
		env: "BOT_EMAIL_WEBHOOK",
		area: "Email",
		label: "Email webhook",
		help: "Where emails are sent, like Zapier or n8n.",
		scope: "deployment",
		tier: "live",
		kind: { type: "text", placeholder: "https://hooks.example.com/…" },
		fallback: "Not set",
		sensitive: true,
	},
	{
		env: "BOT_EMAIL_WEBHOOK_TOKEN",
		area: "Email",
		label: "Webhook token",
		help: "Stored sealed and never shown again.",
		scope: "deployment",
		tier: "live",
		kind: { type: "secret" },
		fallback: "None",
		sensitive: true,
	},
	{
		env: "BOT_EMAIL_WEBHOOK_TIMEOUT_MS",
		area: "Email",
		label: "Webhook timeout",
		help: "How long to wait for the sender.",
		scope: "deployment",
		tier: "live",
		kind: { type: "number", min: 1000, max: 120_000, integer: true, unit: "ms" },
		fallback: "30,000 ms",
	},

	// ─── Background work ─────────────────────────────────────────────────────
	{
		env: "BOT_WORKER",
		area: "Background work",
		label: "Background worker",
		help: "Runs due and stranded work every few seconds.",
		scope: "deployment",
		tier: "live",
		kind: SWITCH,
		fallback: "On",
		where: "worker",
	},
	{
		env: "BOT_WORKER_EVERY_SECONDS",
		area: "Background work",
		label: "Worker runs every",
		help: "Each pass makes about 3 store calls.",
		scope: "deployment",
		tier: "live",
		kind: { type: "number", min: 10, max: 3600, integer: true, unit: "seconds" },
		fallback: "30 seconds",
		where: "worker",
	},
	{
		env: "BOT_TICK_BATCH",
		area: "Background work",
		label: "Jobs started per pass",
		help: "How many due jobs start at once.",
		scope: "deployment",
		tier: "live",
		kind: { type: "number", min: 1, max: 100, integer: true },
		fallback: "10",
	},

	// ─── Team ────────────────────────────────────────────────────────────────
	{
		env: "BOT_TIMEZONE",
		area: "Team",
		label: "Timezone",
		help: "For routines and standups, like Europe/Berlin.",
		scope: "workspace",
		tier: "live",
		kind: { type: "text", placeholder: "America/New_York" },
		fallback: "The server's",
	},
	{
		env: "BOT_DEFAULT_BOT_NAME",
		area: "Team",
		label: "First Bot's name",
		help: "The Bot a new workspace starts with.",
		scope: "workspace",
		tier: "live",
		kind: { type: "text", max: 40 },
		fallback: "Atlas",
	},
	{
		env: "BOT_STANDUP_ROOM",
		area: "Team",
		label: "Standup thread",
		help: "desk, a Bot's thread, or telegram.",
		scope: "deployment",
		tier: "live",
		kind: { type: "text", placeholder: "desk" },
		fallback: "HQ's thread",
	},
	{
		env: "BOT_ACTIVITY_RETAIN",
		area: "Team",
		label: "Activity kept",
		help: "Feed entries kept per workspace.",
		scope: "deployment",
		tier: "live",
		kind: { type: "number", min: 50, max: 10_000, integer: true, unit: "entries" },
		fallback: "500",
	},

	// ─── Data controls ───────────────────────────────────────────────────────
	{
		env: "BOT_ZDR",
		area: "Data controls",
		label: "Zero Data Retention",
		help: "Only providers that keep nothing are used.",
		scope: "deployment",
		tier: "live",
		kind: SWITCH,
		fallback: "Off",
		where: "gateway",
	},
	{
		env: "BOT_INFERENCE_REGION",
		area: "Data controls",
		label: "Keep inference in",
		help: "Calls that can't run there fail.",
		scope: "deployment",
		tier: "live",
		kind: {
			type: "choice",
			options: [
				{ value: "us", label: "United States" },
				{ value: "eu", label: "Europe" },
			],
		},
		fallback: "Anywhere",
		where: "gateway",
	},
	{
		env: "BOT_EXPORT",
		area: "Data controls",
		label: "Export from the console",
		help: "Lets the owner download the workspace.",
		scope: "deployment",
		tier: "live",
		kind: SWITCH,
		fallback: "Off",
	},

	// ─── Web search (on your own model provider; AI Gateway has eve's own) ───
	{
		env: "BOT_SEARCH_PROVIDER",
		area: "Web search",
		label: "Search service",
		help: "Off: Bots search in their browser.",
		scope: "deployment",
		tier: "rebuild",
		kind: {
			type: "choice",
			options: [
				{ value: "searxng", label: "SearXNG" },
				{ value: "brave", label: "Brave Search" },
				{ value: "tavily", label: "Tavily" },
				{ value: "exa", label: "Exa" },
			],
		},
		fallback: "Off",
		where: "endpoint",
	},
	{
		env: "BOT_SEARCH_URL",
		area: "Web search",
		label: "SearXNG address",
		help: "Needs JSON output turned on.",
		scope: "deployment",
		tier: "rebuild",
		kind: { type: "text", placeholder: "http://localhost:8888" },
		fallback: "Not set",
		where: "endpoint",
		sensitive: true,
	},
	{
		env: "BOT_SEARCH_API_KEY",
		area: "Web search",
		label: "Search API key",
		help: "For Brave, Tavily or Exa. Stored sealed.",
		scope: "deployment",
		tier: "live",
		kind: { type: "secret" },
		fallback: "None",
		where: "endpoint",
		sensitive: true,
	},

	// ─── Server ──────────────────────────────────────────────────────────────
	{
		env: "BOT_PUBLIC_URL",
		area: "Server",
		label: "This server's address",
		help: "Where people and sign-ins reach this server.",
		scope: "deployment",
		tier: "live",
		kind: { type: "text", placeholder: "https://bot.example.com" },
		fallback: "The address requests arrive on",
		sensitive: true,
	},
	{
		env: "BOT_TICK_CRON",
		area: "Server",
		label: "Watchdog schedule",
		help: "UTC cron for picking up due work.",
		scope: "deployment",
		tier: "rebuild",
		kind: { type: "text", placeholder: "* * * * *" },
		fallback: "17 6 * * * (daily)",
	},
	{
		env: "BOT_STANDUP_CRON",
		area: "Server",
		label: "Standup schedule",
		help: "UTC cron for the daily standup.",
		scope: "deployment",
		tier: "rebuild",
		kind: { type: "text", placeholder: "0 13 * * 1-5" },
		fallback: "Weekday mornings",
	},
	{
		env: "BOT_TICK_ON_START",
		area: "Server",
		label: "Sweep after a restart",
		help: "Picks up jobs a restart left behind.",
		scope: "deployment",
		tier: "rebuild",
		kind: SWITCH,
		fallback: "On",
		where: "standalone",
	},
	{
		env: "BOT_WORKFLOW_WORLD",
		area: "Server",
		label: "Where conversations are kept",
		help: "Keeps conversations through restarts. Experimental.",
		scope: "deployment",
		tier: "rebuild",
		kind: { type: "choice", options: [{ value: "@workflow/world-postgres", label: "Postgres" }] },
		fallback: "This server's disk (.eve/)",
		where: "standalone",
	},
	{
		env: "WORKFLOW_POSTGRES_URL",
		area: "Server",
		label: "Postgres address",
		help: "Stored sealed.",
		scope: "deployment",
		tier: "rebuild",
		kind: { type: "secret" },
		fallback: "Not set",
		where: "standalone",
		sensitive: true,
	},

	// ─── Updates ─────────────────────────────────────────────────────────────
	{
		env: "BOT_DEPLOY_HOOK",
		area: "Updates",
		label: "Vercel deploy hook",
		help: "Lets Rebuild now apply changes. Make one in Vercel.",
		scope: "deployment",
		tier: "live",
		kind: { type: "secret" },
		fallback: "Not set: changes apply with your next deploy",
		where: "vercel",
		sensitive: true,
	},
	{
		env: "BOT_UPDATE_CHECK",
		area: "Updates",
		label: "Check for updates",
		help: "Asks GitHub if a newer version is out.",
		scope: "deployment",
		tier: "live",
		kind: SWITCH,
		fallback: "On",
	},
	{
		env: "BOT_UPDATE_TOKEN",
		area: "Updates",
		label: "GitHub token for updates",
		help: "Lets Update now work. Needs write access to this repo.",
		scope: "deployment",
		tier: "live",
		kind: { type: "secret" },
		fallback: "Not set",
		where: "copy",
		sensitive: true,
	},
];

export const SETTINGS_BY_ENV: ReadonlyMap<string, SettingDef> = new Map(
	SETTINGS.map((def) => [def.env, def]),
);

/**
 * A value as the setting stores it (the variable's string), or why it is not one.
 * Switches store `on` / `off`; lists are trimmed and comma joined.
 */
export function normalizeValue(
	def: SettingDef,
	raw: unknown,
): { ok: true; value: string } | { ok: false; error: string } {
	const kind = def.kind;
	if (kind.type === "switch") {
		if (typeof raw === "boolean") return { ok: true, value: raw ? "on" : "off" };
		if (typeof raw === "string" && /^(on|off)$/i.test(raw.trim()))
			return { ok: true, value: raw.trim().toLowerCase() };
		return { ok: false, error: `${def.label} is on or off.` };
	}
	if (kind.type === "number") {
		const value =
			typeof raw === "number"
				? raw
				: typeof raw === "string" && raw.trim() !== ""
					? Number(raw.trim())
					: Number.NaN;
		if (!Number.isFinite(value)) return { ok: false, error: `${def.label} is a number.` };
		if (kind.integer === true && !Number.isInteger(value))
			return { ok: false, error: `${def.label} is a whole number.` };
		if (kind.min !== undefined && value < kind.min)
			return { ok: false, error: `${def.label} is at least ${kind.min}.` };
		if (kind.max !== undefined && value > kind.max)
			return { ok: false, error: `${def.label} is at most ${kind.max}.` };
		return { ok: true, value: String(value) };
	}
	if (typeof raw !== "string") return { ok: false, error: `${def.label} is text.` };
	const text = raw.trim();
	if (kind.type === "choice") {
		return kind.options.some((option) => option.value === text)
			? { ok: true, value: text }
			: {
					ok: false,
					error: `${def.label} is one of ${kind.options.map((option) => option.label).join(", ")}.`,
				};
	}
	if (kind.type === "list") {
		const items = text
			.split(",")
			.map((item) => item.trim())
			.filter((item) => item !== "");
		if (items.some((item) => !/^[\w.*:/-]+$/.test(item)))
			return { ok: false, error: `${def.label} is a comma-separated list of names.` };
		return { ok: true, value: items.join(",") };
	}
	const max = kind.type === "text" && kind.max !== undefined ? kind.max : 2_000;
	if (text.length > max) return { ok: false, error: `${def.label} is at most ${max} characters.` };
	// Nothing that could break out of an environment-style value.
	if (/[\u0000-\u001f]/.test(text))
		return { ok: false, error: `${def.label} has a character it can't hold.` };
	const problem = text === "" ? null : (VALUE_CHECKS[def.env]?.(text) ?? null);
	if (problem !== null) return { ok: false, error: `${def.label}: ${problem}` };
	return { ok: true, value: text };
}

/** An http or https address, as every address setting but the database's is. */
const webAddress = (text: string): string | null => {
	try {
		const url = new URL(text);
		return url.protocol === "http:" || url.protocol === "https:"
			? null
			: "an http:// or https:// address.";
	} catch {
		return "an http:// or https:// address, such as http://localhost:8888.";
	}
};

/** Five fields, each from cron's own alphabet: a typo would otherwise stop the schedule without a word. */
const cronLine = (text: string): string | null =>
	text.split(/\s+/).length === 5 && /^[\d*,/\-\sA-Za-z?LW#]+$/.test(text)
		? null
		: "a cron line of five fields, such as */5 * * * *.";

/** A timezone the server knows: routines and standups are reckoned in it. */
const timezone = (text: string): string | null => {
	try {
		new Intl.DateTimeFormat("en-US", { timeZone: text });
		return null;
	} catch {
		return `${text} is not a timezone; use an IANA name such as Europe/Berlin.`;
	}
};

/** What a text setting must look like beyond being text, so a typo is refused when saved rather than failing later. */
const VALUE_CHECKS: Readonly<Record<string, (text: string) => string | null>> = {
	BOT_TIMEZONE: timezone,
	BOT_TICK_CRON: cronLine,
	BOT_STANDUP_CRON: cronLine,
	BOT_PUBLIC_URL: webAddress,
	BOT_MODEL_BASE_URL: webAddress,
	BOT_SEARCH_URL: webAddress,
	BOT_EMAIL_WEBHOOK: webAddress,
};
