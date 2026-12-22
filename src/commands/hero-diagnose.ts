import type { TInvokerContext } from "@sharkord/plugin-sdk";
import { ADMIN_ONLY_MESSAGE, isPluginAdmin } from "../utils/permissions";
import type { PluginState } from "../types";
import { runDiagnose } from "../services/diagnose";

const MANAGE_PLUGINS = "MANAGE_PLUGINS" as import("@sharkord/plugin-sdk").Permission;

export function registerHeroDiagnoseCommand(state: PluginState): void {
  const { ctx, debugLog } = state;

  ctx.commands.register({
    name: "hero-diagnose",
    ephemeral: true,
    requires: MANAGE_PLUGINS,
    description: "Run a full audio pipeline diagnostic to find where audio breaks.",
    args: [],
    async executes(invokerCtx: TInvokerContext) {
      if (!(await isPluginAdmin(ctx, invokerCtx.userId))) return ADMIN_ONLY_MESSAGE;
      const invokerUserId = invokerCtx.userId;
      debugLog(`/hero-diagnose called by userId=${invokerUserId}`);
      return runDiagnose(state, invokerCtx);
    },
  });
}
