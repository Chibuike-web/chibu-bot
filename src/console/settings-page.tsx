"use client";

import { RotateCcwIcon } from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useMediaQuery } from "@/hooks/use-media-query";
import { cn } from "@/lib/utils";

import { api, errorMessage } from "./api";
import { ModelsSection } from "./models-page";
import { NotificationsSection } from "./notifications-section";
import { TelegramSection } from "./telegram-section";
import { Faint, PageBody, PageError, PageFrame, PageLoading, PageNote } from "./usage-page";

/**
 * Settings: everything the console can change, by area, drawn from the
 * registry (`agent/lib/settings/registry.ts`). A saved value wins over the
 * environment's, which stays the default; the page says which applies and
 * when a change takes effect. Models keep their own picker as the first tab.
 */

type Kind =
  | { type: "number"; min?: number; max?: number; integer?: boolean; unit?: string }
  | { type: "switch" }
  | { type: "text"; placeholder?: string; max?: number }
  | { type: "list"; placeholder?: string }
  | { type: "choice"; options: { value: string; label: string }[] }
  | { type: "secret" };

interface Setting {
  readonly env: string;
  readonly area: string;
  readonly label: string;
  readonly help: string;
  readonly scope: "deployment" | "workspace";
  readonly tier: "live" | "next-start" | "rebuild";
  readonly kind: Kind;
  readonly fallback: string;
  readonly value: string | null;
  readonly source: "setting" | "env" | "default";
  readonly isSet: boolean;
  readonly overridesEnv: boolean;
  readonly editable: boolean;
  readonly pending?: boolean;
}

interface Report {
  readonly editable: boolean;
  readonly owner: boolean;
  readonly settings: readonly Setting[];
  /** The owner saved a Vercel deploy hook, so a setting that waits for a build can be applied from here. */
  readonly canRebuild?: boolean;
}

const AREAS = ["Spend", "Models", "Team computer", "Browser", "Web search", "Memory & decisions", "Email", "Background work", "Team", "Server", "Data controls", "Updates", "Notifications", "Telegram"] as const;


const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

export function SettingsPage({ area, onArea, onClose }: { area: string | null; onArea: (area: string) => void; onClose: () => void }) {
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const response = await api("/bot/v1/settings");
      const body: unknown = await response.json().catch(() => null);
      if (response.ok && isRecord(body) && Array.isArray(body.settings)) {
        setReport(body as unknown as Report);
        setError(null);
      } else setError(await errorMessage(response, "Could not load settings."));
    } catch {
      setError("Could not load settings.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const save = useCallback(async (env: string, value: unknown) => {
    setBusy(env);
    try {
      const response = await api("/bot/v1/settings", { method: "PUT", body: JSON.stringify({ changes: { [env]: value } }) });
      const body: unknown = await response.json().catch(() => null);
      if (response.ok && isRecord(body) && Array.isArray(body.settings)) {
        setReport(body as unknown as Report);
        setError(null);
        return true;
      }
      setError(isRecord(body) && typeof body.error === "string" ? body.error : "Could not save.");
      return false;
    } catch {
      setError("Could not save.");
      return false;
    } finally {
      setBusy(null);
    }
  }, []);

  const [rebuilt, setRebuilt] = useState<string | null>(null);
  const rebuild = useCallback(async () => {
    setBusy("rebuild");
    try {
      const response = await api("/bot/v1/settings/rebuild", { method: "POST" });
      if (response.ok) {
        setRebuilt("Vercel is building it now. The change applies when that build is live, in a few minutes.");
        setError(null);
      } else setError(await errorMessage(response, "Could not ask for a rebuild."));
    } catch {
      setError("Could not ask for a rebuild.");
    } finally {
      setBusy(null);
    }
  }, []);

  const areas = useMemo(() => AREAS.filter((name) => name === "Models" || name === "Notifications" || (name === "Telegram" && report?.owner === true) || (report?.settings ?? []).some((setting) => setting.area === name)), [report]);
  const current = area !== null && (areas as readonly string[]).includes(area) ? area : (areas[0] ?? "Models");
  const wide = useMediaQuery("(width >= 48rem)");

  return (
    <PageFrame title="Settings" label="Settings" onClose={onClose}>
      {report === null ? (
        error === null ? <PageLoading /> : <PageError>{error}</PageError>
      ) : (
        <Tabs orientation={wide ? "vertical" : "horizontal"} value={current} onValueChange={(next) => typeof next === "string" && onArea(next)} className="h-full gap-0">
          <TabsList aria-label="Settings areas" className="h-auto w-full flex-none justify-start gap-0.5 overflow-x-auto rounded-none border-b bg-transparent p-2 [scrollbar-width:none] group-data-horizontal/tabs:h-auto md:w-[200px] md:overflow-y-auto md:border-r md:border-b-0 group-data-vertical/tabs:h-full">
            {areas.map((name) => (
              <TabsTrigger
                key={name}
                value={name}
                className="h-8 flex-none rounded-lg border-0 px-2.5 text-sm font-normal text-muted-foreground transition-none hover:bg-secondary hover:text-foreground data-active:bg-selected data-active:font-medium data-active:text-foreground group-data-[variant=default]/tabs-list:data-active:shadow-none dark:data-active:bg-selected"
              >
                {name}
              </TabsTrigger>
            ))}
          </TabsList>
          {areas.map((name) => (
            <TabsContent key={name} value={name} className="min-h-0 min-w-0 overflow-y-auto">
              {name === "Models" ? <ModelsSection /> : null}
              {name === "Notifications" ? <NotificationsSection /> : null}
              {name === "Telegram" ? <TelegramSection /> : null}
              {name === "Notifications" || name === "Telegram" || (name === "Models" && !report.settings.some((setting) => setting.area === name)) ? null : (
                <PageBody className="max-w-[760px]">
                  {report.owner || name === "Models" ? null : (
                    <PageNote>These are your workspace&apos;s settings. The rest of the deployment&apos;s are set by its owner.</PageNote>
                  )}
                  {report.editable ? null : <PageNote>This deployment sets everything with its environment (BOT_SETTINGS_EDITABLE=off), so settings are shown here, not changed.</PageNote>}
                  {error === null ? null : <p className="m-0 text-xs text-destructive">{error}</p>}
                  <div className="flex flex-col divide-y divide-border overflow-hidden rounded-2xl border border-input bg-card">
                    {report.settings
                      .filter((setting) => setting.area === name)
                      .map((setting) => (
                        <Field
                          key={setting.env}
                          setting={setting}
                          busy={busy === setting.env}
                          onSave={(value) => save(setting.env, value)}
                          rebuild={report.canRebuild === true ? { busy: busy === "rebuild", done: rebuilt, run: rebuild } : null}
                        />
                      ))}
                  </div>
                  <Faint>A change applies within about 30 seconds unless it says otherwise. Reset goes back to the environment&apos;s value.</Faint>
                </PageBody>
              )}
            </TabsContent>
          ))}
        </Tabs>
      )}
    </PageFrame>
  );
}

const TIER_NOTE: Readonly<Record<Setting["tier"], string | null>> = {
  live: null,
  "next-start": "Applies from the computer's or browser's next start.",
  rebuild: "Applies with the next deploy (or the next rebuild of a local server).",
};

/** Where the value in force comes from, in a word. */
function Source({ setting }: { setting: Setting }) {
  const text = setting.source === "setting" ? (setting.overridesEnv ? "Changed here, over .env" : "Changed here") : setting.source === "env" ? "From .env" : `Default: ${setting.fallback}`;
  return <span className={cn("text-xs", setting.source === "setting" ? "text-brand" : "text-faint")}>{text}</span>;
}

function Field({
  setting,
  busy,
  onSave,
  rebuild,
}: {
  setting: Setting;
  busy: boolean;
  onSave: (value: unknown) => Promise<boolean>;
  /** Rebuild now, where the owner saved a deploy hook; null otherwise. */
  rebuild: { readonly busy: boolean; readonly done: string | null; readonly run: () => Promise<void> } | null;
}) {
  const disabled = !setting.editable || busy;
  return (
    <div className="flex flex-col gap-2 px-4 py-3 text-sm sm:flex-row sm:items-start sm:gap-4">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <b className="font-medium">{setting.label}</b>
        {setting.help === "" ? null : <span className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{setting.help}</span>}
        {setting.pending ? (
          <span className="text-xs text-warning">
            {rebuild?.done ?? "Saved; the running agent was built before it. Applies with the next deploy, or the next npm start here."}
            {rebuild !== null && rebuild.done === null ? (
              <button type="button" className="ml-1.5 cursor-pointer underline underline-offset-2 hover:text-foreground" disabled={rebuild.busy} onClick={() => void rebuild.run()}>
                Rebuild now
              </button>
            ) : null}
          </span>
        ) : TIER_NOTE[setting.tier] === null ? null : (
          <span className="text-xs text-faint">{TIER_NOTE[setting.tier]}</span>
        )}
        <span className="flex items-center gap-2">
          <Source setting={setting} />
          {setting.source === "setting" && setting.editable ? (
            <button type="button" className="inline-flex cursor-pointer items-center gap-1 text-xs text-faint hover:text-foreground" disabled={busy} onClick={() => void onSave(null)}>
              <RotateCcwIcon className="size-3" /> Reset
            </button>
          ) : null}
        </span>
      </div>
      <div className="flex flex-none items-center sm:w-[260px] sm:justify-end">
        <Control setting={setting} disabled={disabled} onSave={onSave} />
      </div>
    </div>
  );
}

function Control({ setting, disabled, onSave }: { setting: Setting; disabled: boolean; onSave: (value: unknown) => Promise<boolean> }): ReactNode {
  const kind = setting.kind;
  if (kind.type === "switch") {
    const on = /^(1|true|on|yes)$/i.test(setting.value ?? "") || (setting.value === null && /^on$/i.test(setting.fallback));
    return <Switch checked={on} disabled={disabled} aria-label={setting.label} onCheckedChange={(next) => void onSave(next)} />;
  }
  if (kind.type === "choice") {
    return (
      <Select items={kind.options} value={setting.value ?? ""} disabled={disabled} onValueChange={(next) => next !== null && void onSave(next)}>
        <SelectTrigger className="w-full bg-secondary text-sm dark:bg-secondary sm:w-[200px]" aria-label={setting.label}>
          <SelectValue placeholder={setting.fallback} />
        </SelectTrigger>
        <SelectContent>
          {kind.options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  }
  if (kind.type === "secret") return <SecretControl setting={setting} disabled={disabled} onSave={onSave} />;
  return <TextControl setting={setting} disabled={disabled} onSave={onSave} />;
}

/** A text or number field that saves on Enter or with its button, once changed. */
function TextControl({ setting, disabled, onSave }: { setting: Setting; disabled: boolean; onSave: (value: unknown) => Promise<boolean> }) {
  const [draft, setDraft] = useState(setting.value ?? "");
  useEffect(() => setDraft(setting.value ?? ""), [setting.value]);
  const kind = setting.kind;
  const dirty = draft.trim() !== (setting.value ?? "");
  const placeholder = kind.type === "text" || kind.type === "list" ? kind.placeholder : undefined;
  return (
    <form
      className="flex w-full items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (dirty) void onSave(draft.trim() === "" ? null : kind.type === "number" ? Number(draft) : draft);
      }}
    >
      <Input
        className="h-8 min-w-0 flex-1 bg-secondary text-sm dark:bg-secondary"
        value={draft}
        disabled={disabled}
        aria-label={setting.label}
        inputMode={kind.type === "number" ? "decimal" : undefined}
        placeholder={placeholder ?? setting.fallback}
        onChange={(event) => setDraft(event.target.value)}
      />
      {kind.type === "number" && kind.unit ? <span className="flex-none text-xs text-faint">{kind.unit}</span> : null}
      {dirty ? (
        <Button type="submit" disabled={disabled}>
          Save
        </Button>
      ) : null}
    </form>
  );
}

/** A secret: never shown; set, replace, or remove. */
function SecretControl({ setting, disabled, onSave }: { setting: Setting; disabled: boolean; onSave: (value: unknown) => Promise<boolean> }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  if (!editing) {
    return (
      <span className="flex items-center gap-2">
        <span className="text-sm text-muted-foreground">{setting.isSet ? (setting.source === "env" ? "Set in .env" : "Set") : "Not set"}</span>
        <Button variant="secondary" disabled={disabled} onClick={() => setEditing(true)}>
          {setting.isSet ? "Replace" : "Set"}
        </Button>
        {setting.source === "setting" ? (
          <Button variant="ghost" disabled={disabled} onClick={() => void onSave(null)}>
            Remove
          </Button>
        ) : null}
      </span>
    );
  }
  return (
    <form
      className="flex w-full items-center gap-2"
      onSubmit={async (event) => {
        event.preventDefault();
        if (draft.trim() === "") return;
        if (await onSave(draft.trim())) {
          setDraft("");
          setEditing(false);
        }
      }}
    >
      <Input className="h-8 min-w-0 flex-1 bg-secondary text-sm dark:bg-secondary" type="password" autoComplete="off" autoFocus value={draft} aria-label={setting.label} placeholder="Stored sealed; never shown again" onChange={(event) => setDraft(event.target.value)} />
      <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
        Cancel
      </Button>
      <Button type="submit" disabled={disabled || draft.trim() === ""}>
        Save
      </Button>
    </form>
  );
}
