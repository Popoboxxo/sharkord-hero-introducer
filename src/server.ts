import type { PluginContext, UnloadPluginContext } from "@sharkord/plugin-sdk";
import { initializePluginState } from "./services/init";
import { registerVoiceEvents } from "./handlers/voice-events";
import { registerUserEvents } from "./handlers/user-events";
import { registerHeroPlaybackCommands } from "./commands/hero-playback";
import { registerHeroManagementCommands } from "./commands/hero-management";
import { registerHeroRoleIntroCommands } from "./commands/hero-role-intro";
import { registerHeroUserCommands } from "./commands/hero-user";
import { registerHeroSearchMusicCommand } from "./commands/hero-search-music";
import { registerHeroDiagnoseCommand } from "./commands/hero-diagnose";
import { registerHeroDebugCommand } from "./commands/hero-debug";
import { registerHeroVolumeCommand } from "./commands/hero-volume";
import { registerHeroInstallDepsCommand } from "./commands/hero-install-deps";
import { registerHeroSelfServiceActions } from "./actions/hero-self-service";
import { readJsonFile } from "./utils/json-io";
import type { MusicMap } from "./types";

// Runs BEFORE onLoad when the installed version differs from the last one
// that ran. Defined next to the data layout it migrates.
export { onUpgrade } from "./services/init";

export async function onLoad(ctx: PluginContext) {
  ctx.log("Hero Introducer loaded");
  const state = await initializePluginState(ctx);
  registerVoiceEvents(state);
  registerUserEvents(state);
  registerHeroPlaybackCommands(state);
  registerHeroManagementCommands(state);
  registerHeroRoleIntroCommands(state);
  registerHeroUserCommands(state);
  registerHeroSearchMusicCommand(state);
  registerHeroDiagnoseCommand(state);
  registerHeroDebugCommand(state);
  registerHeroVolumeCommand(state);
  registerHeroInstallDepsCommand(state);

  // Server action consumed by the client UI (status badge / admin panel).
  ctx.actions.register({
    name: "hero:state",
    description: "Return Hero Introducer status (intro count, active channels).",
    async executes() {
      const map = await readJsonFile<MusicMap>(state.musicMapFile, {});
      return {
        introCount: Object.keys(map).length,
        activeChannels: state.activeChannels.size,
        knownUsers: state.userNameCache.size,
      };
    },
  });

  // Self-service actions for the "Intros" page: pick/set/remove your own sound.
  registerHeroSelfServiceActions(state);

  ctx.ui.enable();
  ctx.log("Hero Introducer ready");
}

export function onUnload(ctx: UnloadPluginContext) {
  ctx.log("Hero Introducer unloaded");
}
