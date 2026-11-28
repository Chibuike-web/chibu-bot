"use client";

import { useCallback, useEffect, useState } from "react";

import { ChevronRightIcon, PencilIcon, PinIcon, SearchIcon, XIcon } from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

import { api, errorMessage, isRecord } from "./api";
import { PageBody, PageError, PageFrame, PageLoading } from "./usage-page";

type Slot = "profile" | "team" | "craft";
type Kind = "preference" | "fact" | "rule" | "lesson";

interface Source {
  readonly who: "hq" | "bot" | "you" | "auto" | "import";
  readonly name?: string;
  readonly room?: string | null;
  readonly jobId?: string | null;
}

interface Entry {
  readonly id: string;
  readonly text: string;
  readonly kind: Kind;
  readonly source: Source;
  readonly at: string;
  readonly pinned: boolean;
  readonly recalls: number;
  readonly lastRecalledAt: string | null;
  readonly history?: readonly { readonly text: string; readonly at: string; readonly source: Source }[];
  readonly retired?: { readonly at: string; readonly source: Source; readonly reason: string } | null;
  readonly confidence?: number;
  readonly lastConfirmedAt?: string | null;
}

const FADE_AFTER_MS = 90 * 24 * 60 * 60 * 1000;
const DEFAULT_CONFIDENCE: Readonly<Record<Source["who"], number>> = { you: 1, hq: 0.85, bot: 0.8, auto: 0.7, import: 0.75 };
const confidenceOf = (entry: Entry) => entry.confidence ?? DEFAULT_CONFIDENCE[entry.source.who];
/** Not needed for ninety days: kept, but not recalled until brought back. */
const isFaded = (entry: Entry) => {
  if (entry.pinned || entry.retired) return false;
  const last = Date.parse(entry.lastRecalledAt ?? entry.lastConfirmedAt ?? entry.at);
  return Number.isFinite(last) && Date.now() - last > FADE_AFTER_MS;
};
const sureness = (entry: Entry) => {
  const value = confidenceOf(entry);
  return value >= 0.9 ? "sure" : value >= 0.7 ? "fairly sure" : "unsure";
};

interface FieldDefinition {
  readonly key: string;
  readonly label: string;
  readonly hint: string;
}

interface FieldValue {
  readonly value: string;
  readonly at: string;
  readonly source: Source;
  readonly history?: readonly { readonly value: string; readonly at: string; readonly source: Source }[];
}

interface SlotView {
  readonly slot: Slot;
  readonly label: string;
  readonly detail: string;
  readonly maxEntries: number;
  readonly entries: readonly Entry[];
  readonly fieldDefinitions?: readonly FieldDefinition[];
  readonly fields?: Readonly<Record<string, FieldValue>>;
}

interface Playbook {
  readonly botId: string;
  readonly name: string;
  readonly emoji: string;
  readonly playbook: readonly string[];
}

interface RecipeRow {
  readonly id: string;
  readonly name: string;
  readonly when: string;
  readonly brief: string;
  readonly uses: number;
}

interface View {
  readonly slots: readonly SlotView[];
  readonly playbooks: readonly Playbook[];
}

const PLACEHOLDER: Readonly<Record<Slot, string>> = {
  profile: "Prefers summaries as three bullets",
  team: "Invoices over $5,000 need Priya's approval",
  craft: "Export reports from the CRM as CSV; the PDF drops rows",
};

const ROW = "flex min-h-14 items-center gap-4 border-t border-border py-2 pr-2 pl-4 first:border-t-0";

const when = (at: string) => new Date(at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** Where a memory came from, in a few words. */
function provenance(source: Source, at: string): string {
  const from = source.room === undefined || source.room === null ? "" : source.room === "desk" ? " from the desk" : "";
  switch (source.who) {
    case "you":
      return `You added it · ${when(at)}`;
    case "hq":
      return `HQ saved it${from} · ${when(at)}`;
    case "bot":
      return `${source.name ?? "A Bot"} saved it${source.jobId ? " during a job" : ""} · ${when(at)}`;
    case "auto":
      return `Picked up${source.name ? ` from ${source.name}'s job` : from} · ${when(at)}`;
    case "import":
      return `Carried over · ${when(at)}`;
  }
}

/**
 * Everything the team remembers, on one page: the three shared slots with
 * where each memory came from, each Bot's playbook, and the recipes. Memory
 * forms on its own as people talk to HQ and Bots do jobs; here it can be
 * read, searched, pinned, corrected, and forgotten.
 */
export function MemoryPage({ onClose }: { onClose: () => void }) {
  const [view, setView] = useState<View | null>(null);
  const [recipes, setRecipes] = useState<readonly RecipeRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [drafts, setDrafts] = useState<Readonly<Record<string, string>>>({});
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [editingField, setEditingField] = useState<{ slot: Slot; key: string; value: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const response = await api("/bot/v1/memory");
      const body: unknown = await response.json().catch(() => null);
      if (response.ok && isRecord(body) && Array.isArray(body.slots)) {
        setView(body as unknown as View);
        setError(null);
      } else setError("Could not load memory.");
      const saved = await api("/bot/v1/recipes");
      const list: unknown = await saved.json().catch(() => null);
      if (saved.ok && isRecord(list) && Array.isArray(list.recipes)) setRecipes(list.recipes as RecipeRow[]);
    } catch {
      setError("Could not load memory.");
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 20_000);
    return () => window.clearInterval(timer);
  }, [load]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && editing === null && editingField === null) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, editing, editingField]);

  /** Runs one change, shows its error if any, and reloads. */
  const act = async (id: string, request: () => Promise<Response>, fallback: string): Promise<boolean> => {
    setBusy(id);
    setError(null);
    try {
      const response = await request();
      if (!response.ok) {
        setError(await errorMessage(response, fallback));
        return false;
      }
      await load();
      return true;
    } catch {
      setError(fallback);
      return false;
    } finally {
      setBusy(null);
    }
  };

  const needle = query.trim().toLowerCase();
  const matches = (text: string) => needle === "" || text.toLowerCase().includes(needle);
  const shownRecipes = recipes.filter((recipe) => matches(`${recipe.name} ${recipe.when} ${recipe.brief}`));

  return (
    <PageFrame title="Memory" label="Memory" onClose={onClose}>
      {view === null ? (
        error === null ? (
          <PageLoading />
        ) : (
          <PageError>{error}</PageError>
        )
      ) : (
        <PageBody className="max-w-[760px]">
          <div className="flex flex-col gap-4 px-1.5 sm:flex-row sm:items-center sm:justify-between">
            <p className="m-0 text-sm text-muted-foreground">What HQ and every Bot remember. It keeps itself up to date; you can correct it.</p>
            <div className="flex h-8 w-full flex-none items-center gap-2 rounded-full bg-secondary px-3 text-muted-foreground focus-within:ring-2 focus-within:ring-ring sm:w-60">
              <SearchIcon className="size-4 flex-none" />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search memory"
                aria-label="Search memory"
                className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-faint"
              />
            </div>
          </div>
          {error === null ? null : <p className="m-0 px-1.5 text-sm text-destructive">{error}</p>}

          {view.slots.map((slot) => {
            const kept = slot.entries.filter((entry) => !entry.retired).length;
            const shown = slot.entries
              .filter((entry) => !entry.retired && !isFaded(entry) && matches(entry.text))
              .sort((left, right) => Number(right.pinned) - Number(left.pinned) || right.at.localeCompare(left.at));
            const faded = slot.entries.filter((entry) => !entry.retired && isFaded(entry) && matches(entry.text));
            const gone = slot.entries.filter((entry) => entry.retired && matches(entry.text));
            const fields = (slot.fieldDefinitions ?? []).filter((field) => matches(field.label) || matches(slot.fields?.[field.key]?.value ?? ""));
            const draft = drafts[slot.slot] ?? "";
            return (
              <Group key={slot.slot} title={slot.label} count={`${kept} of ${slot.maxEntries}`} hint={slot.detail}>
                {fields.map((field) => {
                  const current = slot.fields?.[field.key];
                  const isEditing = editingField?.slot === slot.slot && editingField.key === field.key;
                  return (
                    <li key={field.key} className={ROW}>
                      <span className="min-w-0 flex-1 truncate text-sm" title={field.hint}>
                        {field.label}
                      </span>
                      {isEditing ? (
                        <form
                          className="flex min-w-0 flex-[2] gap-2"
                          onSubmit={async (event) => {
                            event.preventDefault();
                            const saved = await act(
                              `${slot.slot}:${field.key}`,
                              () => api(`/bot/v1/memory/${slot.slot}/fields`, { method: "POST", body: JSON.stringify({ field: field.key, value: editingField.value }) }),
                              "Could not change that.",
                            );
                            if (saved) setEditingField(null);
                          }}
                        >
                          <Input
                            className="h-8 min-w-0 flex-1 text-sm"
                            value={editingField.value}
                            onChange={(event) => setEditingField({ slot: slot.slot, key: field.key, value: event.target.value })}
                            placeholder={field.hint}
                            maxLength={200}
                            aria-label={field.label}
                            autoFocus
                          />
                          <Button type="submit" disabled={busy !== null}>
                            Save
                          </Button>
                          <Button type="button" variant="ghost" onClick={() => setEditingField(null)}>
                            Cancel
                          </Button>
                        </form>
                      ) : (
                        <button
                          type="button"
                          className={cn(
                            "max-w-[60%] cursor-pointer truncate rounded-lg px-2 py-1.5 text-right text-sm hover:bg-secondary",
                            current === undefined ? "text-faint" : "text-muted-foreground",
                          )}
                          title={
                            current === undefined
                              ? `Not known yet. ${field.hint}.`
                              : `${provenance(current.source, current.at)}${current.history && current.history.length > 0 ? `\nWas: ${current.history.map((rev) => rev.value).join(", ")}` : ""}`
                          }
                          onClick={() => setEditingField({ slot: slot.slot, key: field.key, value: current?.value ?? "" })}
                        >
                          {current?.value ?? "Add"}
                        </button>
                      )}
                    </li>
                  );
                })}

                {shown.map((entry) =>
                  editing?.id === entry.id ? (
                    <li key={entry.id} className={ROW}>
                      <form
                        className="flex min-w-0 flex-1 gap-2"
                        onSubmit={async (event) => {
                          event.preventDefault();
                          const saved = await act(
                            entry.id,
                            () => api(`/bot/v1/memory/${slot.slot}/${encodeURIComponent(entry.id)}`, { method: "PATCH", body: JSON.stringify({ text: editing.text }) }),
                            "Could not change that.",
                          );
                          if (saved) setEditing(null);
                        }}
                      >
                        <Input
                          className="h-8 min-w-0 flex-1 text-sm"
                          value={editing.text}
                          onChange={(event) => setEditing({ id: entry.id, text: event.target.value })}
                          maxLength={500}
                          aria-label="Edit memory"
                          autoFocus
                        />
                        <Button type="submit" disabled={busy !== null || editing.text.trim() === ""}>
                          Save
                        </Button>
                        <Button type="button" variant="ghost" onClick={() => setEditing(null)}>
                          Cancel
                        </Button>
                      </form>
                    </li>
                  ) : (
                    <li key={entry.id} className={cn(ROW, "group/entry")}>
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5 text-sm [overflow-wrap:anywhere]">
                        <span>
                          {entry.pinned ? <PinIcon className="mr-2 inline size-3.5 align-[-2px] text-brand" /> : null}
                          {entry.text}
                        </span>
                        <span className="text-xs text-muted-foreground" title={`Confidence ${Math.round(confidenceOf(entry) * 100)}%${entry.lastConfirmedAt ? `, last confirmed ${when(entry.lastConfirmedAt)}` : ""}`}>
                          {entry.kind} · {provenance(entry.source, entry.at)}
                          {entry.recalls > 0 ? ` · recalled ${entry.recalls}×` : ""}
                          {` · ${sureness(entry)}`}
                        </span>
                        {entry.history && entry.history.length > 0 ? (
                          <span className="text-xs text-muted-foreground" title={entry.history.map((rev) => `${when(rev.at)}: ${rev.text}`).join("\n")}>
                            Replaced “{entry.history[0]!.text}”{entry.history.length > 1 ? ` and ${entry.history.length - 1} earlier` : ""}
                          </span>
                        ) : null}
                      </span>
                      <RowActions>
                        <RowAction
                          label={entry.pinned ? "Unpin" : "Pin: recall this every turn"}
                          disabled={busy !== null}
                          onClick={() =>
                            void act(
                              entry.id,
                              () => api(`/bot/v1/memory/${slot.slot}/${encodeURIComponent(entry.id)}`, { method: "PATCH", body: JSON.stringify({ pinned: !entry.pinned }) }),
                              "Could not change that.",
                            )
                          }
                        >
                          <PinIcon />
                        </RowAction>
                        <RowAction label="Edit" disabled={busy !== null} onClick={() => setEditing({ id: entry.id, text: entry.text })}>
                          <PencilIcon />
                        </RowAction>
                        <RowAction
                          label="Forget"
                          disabled={busy !== null}
                          onClick={() => void act(entry.id, () => api(`/bot/v1/memory/${slot.slot}/${encodeURIComponent(entry.id)}`, { method: "DELETE" }), "Could not forget that.")}
                        >
                          <XIcon />
                        </RowAction>
                      </RowActions>
                    </li>
                  ),
                )}

                <li className={ROW}>
                  <form
                    className="flex min-w-0 flex-1 items-center gap-2"
                    onSubmit={async (event) => {
                      event.preventDefault();
                      const saved = await act(slot.slot, () => api(`/bot/v1/memory/${slot.slot}`, { method: "POST", body: JSON.stringify({ text: draft }) }), "Could not save that.");
                      if (saved) setDrafts((current) => ({ ...current, [slot.slot]: "" }));
                    }}
                  >
                    <input
                      className="h-8 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-faint"
                      value={draft}
                      onChange={(event) => setDrafts((current) => ({ ...current, [slot.slot]: event.target.value }))}
                      placeholder={PLACEHOLDER[slot.slot]}
                      maxLength={500}
                      aria-label={`Add to ${slot.label}`}
                    />
                    <Button type="submit" disabled={busy !== null || draft.trim() === ""}>
                      Remember
                    </Button>
                  </form>
                </li>

                {faded.length === 0 ? null : (
                  <Folded summary={`${faded.length} not needed for 90 days`}>
                    {faded.map((entry) => (
                      <li key={entry.id} className={cn(ROW, "group/entry")}>
                        <span className="flex min-w-0 flex-1 flex-col gap-0.5 text-sm [overflow-wrap:anywhere]">
                          <span className="text-muted-foreground">{entry.text}</span>
                          <span className="text-xs text-muted-foreground">
                            {entry.kind} · {provenance(entry.source, entry.at)} · left out of recall until brought back
                          </span>
                        </span>
                        <RowActions>
                          <Button
                            variant="secondary"
                            size="lg"
                            disabled={busy !== null}
                            onClick={() =>
                              void act(entry.id, () => api(`/bot/v1/memory/${slot.slot}/${encodeURIComponent(entry.id)}`, { method: "PATCH", body: JSON.stringify({ revive: true }) }), "Could not bring that back.")
                            }
                          >
                            Bring back
                          </Button>
                          <RowAction
                            label="Forget"
                            disabled={busy !== null}
                            onClick={() => void act(entry.id, () => api(`/bot/v1/memory/${slot.slot}/${encodeURIComponent(entry.id)}`, { method: "DELETE" }), "Could not forget that.")}
                          >
                            <XIcon />
                          </RowAction>
                        </RowActions>
                      </li>
                    ))}
                  </Folded>
                )}

                {gone.length === 0 ? null : (
                  <Folded summary={`${gone.length} no longer true`}>
                    {gone.map((entry) => (
                      <li key={entry.id} className={cn(ROW, "group/entry")}>
                        <span className="flex min-w-0 flex-1 flex-col gap-0.5 text-sm [overflow-wrap:anywhere]">
                          <span className="text-muted-foreground line-through">{entry.text}</span>
                          <span className="text-xs text-muted-foreground">
                            Retired {when(entry.retired!.at)} · {entry.retired!.reason}
                          </span>
                        </span>
                        <RowActions>
                          <Button
                            variant="secondary"
                            size="lg"
                            disabled={busy !== null}
                            onClick={() =>
                              void act(entry.id, () => api(`/bot/v1/memory/${slot.slot}/${encodeURIComponent(entry.id)}`, { method: "PATCH", body: JSON.stringify({ restore: true }) }), "Could not bring that back.")
                            }
                          >
                            Still true
                          </Button>
                          <RowAction
                            label="Forget for good"
                            disabled={busy !== null}
                            onClick={() => void act(entry.id, () => api(`/bot/v1/memory/${slot.slot}/${encodeURIComponent(entry.id)}`, { method: "DELETE" }), "Could not forget that.")}
                          >
                            <XIcon />
                          </RowAction>
                        </RowActions>
                      </li>
                    ))}
                  </Folded>
                )}
              </Group>
            );
          })}

          <Group title="Playbooks" hint="Rules a Bot wrote for itself with learn, replayed into every brief it gets. Edit them in the Bot's settings.">
            {view.playbooks.length === 0 ? (
              <li className={cn(ROW, "text-sm text-muted-foreground")}>No Bots yet.</li>
            ) : (
              view.playbooks.map((bot) => {
                const lessons = bot.playbook.filter(matches);
                if (needle !== "" && lessons.length === 0) return null;
                return (
                  <li key={bot.botId} className={cn(ROW, "items-start")}>
                    <span className="flex min-w-0 flex-1 flex-col gap-1 py-1.5 text-sm">
                      <span>
                        {bot.emoji} {bot.name}
                      </span>
                      {lessons.length === 0 ? (
                        <span className="text-xs text-muted-foreground">Nothing learned yet.</span>
                      ) : (
                        <ul className="m-0 list-disc pl-5 text-muted-foreground">
                          {lessons.map((lesson) => (
                            <li key={lesson} className="my-1">
                              {lesson}
                            </li>
                          ))}
                        </ul>
                      )}
                    </span>
                  </li>
                );
              })
            )}
          </Group>

          <Group title="Recipes" hint="Work that went well, saved as the brief that worked. HQ briefs a repeat request from it; ask HQ to save one after a job you liked.">
            {shownRecipes.length === 0 ? (
              <li className={cn(ROW, "text-sm text-muted-foreground")}>{recipes.length === 0 ? "No recipes yet." : "Nothing matches your search."}</li>
            ) : (
              shownRecipes.map((recipe) => (
                <li key={recipe.id} className={cn(ROW, "group/entry")}>
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5 text-sm [overflow-wrap:anywhere]">
                    <span>
                      {recipe.name} · {recipe.when}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {recipe.brief.slice(0, 160)}
                      {recipe.brief.length > 160 ? "…" : ""}
                      {recipe.uses > 0 ? ` · used ${recipe.uses}×` : ""}
                    </span>
                  </span>
                  <RowActions>
                    <RowAction
                      label={`Forget recipe ${recipe.name}`}
                      disabled={busy !== null}
                      onClick={() => void act(`recipe:${recipe.id}`, () => api(`/bot/v1/recipes/${encodeURIComponent(recipe.id)}`, { method: "DELETE" }), "Could not forget that recipe.")}
                    >
                      <XIcon />
                    </RowAction>
                  </RowActions>
                </li>
              ))
            )}
          </Group>
        </PageBody>
      )}
    </PageFrame>
  );
}

function Group({ title, count, hint, children }: { title: string; count?: string; hint: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <div className="flex min-h-6 items-center justify-between gap-2 px-1.5">
        <h3 className="m-0 text-sm font-medium">{title}</h3>
        {count === undefined ? null : <span className="text-xs text-muted-foreground tabular-nums">{count}</span>}
      </div>
      <ul className="m-0 list-none overflow-hidden rounded-2xl border border-border bg-card p-0">{children}</ul>
      <p className="m-0 px-1.5 text-xs text-muted-foreground">{hint}</p>
    </section>
  );
}

/** A row's buttons: hidden until the row is pointed at or focused, always shown on touch. */
function RowActions({ children }: { children: ReactNode }) {
  return (
    <span className="flex flex-none items-center gap-1 opacity-0 group-focus-within/entry:opacity-100 group-hover/entry:opacity-100 pointer-coarse:opacity-100">{children}</span>
  );
}

function RowAction({ label, disabled, onClick, children }: { label: string; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <Button variant="ghost" size="icon" className="text-muted-foreground hover:text-foreground" aria-label={label} title={label} disabled={disabled} onClick={onClick}>
      {children}
    </Button>
  );
}

/** Memories kept out of the main list, folded until asked for. */
function Folded({ summary, children }: { summary: string; children: ReactNode }) {
  return (
    <li className="border-t border-border first:border-t-0">
      <Collapsible>
        <CollapsibleTrigger className="group/fold flex min-h-12 w-full cursor-pointer items-center gap-2 px-4 text-sm text-muted-foreground hover:text-foreground">
          <ChevronRightIcon className="size-4 transition-transform group-aria-expanded/fold:rotate-90" />
          {summary}
        </CollapsibleTrigger>
        <CollapsibleContent>
          <ul className="m-0 list-none border-t border-border p-0">{children}</ul>
        </CollapsibleContent>
      </Collapsible>
    </li>
  );
}
