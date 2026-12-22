import { describe, expect, it } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { registerHeroInstallDepsCommand, HERO_INSTALL_GATE_HELP } from "../../src/commands/hero-install-deps";
import type { PluginState } from "../../src/types";

type Registered = { name: string; requires?: string; ephemeral?: boolean; executes: (inv: { userId: number }) => Promise<unknown> };

function makeState(gate: string, can: boolean) {
  let cmd: Registered | undefined;
  const store = new Map<string, unknown>([
    ["dependencyInstall", gate],
    ["ffmpegDownloadUrl", "https://example.test/ffmpeg"],
    ["ffmpegDownloadSha256", "a".repeat(64)],
    ["ffmpegTimeoutMin", 10],
  ]);
  const state = {
    dataPath: mkdtempSync(join(tmpdir(), "hero-deps-")),
    ctx: {
      dataPath: mkdtempSync(join(tmpdir(), "hero-deps-")),
      commands: { register: (c: Registered) => { cmd = c; } },
      permissions: { userCan: async () => can },
      log: () => {},
      error: () => {},
    },
    settings: {
      get: (key: string) => store.get(key),
      set: (key: string, value: unknown) => { store.set(key, value); },
    },
  };
  registerHeroInstallDepsCommand(state as unknown as PluginState);
  return { cmd: () => cmd!, store };
}

describe("hero-install-deps", () => {
  it("registers with MANAGE_PLUGINS, ephemeral, and refuses until the gate is armed", async () => {
    const { cmd } = makeState("", true);
    const c = cmd();
    expect(c.name).toBe("hero-install-deps");
    expect(c.requires).toBe("MANAGE_PLUGINS");
    expect(c.ephemeral).toBe(true);
    expect(String(await c.executes({ userId: 1 }))).toBe(HERO_INSTALL_GATE_HELP);
  });

  it("denies non-admins even when the gate is armed", async () => {
    const { cmd, store } = makeState("install", false);
    expect(String(await cmd().executes({ userId: 2 }))).toBe("You do not have access to this command.");
    expect(store.get("dependencyInstall")).toBe("install");
  });
});
