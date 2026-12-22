import fs from "fs/promises";
import { ffmpegBuildForHost, isInstallArmed, installFfmpeg, probeFfmpeg, resolveFfmpegBin } from "./ffmpeg-install";
import path from "path";
import type { PluginContext, TUpgradeInfo, UpgradePluginContext } from "@sharkord/plugin-sdk";
import type { PluginState, HeroSettings } from "../types";
import { readJsonFile } from "../utils/json-io";

/**
 * Folders that used to live in the plugin installation folder (SDK 1) and are
 * now persisted under ctx.dataPath (SDK 2: the plugin folder is rewritten on
 * every update).
 */
const PERSISTED_FOLDERS = ["data", "music", "bin"] as const;

async function pathExists(target: string): Promise<boolean> {
  return fs.access(target).then(() => true).catch(() => false);
}

/**
 * Recursively copies `sourceDir` into `targetDir` without overwriting anything
 * that already exists. Idempotent: a second run copies only what is missing.
 */
async function copyMissing(
  sourceDir: string,
  targetDir: string,
): Promise<{ copied: number; skipped: number }> {
  const entries = await fs.readdir(sourceDir, { withFileTypes: true });
  await fs.mkdir(targetDir, { recursive: true });

  let copied = 0;
  let skipped = 0;

  for (const entry of entries) {
    const source = path.join(sourceDir, entry.name);
    const target = path.join(targetDir, entry.name);

    if (entry.isDirectory()) {
      const nested = await copyMissing(source, target);
      copied += nested.copied;
      skipped += nested.skipped;
      continue;
    }

    if (!entry.isFile()) {
      // Symlinks and special files are not migrated automatically.
      skipped++;
      continue;
    }

    if (await pathExists(target)) {
      skipped++;
      continue;
    }

    await fs.copyFile(source, target);
    copied++;
  }

  return { copied, skipped };
}

/**
 * Runs BEFORE onLoad when the installed version differs from the last one that
 * ran. Copies the old SDK-1 persistence folders into ctx.dataPath.
 *
 * Throwing stops the load and leaves the recorded version untouched, so the
 * migration is retried on the next start instead of starting half-migrated.
 */
export async function onUpgrade(
  ctx: UpgradePluginContext,
  info: TUpgradeInfo,
): Promise<void> {
  ctx.logger.log(
    `⬆️ sharkord-hero-introducer: upgrade ${info.previousVersion} -> ${info.version}`,
  );

  // The plugin installation folder is the SOURCE here, and that is correct:
  // it is the old SDK-1 location, which the update is about to delete and
  // rewrite. This is the last chance to read it; nothing is ever written there.
  const { path: legacyRoot } = ctx;

  for (const folder of PERSISTED_FOLDERS) {
    const source = path.join(legacyRoot, folder);
    const target = path.join(ctx.dataPath, folder);

    if (!(await pathExists(source))) {
      ctx.logger.log(`[onUpgrade] ${folder}: nothing to migrate (${source} missing)`);
      continue;
    }

    try {
      const { copied, skipped } = await copyMissing(source, target);
      ctx.logger.log(
        `[onUpgrade] ${folder}: ${copied} copied, ${skipped} skipped -> ${target}`,
      );
    } catch (err) {
      throw new Error(
        `[onUpgrade] migration of "${folder}" failed (${source} -> ${target}): ${String(err)}`,
      );
    }
  }
}

export async function initializePluginState(ctx: PluginContext): Promise<PluginState> {
  const dataDir = path.join(ctx.dataPath, "data");
  const musicDir = path.join(ctx.dataPath, "music");
  const musicMapFile = path.join(dataDir, "music-map.json");
  const dailyGreetsFile = path.join(dataDir, "daily-greets.json");
  const roleMapFile = path.join(dataDir, "role-intros.json");
  const userCacheFile = path.join(dataDir, "user-cache.json");

  await fs.mkdir(dataDir, { recursive: true });
  await fs.mkdir(musicDir, { recursive: true });

  let ffmpegCmd = "ffmpeg";

  const settings = (await ctx.settings.register([
    {
      key: "oncePerDay",
      name: "Greet only once per day",
      description: "When enabled each user is greeted at most once per calendar day.",
      type: "boolean",
      defaultValue: true,
    },
    {
      key: "leadInMs",
      name: "Lead-in before playback (ms)",
      description: "Delay between creating the intro stream and starting ffmpeg, so listeners can attach a consumer first.",
      type: "number",
      defaultValue: 2500,
    },
    {
      key: "fastStart",
      name: "Fast intro start (low-latency)",
      description: "On: no probe buffer and the low-delay opus profile, so the intro starts sooner. Off: previous behaviour (full probe, audio profile) - keep it if a client struggles with low-delay.",
      type: "boolean",
      defaultValue: true,
    },
    {
      key: "debug",
      name: "Debug mode",
      description: "When enabled, detailed debug information is logged.",
      type: "boolean",
      defaultValue: false,
    },
    {
      key: "volume",
      name: "Playback volume",
      description: "Volume for intro music playback (0–100%). Applied server-side via ffmpeg.",
      type: "number",
      defaultValue: 25,
    },
    {
      key: "ffmpegPath",
      name: "ffmpeg binary",
      description: "Optional fixed ffmpeg path. Empty = automatic: plugin bin/ffmpeg, then PATH.",
      type: "string",
      defaultValue: "",
    },
    {
      key: "dependencyInstall",
      name: "Dependencies installieren (Freigabe)",
      description:
        'Sicherheitsfreigabe fuer /hero-install-deps: exakt "install" eintragen und den Befehl als Admin ausfuehren. Das Plugin laedt ffmpeg/ffprobe von der unten hinterlegten URL, prueft HTTPS, SHA-256 und den Testlauf (-version) und legt sie im Plugin-Datenordner unter bin/ ab. Nach Erfolg wird dieses Feld automatisch geleert.',
      type: "string",
      defaultValue: "",
    },
    {
      key: "ffmpegDownloadUrl",
      name: "ffmpeg Download-URL (empfohlen)",
      description: "Pinned ffmpeg/ffprobe download URL, pre-filled for the server platform.",
      type: "string",
      defaultValue: ffmpegBuildForHost()?.url ?? "",
    },
    {
      key: "ffmpegDownloadSha256",
      name: "ffmpeg SHA-256",
      description: "Expected SHA-256 of the download; nothing is written on mismatch.",
      type: "string",
      defaultValue: ffmpegBuildForHost()?.sha256 ?? "",
    },
    {
      key: "ffmpegTimeoutMin",
      name: "Download-Timeout (Minuten)",
      description: "Maximales Warten pro Download in /hero-install-deps; Werte ausserhalb 1-60 fallen auf 10 zurueck.",
      type: "number",
      defaultValue: 10,
    },
  ] as const));

  ffmpegCmd = resolveFfmpegBin(settings.get("ffmpegPath"), ctx.dataPath);

  // The settings object is structurally compatible with HeroSettings (the
  // narrow get/set overloads above); TypeScript cannot prove overload
  // compatibility, so this is a single documented assertion instead of
  // `as unknown as` hiding the whole type.
  const heroSettings = settings as HeroSettings;

  const debugLog = (message: string): void => {
    if (heroSettings.get("debug")) {
      ctx.log(`[DEBUG] ${message}`);
    }
  };

  const userCacheData = await readJsonFile<Record<string, string>>(userCacheFile, {});
  const userNameCache = new Map<number, string>(
    Object.entries(userCacheData).map(([id, name]) => [Number(id), name]),
  );
  ctx.log(`User cache loaded: ${userNameCache.size} entries`);

  const state: PluginState = {
    ctx,
    settings: heroSettings,
    dataDir,
    musicDir,
    musicMapFile,
    dailyGreetsFile,
    roleMapFile,
    userCacheFile,
    ffmpegCmd,
    activeSessions: new Map(),
    activeChannels: new Set(),
    playbackQueues: new Map(),
    queueProcessing: new Set(),
    introInFlight: new Set(),
    userNameCache,
    debugLog,
  };

  // No usable ffmpeg: download only when the admin armed the gate, otherwise
  // point to /hero-install-deps (same schema as the other suite plugins).
  if (!probeFfmpeg(ffmpegCmd).ok) {
    if (isInstallArmed(settings.get("dependencyInstall"))) {
      const rawTimeout = Number(settings.get("ffmpegTimeoutMin") ?? 10);
      const timeoutMs = (Number.isFinite(rawTimeout) && rawTimeout >= 1 && rawTimeout <= 60 ? Math.floor(rawTimeout) : 10) * 60_000;
      void installFfmpeg({
        dataPath: ctx.dataPath,
        url: settings.get("ffmpegDownloadUrl"),
        sha256: settings.get("ffmpegDownloadSha256"),
        timeoutMs,
      }).then((result) => {
        if (result.ok) {
          state.ffmpegCmd = result.path;
          try {
            settings.set("dependencyInstall", "");
          } catch {
            // the admin can clear the gate by hand
          }
          ctx.log(`Hero Introducer: ffmpeg installed at ${result.path}`);
        } else {
          ctx.error(`Hero Introducer: ffmpeg install failed: ${result.message}`);
        }
      });
    } else {
      ctx.log(`Hero Introducer: ffmpeg fehlt; dependencyInstall auf "install" setzen und /hero-install-deps ausfuehren (oder ffmpeg nach ${path.join(ctx.dataPath, "bin")} legen).`);
    }
  }

  return state;
}
