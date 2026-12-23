import type { TInvokerContext, TFile } from "@sharkord/plugin-sdk";
import { ADMIN_ONLY_MESSAGE, isPluginAdmin } from "../utils/permissions";
import type { PluginState } from "../types";
import path from "path";
import fs from "fs/promises";

const MANAGE_PLUGINS = "MANAGE_PLUGINS" as import("@sharkord/plugin-sdk").Permission;

const PAGE_LIMIT = 100;

/**
 * Decision (2026-12-23): chat attachments are found through the SDK 2 APIs
 * (`ctx.channels.list()`, `ctx.messages.list({ channelId })`,
 * `ctx.files.getPath(fileId)`) instead of reading the host's `db.sqlite` /
 * `public/` from next to the plugin folder. The host tree is not a
 * persistence location (updates rewrite the plugin folder and the
 * `<plugin>/../..` layout is an assumption about the host install tree).
 * Files are copied into the plugin's own `musicDir` (under `dataPath`),
 * which is the supported persistence location.
 */
export function isAudioFile(file: Pick<TFile, "mimeType" | "extension">): boolean {
  const mime = (file.mimeType ?? "").toLowerCase();
  const ext = (file.extension ?? "").toLowerCase();
  return mime === "audio/mpeg" || mime === "audio/mp3" || ["mp3", "mpeg", ".mp3", ".mpeg"].includes(ext);
}

export function registerHeroSearchMusicCommand(state: PluginState): void {
  const { ctx, musicDir, debugLog } = state;

  ctx.commands.register({
    name: "hero-search-music",
    ephemeral: true,
    requires: MANAGE_PLUGINS,
    description: "Search chat attachments for audio files and add them to the music library.",
    args: [],
    async executes(invokerCtx: TInvokerContext) {
      if (!(await isPluginAdmin(ctx, invokerCtx.userId))) return ADMIN_ONLY_MESSAGE;
      debugLog(`/hero-search-music called by userId=${invokerCtx.userId}`);

      let channels: Array<{ id: number; type: string }>;
      try {
        channels = await ctx.channels.list() as Array<{ id: number; type: string }>;
      } catch (err) {
        const errorMsg = `Failed to list channels: ${String(err)}`;
        ctx.error(`/hero-search-music: ${errorMsg}`);
        return errorMsg;
      }

      const seenIds = new Set<number>();
      const found: TFile[] = [];
      for (const channel of channels.filter((c) => c.type === "TEXT")) {
        let before: number | undefined;
        while (true) {
          let messages: Array<{ id: number; files?: TFile[] }>;
          try {
            messages = await ctx.messages.list({ channelId: channel.id, limit: PAGE_LIMIT, before }) as Array<{ id: number; files?: TFile[] }>;
          } catch (err) {
            ctx.error(`/hero-search-music: messages.list failed for channel ${channel.id}: ${String(err)}`);
            break;
          }
          if (messages.length === 0) break;
          for (const message of messages) {
            for (const file of message.files ?? []) {
              if (seenIds.has(file.id)) continue;
              if (!isAudioFile(file)) continue;
              seenIds.add(file.id);
              found.push(file);
            }
          }
          if (messages.length < PAGE_LIMIT) break;
          before = messages[messages.length - 1].id;
        }
      }

      debugLog(`hero-search-music: found ${found.length} audio file(s) across ${channels.length} channel(s)`);

      let copied = 0;
      let skipped = 0;
      const copiedFiles: string[] = [];
      const skippedFiles: string[] = [];

      for (const file of found) {
        const destName = (file.originalName && file.originalName.trim().length > 0)
          ? file.originalName.trim()
          : file.name;
        const destPath = path.join(musicDir, destName);

        try {
          await fs.access(destPath);
          debugLog(`hero-search-music: skipping "${destName}" (already exists in music dir)`);
          skipped++;
          skippedFiles.push(destName);
          continue;
        } catch {
          // proceed
        }

        const srcPath = await ctx.files.getPath(file.id).catch(() => undefined);
        if (!srcPath) {
          ctx.log(`[WARN] hero-search-music: no path for file id ${file.id}, skipping`);
          skipped++;
          skippedFiles.push(`${destName} (source missing: ${file.name})`);
          continue;
        }
        const srcFile = Bun.file(srcPath);
        if (!(await srcFile.exists())) {
          ctx.log(`[WARN] hero-search-music: source file not found, skipping — "${srcPath}"`);
          skipped++;
          skippedFiles.push(`${destName} (source missing: ${file.name})`);
          continue;
        }
        try {
          await Bun.write(destPath, srcFile);
          debugLog(`hero-search-music: copied "${file.name}" → "${destName}"`);
          copied++;
          copiedFiles.push(destName);
        } catch (err) {
          ctx.error(`hero-search-music: failed to copy "${file.name}" → "${destName}": ${String(err)}`);
          skipped++;
          skippedFiles.push(`${destName} (copy error: ${String(err)})`);
        }
      }

      const lines: string[] = [
        "Search complete.",
        `Found: ${found.length} audio file(s) in chat attachments`,
        `Copied: ${copied}`,
        `Skipped (already exists): ${skipped}`,
      ];
      if (copiedFiles.length > 0) {
        lines.push("", "Copied files:");
        for (const f of copiedFiles) lines.push(`  + ${f}`);
      }
      if (skippedFiles.length > 0) {
        lines.push("", "Skipped files:");
        for (const f of skippedFiles) lines.push(`  - ${f}`);
      }
      const result = lines.join("\n");
      debugLog(`hero-search-music: done — ${result}`);
      return result;
    },
  });
}
