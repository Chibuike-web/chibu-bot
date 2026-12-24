<p align="center">
  <img src="public/bot/icon-192.png" width="72" height="72" alt="">
</p>

<h1 align="center">chibu-bot</h1>

<p align="center">
  A team of always-on AI teammates with a computer of their own.<br>
  They work inside the apps you already use and come back when something needs you.
</p>

<p align="center">
  <a href="https://vercel.com/eve"><img src="https://img.shields.io/badge/built%20on-eve-000000?logo=vercel&logoColor=white" alt="Built on eve"></a>
  <a href="https://nextjs.org"><img src="https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white" alt="Next.js 16"></a>
  <img src="https://img.shields.io/badge/bun-1-000000?logo=bun&logoColor=white" alt="Bun">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT"></a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/overview-dark.png">
  <img src="docs/images/overview-light.png" alt="The console: the team on the left, a conversation with HQ in the middle, and the activity panel on the right, where HQ is labeled Chief of Staff.">
</picture>

chibu-bot is a fork of [eve-bot](https://github.com/Shaivpidadi/eve-bot) by
Shaishav Pidadi. It keeps eve-bot's agent and adds a redesigned console, one
sign-in screen, and a single codebase that runs on your own machine or on
Vercel.

## How it works

You talk to **HQ**. HQ writes a brief and hands the job to the right **Bot**.
The Bot works on the **team's computer**, a Linux machine with Chrome, a
shell and files, and through **connectors** like GitHub, Linear and Notion.
It stops for you when a step needs a person: a sign-in, a CAPTCHA, or an
email about to go out. Jobs survive restarts, and memory builds on its own.

## The console

<table>
  <tr>
    <td width="50%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/images/settings-dark.png">
        <img src="docs/images/settings-light.png" alt="Settings, open on the Browser area.">
      </picture>
      <p align="center"><b>Settings</b><br>Every setting in one place, with its default.</p>
    </td>
    <td width="50%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/images/connectors-dark.png">
        <img src="docs/images/connectors-light.png" alt="Connectors: GitHub, Linear, Notion, Atlassian, Sentry and more.">
      </picture>
      <p align="center"><b>Connectors</b><br>Connect a service once and every Bot can use it.</p>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/images/models-dark.png">
        <img src="docs/images/models-light.png" alt="Models: the model each role uses, with a switch for free models only.">
      </picture>
      <p align="center"><b>Models</b><br>Pick a model per role, free ones first.</p>
    </td>
    <td width="50%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/images/new-bot-dark.png">
        <img src="docs/images/new-bot-light.png" alt="New Bot: describe your team or start from a template.">
      </picture>
      <p align="center"><b>New Bot</b><br>Describe your team, or start from a template.</p>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/images/usage-dark.png">
        <img src="docs/images/usage-light.png" alt="Usage with a daily spending chart, cost by Bot, token totals, and prompt cache usage.">
      </picture>
      <p align="center"><b>Usage</b><br>Track spending by Bot, model, or job.</p>
    </td>
    <td width="50%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/images/login-dark.png">
        <img src="docs/images/login-light.png" alt="The sign-in screen with one row per way in.">
      </picture>
      <p align="center"><b>Sign in</b><br>Use it on this computer, or sign in with a token.</p>
    </td>
  </tr>
</table>

## Quick start

You need [Bun](https://bun.sh), Node 24, and Docker for the team's computer.

```bash
bun install
bun run setup              # writes .env
bun run dev                # http://localhost:3000/bot
```

For a production build on your machine:

```bash
bun run build
bun run start              # agent and console as one service
```

On your own machine the console opens straight away. On Vercel you sign in with
your Vercel account, through Vercel Authentication. A server started with
`bun run start` stays closed until you set `BOT_CONSOLE_OPEN=1`, which lets in
anyone who can reach it, so keep it on a private network such as Tailscale.

### Vercel

<a href="https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FChibuike-web%2Fchibu-bot&project-name=chibu-bot&repository-name=chibu-bot"><img src="https://vercel.com/button" alt="Deploy with Vercel"></a>

1. Deploy.
2. In the project's **Storage** tab, create a Blob store, connect it, and redeploy.
3. In **Settings → Deployment Protection**, turn on Vercel Authentication for All Deployments.
4. Open `/bot` and sign in with your Vercel account.

## What is different from eve-bot

- A redesigned console: neutral colours, 14px text, and the same rows and dialogs everywhere, in light and dark.
- One sign-in screen at `/login`, with a row for each way in.
- Settings with short hints, defaults in every list, and switches that respond at once.
- One codebase for local and hosted use.
- Bun for packages, oxfmt and oxlint for formatting and linting.

## Docs

| Guide                                  | What it covers                                        |
| -------------------------------------- | ----------------------------------------------------- |
| [Configuration](docs/configuration.md) | every variable and how the Bots' shell is fenced      |
| [Safety](docs/safety.md)               | run fencing, the browser gate, connectors and budgets |
| [Updating](docs/updating.md)           | moving a workspace between Vercel and your machine    |
| [HTTP API](docs/http.md)               | the console API, with curl examples                   |
| [Development](docs/development.md)     | running it locally and the project layout             |

## Development

```bash
bun run dev            # the console and agent, with hot reload
bun run typecheck
bun run lint
bun run format
bun run test
bun run test:e2e       # builds the app and uses the chat in Chrome
```

## Credits and licence

chibu-bot is forked from [Shaivpidadi/eve-bot](https://github.com/Shaivpidadi/eve-bot)
and built on [Vercel eve](https://vercel.com/eve). Both this fork and the
original are released under the [MIT licence](LICENSE), copyright (c) 2026
Shaishav Pidadi.
