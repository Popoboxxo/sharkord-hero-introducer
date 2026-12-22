import type { TInvokerContext } from "@sharkord/plugin-sdk";
import type { PluginState } from "../types";
import { resolveAudioFile } from "../services/audio-resolution";
import { readJsonFile, writeJsonFile } from "../utils/json-io";

const MANAGE_PLUGINS = "MANAGE_PLUGINS" as import("@sharkord/plugin-sdk").Permission;

/**
 * Gruppen-Intro: ein Intro je Rolle. Greift für jedes Mitglied, das kein
 * eigenes Intro hat (Reihenfolge der Rollen des Nutzers).
 */
export function registerHeroRoleIntroCommands(state: PluginState): void {
  const { ctx, roleMapFile, musicDir, debugLog } = state;

  ctx.commands.register({
    name: "hero-set-role",
    ephemeral: true,
    requires: MANAGE_PLUGINS,
    description: "Assign a group (role) intro. Usage: /hero-set-role <roleId>[,<roleId>] <audioFileName>",
    args: [
      { name: "roleIds", type: "string", description: "Role id(s), comma separated.", required: true, sensitive: false },
      { name: "audioFileName", type: "string", description: "Audio file name (with or without extension).", required: true, sensitive: false },
    ],
    async executes(_invokerCtx: TInvokerContext, rawArgs: unknown) {
      const { roleIds, audioFileName } = rawArgs as { roleIds?: string; audioFileName?: string };
      const ids = String(roleIds ?? "").split(",").map((s) => s.trim()).filter((s) => /^\d+$/.test(s));
      if (ids.length === 0 || !audioFileName) {
        return "Usage: /hero-set-role <roleId>[,<roleId>] <audioFileName>";
      }
      const resolved = await resolveAudioFile(musicDir, audioFileName);
      if (!resolved.ok) return resolved.message;
      const roleMap = await readJsonFile<Record<string, string>>(roleMapFile, {});
      for (const id of ids) roleMap[id] = resolved.fileName;
      await writeJsonFile(roleMapFile, roleMap);
      debugLog(`/hero-set-role — roleIds=${ids.join(",")}, file=${resolved.fileName}`);
      return `Group intro set for role(s) ${ids.join(", ")}: ${resolved.fileName}`;
    },
  });

  ctx.commands.register({
    name: "hero-remove-role",
    ephemeral: true,
    requires: MANAGE_PLUGINS,
    description: "Remove a group (role) intro. Usage: /hero-remove-role <roleId>[,<roleId>]",
    args: [
      { name: "roleIds", type: "string", description: "Role id(s), comma separated.", required: true, sensitive: false },
    ],
    async executes(_invokerCtx: TInvokerContext, rawArgs: unknown) {
      const { roleIds } = rawArgs as { roleIds?: string };
      const ids = String(roleIds ?? "").split(",").map((s) => s.trim()).filter((s) => /^\d+$/.test(s));
      if (ids.length === 0) return "Usage: /hero-remove-role <roleId>[,<roleId>]";
      const roleMap = await readJsonFile<Record<string, string>>(roleMapFile, {});
      const removed = ids.filter((id) => delete roleMap[id]);
      if (removed.length === 0) return `No group intro set for role(s) ${ids.join(", ")}.`;
      await writeJsonFile(roleMapFile, roleMap);
      return `Group intro removed for role(s) ${removed.join(", ")}.`;
    },
  });

  ctx.commands.register({
    name: "hero-list-roles",
    ephemeral: true,
    requires: MANAGE_PLUGINS,
    description: "List all group (role) intro mappings.",
    args: [],
    async executes() {
      const roleMap = await readJsonFile<Record<string, string>>(roleMapFile, {});
      const entries = Object.entries(roleMap).sort(([a], [b]) => Number(a) - Number(b));
      if (entries.length === 0) return "No group intros configured. Use /hero-set-role <roleId> <audioFileName>.";
      return entries.map(([roleId, file]) => `role ${roleId} → ${file}`).join("\n");
    },
  });
}
