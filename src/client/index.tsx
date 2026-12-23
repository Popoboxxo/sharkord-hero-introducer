/**
 * Native Sharkord v0.0.22 client entry — sharkord-hero-introducer.
 *
 * Exports `components` for all slots, bound to the hero:* server actions.
 * Uses the shared Sharkord Plugin UI-Kit (teal brand) for a uniform look & feel.
 */

import { useEffect, useState } from "react";
import type { CSSProperties } from "react";
import { Badge, Card, IconButton, Panel, List, StatusDot, Button, tokens } from "../ui/kit";
import { callAction } from "../ui/kit/store";
import { filterIntroFiles } from "./filter";

const ICON = "🧑‍🎤";

type HeroState = { introCount: number; activeChannels: number; knownUsers: number };
const EMPTY: HeroState = { introCount: 0, activeChannels: 0, knownUsers: 0 };

function useHero(pollMs = 6000): HeroState {
  const [state, setState] = useState<HeroState>(EMPTY);
  useEffect(() => {
    const refresh = () => void callAction<HeroState>("hero:state").then((s) => s && setState({ ...EMPTY, ...s }));
    refresh();
    const id = setInterval(refresh, pollMs);
    return () => clearInterval(id);
  }, [pollMs]);
  return state;
}

/** TOPBAR_RIGHT — hero status. */
function HeroBadge() {
  const s = useHero();
  return (
    <Badge icon={ICON} tone={s.introCount > 0 ? "accent" : "muted"}>
      {s.introCount} intro{s.introCount === 1 ? "" : "s"}
    </Badge>
  );
}

/*
 * Deliberately no CONNECT_SCREEN component: the login page belongs to the host.
 * A plugin must never render anything before authentication.
 */

/** HOME_SCREEN — intro overview. */
function IntroCard() {
  const s = useHero();
  return (
    <Card title="Hero Introducer" icon={ICON}>
      <div style={{ display: "flex", alignItems: "center", gap: tokens.gap, fontSize: tokens.fontMd }}>
        <StatusDot color={tokens.accent} pulse={s.activeChannels > 0} />
        <strong>{s.introCount}</strong> {s.introCount === 1 ? "intro" : "intros"} loaded · {s.knownUsers} known users
      </div>
      <p style={{ margin: "6px 0 0 0", fontSize: tokens.fontSm, color: tokens.textMuted }}>
        Personal audio intros play when users join voice channels.
      </p>
    </Card>
  );
}

/** CHAT_ACTIONS — manage own intro. */
function ManageIntroButton() {
  return <IconButton icon={ICON} title="Manage your intro (/hero-set-me, /hero-search-music)" onClick={() => {}} />;
}

// ---------------------------------------------------------------------------
// Self-service: set / remove your own intro from the "Intros" page
// ---------------------------------------------------------------------------

type FilesResult = { files: string[] };
type MeResult = { fileName: string | null };
type UploadResult =
  | { ok: true; fileName: string; bytes: number; assignedTo: string | null; files: string[] }
  | { ok: false; error: string };
type SetMeResult = { ok: true; fileName: string } | { ok: false; error: string };
type RemoveMeResult = { ok: true } | { ok: false; error: string };

const STORE_MISSING =
  "Plugin-Schnittstelle nicht verfügbar. Bitte die Seite im Sharkord-Client öffnen und neu laden.";

const selectStyle: CSSProperties = {
  flex: "1 1 200px",
  minWidth: "160px",
  padding: "6px 8px",
  borderRadius: tokens.radiusButton,
  border: `1px solid ${tokens.border}`,
  backgroundColor: tokens.surfaceRaised,
  color: tokens.text,
  fontSize: tokens.fontMd,
};

function MyIntroCard() {
  const [files, setFiles] = useState<string[]>([]);
  const [current, setCurrent] = useState<string | null>(null);
  const [selected, setSelected] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [uploadFailed, setUploadFailed] = useState(false);
  const visibleFiles = filterIntroFiles(files, filter);

  /**
   * Upload from the file picker.
   *
   * Until now the UI had no upload at all - the only way in was a chat
   * attachment, so even an admin saw no way to add a song. The file goes to the
   * server as base64 (the plugin action channel has no multipart), which caps
   * the practical size - the server rejects anything over 8 MB (F-HERO-11).
   */
  const upload = async (file: File) => {
    setUploadFailed(false);
    setUploadNotice(null);
    if (!file.name.toLowerCase().endsWith(".mp3")) {
      setUploadFailed(true);
      setUploadNotice(`„${file.name}“ ist kein .mp3 — bitte eine MP3-Datei wählen.`);
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setUploadFailed(true);
      setUploadNotice(`Datei ist ${(file.size / 1024 / 1024).toFixed(1)} MB — erlaubt sind 8 MB.`);
      return;
    }
    setBusy(true);
    const dataBase64 = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ""));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    }).catch(() => "");
    if (!dataBase64) {
      setBusy(false);
      setUploadFailed(true);
      setUploadNotice("Datei konnte nicht gelesen werden.");
      return;
    }
    const res = await callAction<UploadResult>("hero:upload", { fileName: file.name, dataBase64 });
    setBusy(false);
    if (!res) {
      setUploadFailed(true);
      setUploadNotice(STORE_MISSING);
      return;
    }
    if (!res.ok) {
      setUploadFailed(true);
      setUploadNotice(res.error);
      return;
    }
    setFiles(res.files);
    setSelected(res.fileName);
    setCurrent(res.fileName);
    setUploadFailed(false);
    setUploadNotice(
      `„${res.fileName}" hochgeladen (${Math.round(res.bytes / 1024)} KB)` +
        (res.assignedTo ? ` und ${res.assignedTo} zugewiesen.` : "."),
    );
  };

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [filesRes, meRes] = await Promise.all([
        callAction<FilesResult>("hero:files"),
        callAction<MeResult>("hero:me"),
      ]);
      if (cancelled) return;
      if (!filesRes || !meRes) {
        setError(STORE_MISSING);
        setLoading(false);
        return;
      }
      setFiles(filesRes.files);
      setCurrent(meRes.fileName);
      setSelected(meRes.fileName ?? filesRes.files[0] ?? "");
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const save = async () => {
    if (!selected) {
      setError("Bitte zuerst einen Sound auswählen.");
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    const res = await callAction<SetMeResult>("hero:set-me", { fileName: selected });
    setBusy(false);
    if (!res) {
      setError(STORE_MISSING);
      return;
    }
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setCurrent(res.fileName);
    setNotice(`Gespeichert: ${res.fileName}`);
  };

  const remove = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    const res = await callAction<RemoveMeResult>("hero:remove-me");
    setBusy(false);
    if (!res) {
      setError(STORE_MISSING);
      return;
    }
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setCurrent(null);
    setNotice("Intro entfernt.");
  };

  return (
    <Card title="Mein Intro" icon={ICON}>
      {loading ? (
        <div style={{ fontSize: tokens.fontMd, color: tokens.textMuted }}>Lade verfügbare Sounds…</div>
      ) : (
        <>
          <div style={{ fontSize: tokens.fontMd, marginBottom: "10px" }}>
            Aktueller Sound:{" "}
            <strong style={{ color: current ? tokens.accent : tokens.textMuted }}>
              {current ?? "Kein Intro gesetzt"}
            </strong>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: tokens.gap, flexWrap: "wrap", marginBottom: "10px" }}>
            <input
              type="file"
              accept=".mp3,.mpeg,audio/mpeg"
              aria-label="Intro-Datei hochladen"
              disabled={busy}
              onChange={(e) => {
                const f = e.currentTarget.files?.[0];
                if (f) void upload(f);
                e.currentTarget.value = "";
              }}
              style={{ fontSize: tokens.fontSm, color: tokens.textMuted }}
            />
            <span style={{ fontSize: tokens.fontSm, color: tokens.textMuted }}>max. 8 MB, .mp3</span>
            {uploadNotice && (
              <span style={{ fontSize: tokens.fontSm, color: uploadFailed ? tokens.danger : tokens.accent }}>
                {uploadNotice}
              </span>
            )}
          </div>

          {files.length === 0 ? (
            <div style={{ fontSize: tokens.fontSm, color: tokens.textMuted }}>
              Keine Sounds im Musik-Verzeichnis gefunden. Lade zuerst eine Audiodatei über{" "}
              <code>/hero-search-music</code> hoch.
            </div>
          ) : (
            <div style={{ display: "flex", alignItems: "center", gap: tokens.gap, flexWrap: "wrap" }}>
              <input
                type="text"
                value={filter}
                onChange={(e) => setFilter(e.currentTarget.value)}
                placeholder="Dateiname filtern…"
                aria-label="Intro-Dateien filtern"
                style={{ ...selectStyle, minWidth: "160px" }}
              />
              <select
                aria-label="Intro-Sound"
                title={visibleFiles.length === 0 ? "Kein Treffer für den Filter" : "Ausgewählter Intro-Sound"}
                value={visibleFiles.includes(selected) ? selected : ""}
                disabled={busy || visibleFiles.length === 0}
                onChange={(e) => setSelected(e.currentTarget.value)}
                style={selectStyle}
              >
                {visibleFiles.length === 0 ? (
                  <option value="">Keine Treffer</option>
                ) : (
                  visibleFiles.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))
                )}
              </select>
              <Button onClick={() => void save()} disabled={busy || !selected} title={!selected ? "Bitte zuerst einen Sound auswählen" : "Intro speichern"} ariaLabel={selected ? "Intro speichern" : "Speichern (kein Sound ausgewählt)"}>
                {busy ? "Speichern…" : "Speichern"}
              </Button>
              <Button variant="danger" onClick={() => void remove()} disabled={busy || current === null} title={current === null ? "Kein Intro gesetzt" : "Intro entfernen"} ariaLabel={current === null ? "Intro entfernen (kein Intro gesetzt)" : "Intro entfernen"}>
                Entfernen
              </Button>
            </div>
          )}
        </>
      )}

      {error != null && (
        <div style={{ marginTop: "8px", fontSize: tokens.fontSm, color: tokens.danger }}>Fehler: {error}</div>
      )}
      {notice != null && (
        <div style={{ marginTop: "8px", fontSize: tokens.fontSm, color: tokens.success }}>{notice}</div>
      )}
    </Card>
  );
}

/** pages:hero "Intros" — your own intro first, then the shared status. */
function HeroPanel() {
  const s = useHero(4000);
  return (
    <Panel title="Hero Introducer" icon={ICON}>
      <MyIntroCard />
      <Card title="Status">
        <List
          items={[
            <span>Intros loaded: <strong>{s.introCount}</strong></span>,
            <span>Active voice channels: <strong>{s.activeChannels}</strong></span>,
            <span>Known users: <strong>{s.knownUsers}</strong></span>,
          ]}
        />
      </Card>
      <Card title="Commands">
        <List
          items={[
            <span><code>/hero-set-me &lt;datei&gt;</code> — set or replace your personal intro</span>,
            <span><code>/hero-search-music</code> — find intro music</span>,
            <span><code>/hero-diagnose</code> — troubleshoot playback</span>,
          ]}
        />
      </Card>
    </Panel>
  );
}

export const components = {
  topbar_right: [HeroBadge],
  home_screen: [IntroCard],
  // chat_actions deliberately not registered (PLUGIN-UI-RULES R7): the composer
  // action cluster is shrink-0 in the host, so every plugin button there squeezes
  // the input. Intro management lives in the Hero panel and the home card.
  //
  // full_screen deliberately not registered (PLUGIN-UI-RULES R8): FULL_SCREEN is
  // exclusive, one plugin per installation owns it (currently vid-with-friends).
  // The intros panel is a page instead - see `pages` below.
};

// pages are the host's shape for a plugin's own area (parsePluginPages,
// packages/shared/src/plugins/components.ts: { id, label, component, icon? }).
// Same access to the intros as the home card, but as a full view of its own.
export const pages = [{ id: "hero", label: "Hero Introducer", icon: "🎧", component: HeroPanel }];
