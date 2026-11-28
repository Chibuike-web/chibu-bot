"use client";

import { ActivityIcon, ChevronLeftIcon, ChevronRightIcon, FlaskConicalIcon, HandshakeIcon, InboxIcon, type LucideIcon, PencilLineIcon, SearchIcon, ShuffleIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

import type { ProposedBot } from "../../agent/lib/roster";
import { type BotTemplate, suggestName, TEMPLATES } from "../../agent/lib/templates";
import { api, errorMessage } from "./api";

const ICONS: Readonly<Record<string, LucideIcon>> = {
  researcher: SearchIcon,
  inbox: InboxIcon,
  sales: HandshakeIcon,
  qa: FlaskConicalIcon,
  ops: ActivityIcon,
};

const BODY = "flex max-h-[min(560px,calc(100dvh-10rem))] flex-col gap-4 overflow-y-auto";
const CHOICE = "flex min-h-14 w-full cursor-pointer items-center gap-3 border-t border-border py-2 pr-3 pl-4 text-left first:border-t-0 hover:bg-secondary focus-visible:bg-secondary focus-visible:outline-none";

/**
 * A new Bot, in two steps: pick a starting point, then adjust it. A template
 * fills in the job and how it should work, and brings skills and an
 * introduction the server adds; "Start from scratch" leaves the form empty.
 */
export function HireDialog({
  open,
  taken,
  onClose,
  onHired,
}: {
  open: boolean;
  /** Names already on the team, so a suggested name is a free one. */
  taken: readonly string[];
  onClose: () => void;
  onHired: (botId: string) => Promise<void>;
}) {
  const [step, setStep] = useState<"pick" | "adjust" | "team">("pick");
  const [need, setNeed] = useState("");
  const [proposed, setProposed] = useState<readonly ProposedBot[]>([]);
  const [keep, setKeep] = useState<ReadonlySet<number>>(new Set());
  const [template, setTemplate] = useState<BotTemplate | null>(null);
  const [name, setName] = useState("");
  const [role, setRole] = useState("");
  const [persona, setPersona] = useState("");
  const [skip, setSkip] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setStep("pick");
    setTemplate(null);
    setProposed([]);
    setError(null);
  }, [open]);

  const pick = (chosen: BotTemplate | null) => {
    setTemplate(chosen);
    setSkip(0);
    setName(chosen === null ? "" : suggestName(chosen, taken));
    setRole(chosen?.role ?? "");
    setPersona(chosen?.persona ?? "");
    setError(null);
    setStep("adjust");
  };
  const clash = taken.some((other) => other.toLowerCase() === name.trim().toLowerCase());

  const propose = async () => {
    setBusy(true);
    setError(null);
    try {
      const response = await api("/bot/v1/bots/propose", { method: "POST", body: JSON.stringify({ need: need.trim() }) });
      if (!response.ok) {
        setError(await errorMessage(response, "Could not propose a team."));
        return;
      }
      const { bots } = (await response.json()) as { bots: ProposedBot[] };
      setProposed(bots);
      setKeep(new Set(bots.map((_, index) => index)));
      setStep("team");
    } catch {
      setError("Could not propose a team.");
    } finally {
      setBusy(false);
    }
  };

  const hireTeam = async () => {
    setBusy(true);
    setError(null);
    try {
      const bots = proposed.filter((_, index) => keep.has(index)).map((bot) => ({ ...bot, ...(bot.template === "none" ? {} : { template: bot.template }) }));
      const response = await api("/bot/v1/bots/batch", { method: "POST", body: JSON.stringify({ bots }) });
      const result = (await response.json().catch(() => null)) as { hired?: { id: string }[]; skipped?: { name: string; error: string }[] } | null;
      const first = result?.hired?.[0];
      if (first === undefined) {
        setError(result?.skipped?.[0]?.error ?? "Could not hire the team.");
        return;
      }
      onClose();
      await onHired(first.id);
    } catch {
      setError("Could not hire the team.");
    } finally {
      setBusy(false);
    }
  };

  const header = (title: string, canGoBack: boolean) => (
    <DialogHeader className={canGoBack ? "pl-2" : undefined}>
      {canGoBack ? (
        <Button type="button" variant="ghost" size="icon" className="text-muted-foreground" aria-label="Back" title="Back" onClick={() => setStep("pick")}>
          <ChevronLeftIcon />
        </Button>
      ) : null}
      <DialogTitle className="truncate">{title}</DialogTitle>
    </DialogHeader>
  );

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogContent className="sm:max-w-[480px]">
        {step === "pick" ? (
          <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (need.trim().length >= 10) void propose();
            }}
          >
            {header("New Bot", false)}
            <div className={BODY}>
              <Field>
                <FieldLabel htmlFor="hire-need">Describe your team</FieldLabel>
                <Textarea
                  id="hire-need"
                  value={need}
                  onChange={(event) => setNeed(event.target.value)}
                  rows={3}
                  maxLength={2000}
                  placeholder="I run a small online shop. I lose track of customer emails and want to know what competitors charge."
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && need.trim().length >= 10) void propose();
                  }}
                />
                {error === null ? null : <FieldError>{error}</FieldError>}
              </Field>
              <section className="flex flex-col gap-2">
                <h3 className="m-0 text-sm font-medium">Or start from one</h3>
                <div className="overflow-hidden rounded-2xl border border-border bg-card">
                  {TEMPLATES.map((entry) => {
                    const Icon = ICONS[entry.id] ?? SearchIcon;
                    return (
                      <button key={entry.id} type="button" className={CHOICE} onClick={() => pick(entry)}>
                        <span className="flex size-8 flex-none items-center justify-center rounded-full bg-secondary text-muted-foreground">
                          <Icon className="size-4" />
                        </span>
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="text-sm">{entry.title}</span>
                          <span className="truncate text-xs text-muted-foreground">{entry.blurb}</span>
                        </span>
                        <ChevronRightIcon className="size-4 flex-none text-muted-foreground" />
                      </button>
                    );
                  })}
                  <button type="button" className={CHOICE} onClick={() => pick(null)}>
                    <span className="flex size-8 flex-none items-center justify-center rounded-full bg-secondary text-muted-foreground">
                      <PencilLineIcon className="size-4" />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="text-sm">Start from scratch</span>
                      <span className="truncate text-xs text-muted-foreground">Write its job and how it works yourself.</span>
                    </span>
                    <ChevronRightIcon className="size-4 flex-none text-muted-foreground" />
                  </button>
                </div>
              </section>
            </div>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy || need.trim().length < 10}>
                {busy ? "Thinking…" : "Propose a team"}
              </Button>
            </DialogFooter>
          </form>
        ) : step === "team" ? (
          <div className="flex flex-col gap-4">
            {header("Your proposed team", true)}
            <div className={BODY}>
              <div className="overflow-hidden rounded-2xl border border-border bg-card">
                {proposed.map((bot, index) => (
                  <label key={bot.name} className={CHOICE}>
                    <Checkbox
                      checked={keep.has(index)}
                      onCheckedChange={(checked) =>
                        setKeep((current) => {
                          const next = new Set(current);
                          if (checked) next.add(index);
                          else next.delete(index);
                          return next;
                        })
                      }
                    />
                    <span className="flex min-w-0 flex-1 flex-col py-1">
                      <span className="text-sm">
                        {bot.name} <span className="text-muted-foreground">· {bot.role}</span>
                      </span>
                      <span className="text-xs text-muted-foreground">{bot.why}</span>
                    </span>
                  </label>
                ))}
              </div>
              {error === null ? null : <FieldError>{error}</FieldError>}
            </div>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={onClose}>
                Cancel
              </Button>
              <Button type="button" disabled={busy || keep.size === 0} onClick={() => void hireTeam()}>
                {keep.size === 1 ? "Hire 1 Bot" : `Hire ${keep.size} Bots`}
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <form
            className="flex flex-col gap-4"
            onSubmit={async (event) => {
              event.preventDefault();
              if (clash) return;
              setBusy(true);
              setError(null);
              try {
                const response = await api("/bot/v1/bots", {
                  method: "POST",
                  body: JSON.stringify({ name: name.trim(), role: role.trim(), persona: persona.trim(), ...(template === null ? {} : { template: template.id }) }),
                });
                if (!response.ok) {
                  setError(await errorMessage(response, "Could not create the Bot."));
                  return;
                }
                const created = (await response.json()) as { bot: { id: string } };
                onClose();
                await onHired(created.bot.id);
              } catch {
                setError("Could not create the Bot.");
              } finally {
                setBusy(false);
              }
            }}
          >
            {header(template === null ? "New Bot" : `New ${template.title.toLowerCase()}`, true)}
            <div className={BODY}>
              <FieldGroup className="gap-4">
                <Field>
                  <FieldLabel htmlFor="hire-name">Name</FieldLabel>
                  <div className="flex gap-2">
                    <Input id="hire-name" value={name} onChange={(event) => setName(event.target.value)} maxLength={40} required placeholder="Ava" aria-invalid={clash} autoFocus />
                    {template === null ? null : (
                      <Button
                        type="button"
                        variant="secondary"
                        size="icon"
                        className="size-8 rounded-lg"
                        aria-label="Suggest another name"
                        title="Suggest another name"
                        onClick={() => {
                          const next = skip + 1;
                          setSkip(next);
                          setName(suggestName(template, taken, next));
                        }}
                      >
                        <ShuffleIcon />
                      </Button>
                    )}
                  </div>
                  {clash ? <FieldError>{name.trim()} is already on the team.</FieldError> : null}
                </Field>
                <Field>
                  <FieldLabel htmlFor="hire-role">Job</FieldLabel>
                  <Input id="hire-role" value={role} onChange={(event) => setRole(event.target.value)} maxLength={120} required placeholder="Handles inbound sales follow-up" />
                </Field>
                <Field>
                  <FieldLabel htmlFor="hire-persona">How it should work</FieldLabel>
                  <Textarea
                    id="hire-persona"
                    value={persona}
                    onChange={(event) => setPersona(event.target.value)}
                    rows={6}
                    minLength={20}
                    maxLength={4000}
                    required
                    placeholder="Warm and brief. Never promises a discount. Drafts come to me before anything is sent."
                    onKeyDown={(event) => {
                      if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) event.currentTarget.form?.requestSubmit();
                    }}
                  />
                  {persona.trim().length > 0 && persona.trim().length < 20 ? (
                    <p className="m-0 text-xs text-muted-foreground">{20 - persona.trim().length} more characters: say how it should sound and what it must never do.</p>
                  ) : null}
                </Field>
                {error === null ? null : <FieldError>{error}</FieldError>}
              </FieldGroup>
            </div>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy || clash}>
                Create Bot
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
