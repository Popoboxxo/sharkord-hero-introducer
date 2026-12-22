import type { TInvokerContext } from "@sharkord/plugin-sdk";
import type { PluginState } from "../types";

const MANAGE_PLUGINS = "MANAGE_PLUGINS" as import("@sharkord/plugin-sdk").Permission;

export function registerHeroDebugCommand(state: PluginState): void {
  const { ctx, debugLog } = state;

  // No contract generic: without one, args are `unknown` and must be narrowed.
  ctx.commands.register({
    name: "hero-dump-context",
    requires: MANAGE_PLUGINS,
    description: "(Debug) Dump the invoker context and args to the log.",
    args: [
      { name: "testArg", type: "string", description: "A test argument to see how args are passed.", required: false, sensitive: false },
    ],
    async executes(invokerCtx: TInvokerContext, args: unknown) {
      debugLog(`/hero-dump-context called`);
      const params: unknown[] = [invokerCtx, args];
      const dump = params.map((p, i) => `param[${i}]: ${JSON.stringify(p, null, 2)}`).join("\n\n");
      ctx.log(`[DEBUG] Command params (${params.length} total):\n${dump}`);
      return `Context dump:\n\`\`\`json\n${dump}\n\`\`\``;
    },
  });
}
