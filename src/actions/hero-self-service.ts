/**
 * Self-service actions for the plugin UI (page "Intros").
 *
 * Users pick their own intro sound here instead of typing /hero-set-me in
 * chat. The mapping key stays the DisplayName, exactly like the chat commands
 * write it, so both entry points share one music-map.json.
 *
 * Identity: the host builds TInvokerContext for every action invocation
 * (apps/server/src/routers/plugins/execute-action.ts ->
 * helpers/get-invoker-ctx-from-trpc-ctx.ts, `userId: ctx.user.id`), so
 * `invoker.userId` is the authenticated caller and never client input. The
 * client does NOT send a userId.
 */

import fs from "fs/promises";
import type { TInvokerContext } from "@sharkord/plugin-sdk";
import type { MusicMap, PluginState } from "../types";
import { isSupportedAudioFile } from "../utils/helpers";
import { readJsonFile, writeJsonFile } from "../utils/json-io";

export type FilesResult = { files: string[] };
export type MeResult = { fileName: string | null };
export type SetMeResult = { ok: true; fileName: string } | { ok: false; error: string };
export type RemoveMeResult = { ok: true } | { ok: false; error: string };

/** File names the UI may assign: no separators, no traversal, no surprises. */
export const SAFE_FILE_NAME = /^[A-Za-z0-9._-]+$/;

/**
 * Every playable intro file in the music directory, alphabetically, bare
 * names only (no path). A missing/unreadable directory is an empty list, not
 * an error: the UI then says there is nothing to pick.
 */
export async function listAudioFiles(musicDir: string): Promise<string[]> {
  try {
    const entries = await fs.readdir(musicDir, { withFileTypes: true });
    return entries
      .filter((entry) => entry.isFile() && isSupportedAudioFile(entry.name))
      .map((entry) => entry.name)
      .sort((a, b) => a.localeCompare(b));
  } catch {
    return [];
  }
}

/**
 * Pure format check for a file name (no I/O). Existence is checked by the
 * caller against the real directory listing, so the stored name is always the
 * canonical one on disk.
 */
export function checkFileName(input: unknown): { ok: true; fileName: string } | { ok: false; error: string } {
  if (typeof input !== "string" || input.trim() === "") {
    return { ok: false, error: "Please choose an audio file." };
  }
  const fileName = input;
  if (fileName.includes("/") || fileName.includes("\\") || fileName.includes("..")) {
    return { ok: false, error: `Invalid file name "${fileName}": path components are not allowed.` };
  }
  if (!SAFE_FILE_NAME.test(fileName)) {
    return {
      ok: false,
      error: `Invalid file name "${fileName}": only letters, digits, dot, underscore and hyphen are allowed.`,
    };
  }
  if (!isSupportedAudioFile(fileName)) {
    return { ok: false, error: `Invalid file name "${fileName}": only .mp3 and .mpeg are supported.` };
  }
  return { ok: true, fileName };
}

/**
 * userId -> DisplayName. Primary source is the in-memory cache filled by the
 * user:joined handler (src/handlers/user-events.ts); user-cache.json is the
 * persisted fallback for users who joined before this plugin instance started.
 */
export async function resolveDisplayName(state: PluginState, userId: number): Promise<string | null> {
  const cached = state.userNameCache.get(userId);
  if (cached) return cached;

  const fromDisk = await readJsonFile<Record<string, string>>(state.userCacheFile, {});
  const name = fromDisk[String(userId)];
  if (!name) return null;
  // Warm the cache so the next call is a map hit.
  state.userNameCache.set(userId, name);
  return name;
}

const NO_USERNAME =
  "Could not determine your username. Please rejoin the server so your name is cached, then try again.";

export function registerHeroSelfServiceActions(state: PluginState): void {
  const { ctx, musicDir, musicMapFile, debugLog } = state;

  ctx.actions.register({
    name: "hero:files",
    description: "List the playable intro files (.mp3/.mpeg) in the music directory.",
    async executes() {
      return { files: await listAudioFiles(musicDir) } satisfies FilesResult;
    },
  });

  ctx.actions.register({
    name: "hero:me",
    description: "Return the intro file currently assigned to the caller.",
    async executes(invoker: TInvokerContext) {
      const displayName = await resolveDisplayName(state, invoker.userId);
      if (!displayName) return { fileName: null } satisfies MeResult;

      const musicMap = await readJsonFile<MusicMap>(musicMapFile, {});
      return { fileName: musicMap[displayName] ?? null } satisfies MeResult;
    },
  });

  ctx.actions.register({
    name: "hero:set-me",
    description: "Assign an intro file to the caller.",
    async executes(invoker: TInvokerContext, payload: unknown): Promise<SetMeResult> {
      const fileName = (payload as { fileName?: unknown } | undefined)?.fileName;
      const checked = checkFileName(fileName);
      if (!checked.ok) return checked;

      const available = await listAudioFiles(musicDir);
      const match = available.find((f) => f.toLowerCase() === checked.fileName.toLowerCase());
      if (!match) {
        return { ok: false, error: `File "${checked.fileName}" was not found in the music directory.` };
      }

      const displayName = await resolveDisplayName(state, invoker.userId);
      if (!displayName) return { ok: false, error: NO_USERNAME };

      const musicMap = await readJsonFile<MusicMap>(musicMapFile, {});
      musicMap[displayName] = match;
      await writeJsonFile(musicMapFile, musicMap);
      debugLog(`hero:set-me — "${displayName}" (userId=${invoker.userId}) -> ${match}`);
      return { ok: true, fileName: match };
    },
  });

  ctx.actions.register({
    name: "hero:remove-me",
    description: "Remove the caller's intro assignment.",
    async executes(invoker: TInvokerContext): Promise<RemoveMeResult> {
      const displayName = await resolveDisplayName(state, invoker.userId);
      if (!displayName) return { ok: false, error: NO_USERNAME };

      const musicMap = await readJsonFile<MusicMap>(musicMapFile, {});
      if (!(displayName in musicMap)) return { ok: true };

      delete musicMap[displayName];
      await writeJsonFile(musicMapFile, musicMap);
      debugLog(`hero:remove-me — removed intro for "${displayName}" (userId=${invoker.userId})`);
      return { ok: true };
    },
  });
}
