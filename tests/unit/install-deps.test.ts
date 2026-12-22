import { describe, expect, it } from "bun:test";
import { existsSync, mkdtempSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { registerHeroInstallDepsCommand, HERO_INSTALL_GATE_HELP } from "../../src/commands/hero-install-deps";
import { installFfmpeg } from "../../src/services/dependency-install";
import type { PluginState } from "../../src/types";

type Registered = { name: string; requires?: string; ephemeral?: boolean; executes: (inv: { userId: number }) => Promise<unknown> };

const SCRIPT = Buffer.from("#!/bin/sh\necho fake-ffmpeg 1.0\nexit 0\n");
const SCRIPT_SHA = createHash("sha256").update(SCRIPT).digest("hex");
const fakeFetch = (async () => new Response(SCRIPT as unknown as BodyInit)) as unknown as typeof fetch;

function makeState(gate: string, can: boolean) {
  let cmd: Registered | undefined;
  const store = new Map<string, unknown>([
    ["dependencyInstall", gate],
    ["ffmpegDownloadUrl", "https://example.test/ffmpeg"],
    ["ffmpegDownloadSha256", SCRIPT_SHA],
    ["ffmpegTimeoutMin", 10],
  ]);
  const state = {
    dataPath: mkdtempSync(join(tmpdir(), "hero-deps-")),
    ctx: {
      dataPath: mkdtempSync(join(tmpdir(), "hero-deps-")),
      commands: { register: (c: Registered) => { cmd = c; } },
      permissions: { userCan: async () => can },
      fetchImpl: fakeFetch,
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

describe("hero ffmpeg installer", () => {
  it("writes a verified raw binary into bin/ and rejects a bad checksum", async () => {
    const dir = mkdtempSync(join(tmpdir(), "hero-ff-"));
    const res = await installFfmpeg({ dataPath: dir, url: "https://example.test/ffmpeg", sha256: SCRIPT_SHA, fetchImpl: fakeFetch });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.path).toBe(join(dir, "bin", "ffmpeg"));
      expect(existsSync(res.path)).toBe(true);
    }
    const bad = await installFfmpeg({ dataPath: mkdtempSync(join(tmpdir(), "hero-ff2-")), url: "https://example.test/x", sha256: "0".repeat(64), fetchImpl: fakeFetch });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.message).toContain("checksum");
  });

  it("hero-install-deps installs with injected fetch and clears the gate", async () => {
    const { cmd, store } = makeState("install", true);
    const reply = String(await cmd().executes({ userId: 1 }));
    expect(reply).toContain("Dependencies installiert");
    expect(reply).toContain("ffmpeg: installed");
    expect(store.get("dependencyInstall")).toBe("");
  });
});
