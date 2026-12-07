import { describe, it, expect, beforeEach, afterEach, mock } from "bun:test";
import { createMockPluginContext } from "../helpers/mock-plugin-context";
import { initializePluginState } from "../../src/services/init";
import { checkFileName, resolveDisplayName } from "../../src/actions/hero-self-service";
import fs from "fs/promises";
import path from "path";
import os from "os";

// ---------------------------------------------------------------------------
// Self-service actions (hero:files / hero:me / hero:set-me / hero:remove-me)
//
// Identity comes from the invoker context the host builds per call
// (TInvokerContext.userId, see @sharkord/shared plugins/commands.ts and
// apps/server/src/routers/plugins/execute-action.ts) — never from the payload.
// The tests below pass userId only in the invoker, like the host does.
// ---------------------------------------------------------------------------

interface ActionDefinition {
  name: string;
  description?: string;
  executes: (invoker: { userId: number }, payload?: unknown) => Promise<unknown>;
}

async function loadPlugin(tmpDir: string) {
  const { ctx, settings } = createMockPluginContext({ path: tmpDir });
  const mod = await import(`../../src/server?selfservice=${Date.now()}-${Math.random()}`);
  await (mod.onLoad as Function)(ctx);

  const actions = new Map<string, ActionDefinition>();
  for (const call of (ctx.actions.register as ReturnType<typeof mock>).mock.calls) {
    const def = call[0] as ActionDefinition;
    actions.set(def.name, def);
  }
  return { ctx, settings, actions };
}

describe("hero self-service actions", () => {
  let tmpDir: string;
  let musicDir: string;
  let dataDir: string;

  beforeEach(async () => {
    tmpDir = path.join(os.tmpdir(), `hero-selfservice-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    musicDir = path.join(tmpDir, "music");
    dataDir = path.join(tmpDir, "data");
    await fs.mkdir(tmpDir, { recursive: true });
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  // -- File name validation (pure) ----------------------------------------

  describe("checkFileName", () => {
    it("accepts a plain .mp3 name with dots, dashes and underscores", () => {
      expect(checkFileName("my-intro_01.mp3")).toEqual({ ok: true, fileName: "my-intro_01.mp3" });
    });

    it("accepts a plain .mpeg name", () => {
      expect(checkFileName("theme.mpeg")).toEqual({ ok: true, fileName: "theme.mpeg" });
    });

    it("rejects traversal with '../x.mp3'", () => {
      const res = checkFileName("../x.mp3");
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.error).toContain("path components are not allowed");
    });

    it("rejects a name containing a slash", () => {
      const res = checkFileName("sub/x.mp3");
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.error).toContain("path components are not allowed");
    });

    it("rejects a bare '..' even without a slash", () => {
      const res = checkFileName("..");
      expect(res.ok).toBe(false);
    });

    it("rejects names with characters outside [A-Za-z0-9._-]", () => {
      const res = checkFileName("my intro.mp3");
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.error).toContain("only letters, digits, dot, underscore and hyphen");
    });

    it("rejects unsupported extensions", () => {
      const res = checkFileName("intro.wav");
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.error).toContain("only .mp3 and .mpeg are supported");
    });

    it("rejects empty and non-string input", () => {
      expect(checkFileName(undefined).ok).toBe(false);
      expect(checkFileName("").ok).toBe(false);
      expect(checkFileName(42).ok).toBe(false);
    });
  });

  // -- hero:files ---------------------------------------------------------

  describe("hero:files", () => {
    it("lists only *.mp3/*.mpeg files, alphabetically, without path", async () => {
      await fs.mkdir(musicDir, { recursive: true });
      await fs.writeFile(path.join(musicDir, "zeta.mp3"), "fake");
      await fs.writeFile(path.join(musicDir, "alpha.mpeg"), "fake");
      await fs.writeFile(path.join(musicDir, "beta.mp3"), "fake");
      await fs.writeFile(path.join(musicDir, "notes.txt"), "not audio");
      await fs.mkdir(path.join(musicDir, "folder.mp3"), { recursive: true });

      const { actions } = await loadPlugin(tmpDir);
      const result = (await actions.get("hero:files")!.executes({ userId: 1 })) as { files: string[] };

      expect(result.files).toEqual(["alpha.mpeg", "beta.mp3", "zeta.mp3"]);
    });

    it("returns an empty list when the music directory has no audio", async () => {
      const { actions } = await loadPlugin(tmpDir);
      const result = (await actions.get("hero:files")!.executes({ userId: 1 })) as { files: string[] };
      expect(result.files).toEqual([]);
    });
  });

  // -- hero:set-me / hero:me / hero:remove-me ------------------------------

  describe("hero:set-me / hero:me / hero:remove-me", () => {
    it("writes the map and reads it back through hero:me", async () => {
      await fs.mkdir(musicDir, { recursive: true });
      await fs.writeFile(path.join(musicDir, "my-intro.mp3"), "fake");
      await fs.mkdir(dataDir, { recursive: true });
      await fs.writeFile(path.join(dataDir, "user-cache.json"), JSON.stringify({ "42": "CachedUser" }));

      const { actions } = await loadPlugin(tmpDir);
      const set = (await actions.get("hero:set-me")!.executes({ userId: 42 }, { fileName: "my-intro.mp3" })) as {
        ok: boolean;
        fileName?: string;
      };
      expect(set).toEqual({ ok: true, fileName: "my-intro.mp3" });

      const raw = await fs.readFile(path.join(dataDir, "music-map.json"), "utf8");
      expect(JSON.parse(raw)).toEqual({ CachedUser: "my-intro.mp3" });

      const me = await actions.get("hero:me")!.executes({ userId: 42 });
      expect(me).toEqual({ fileName: "my-intro.mp3" });
    });

    it("removes the mapping and hero:me reports null afterwards", async () => {
      await fs.mkdir(musicDir, { recursive: true });
      await fs.writeFile(path.join(musicDir, "my-intro.mp3"), "fake");
      await fs.mkdir(dataDir, { recursive: true });
      await fs.writeFile(path.join(dataDir, "user-cache.json"), JSON.stringify({ "42": "CachedUser" }));
      await fs.writeFile(path.join(dataDir, "music-map.json"), JSON.stringify({ CachedUser: "my-intro.mp3" }));

      const { actions } = await loadPlugin(tmpDir);
      expect(await actions.get("hero:remove-me")!.executes({ userId: 42 })).toEqual({ ok: true });

      const raw = await fs.readFile(path.join(dataDir, "music-map.json"), "utf8");
      expect(JSON.parse(raw)).toEqual({});
      expect(await actions.get("hero:me")!.executes({ userId: 42 })).toEqual({ fileName: null });
    });

    it("rejects a file name that does not exist in the music directory", async () => {
      await fs.mkdir(musicDir, { recursive: true });
      await fs.writeFile(path.join(musicDir, "other.mp3"), "fake");
      await fs.mkdir(dataDir, { recursive: true });
      await fs.writeFile(path.join(dataDir, "user-cache.json"), JSON.stringify({ "42": "CachedUser" }));

      const { actions } = await loadPlugin(tmpDir);
      const res = (await actions.get("hero:set-me")!.executes({ userId: 42 }, { fileName: "ghost.mp3" })) as {
        ok: boolean;
        error?: string;
      };

      expect(res.ok).toBe(false);
      expect(res.error).toContain("not found");
      // Nothing was written.
      await expect(fs.stat(path.join(dataDir, "music-map.json"))).rejects.toThrow();
    });

    it("rejects traversal payloads and leaves the map untouched", async () => {
      await fs.mkdir(musicDir, { recursive: true });
      await fs.mkdir(dataDir, { recursive: true });
      await fs.writeFile(path.join(dataDir, "user-cache.json"), JSON.stringify({ "42": "CachedUser" }));

      const { actions } = await loadPlugin(tmpDir);
      for (const bad of ["../x.mp3", "sub/x.mp3", "../../etc/passwd"]) {
        const res = (await actions.get("hero:set-me")!.executes({ userId: 42 }, { fileName: bad })) as {
          ok: boolean;
          error?: string;
        };
        expect(res.ok).toBe(false);
        expect(res.error).toBeDefined();
      }
      expect(await actions.get("hero:me")!.executes({ userId: 42 })).toEqual({ fileName: null });
    });

    it("takes the user from the invoker context and ignores a userId in the payload", async () => {
      await fs.mkdir(musicDir, { recursive: true });
      await fs.writeFile(path.join(musicDir, "my-intro.mp3"), "fake");
      await fs.mkdir(dataDir, { recursive: true });
      await fs.writeFile(
        path.join(dataDir, "user-cache.json"),
        JSON.stringify({ "42": "CachedUser", "999": "OtherUser" }),
      );

      const { actions } = await loadPlugin(tmpDir);
      // Host-authenticated caller is 42; payload claims someone else.
      const res = await actions.get("hero:set-me")!.executes(
        { userId: 42 },
        { fileName: "my-intro.mp3", userId: 999 },
      );
      expect(res).toEqual({ ok: true, fileName: "my-intro.mp3" });

      const map = JSON.parse(await fs.readFile(path.join(dataDir, "music-map.json"), "utf8"));
      expect(map).toEqual({ CachedUser: "my-intro.mp3" });
      expect(map.OtherUser).toBeUndefined();
    });

    it("stores the canonical on-disk name for a case-insensitive match", async () => {
      await fs.mkdir(musicDir, { recursive: true });
      await fs.writeFile(path.join(musicDir, "MyTheme.MP3"), "fake");
      await fs.mkdir(dataDir, { recursive: true });
      await fs.writeFile(path.join(dataDir, "user-cache.json"), JSON.stringify({ "42": "CachedUser" }));

      const { actions } = await loadPlugin(tmpDir);
      const res = await actions.get("hero:set-me")!.executes({ userId: 42 }, { fileName: "mytheme.mp3" });
      expect(res).toEqual({ ok: true, fileName: "MyTheme.MP3" });
    });

    it("reports a clear error when the invoker is not in the user cache", async () => {
      await fs.mkdir(musicDir, { recursive: true });
      await fs.writeFile(path.join(musicDir, "my-intro.mp3"), "fake");

      const { actions } = await loadPlugin(tmpDir);
      const res = (await actions.get("hero:set-me")!.executes({ userId: 7777 }, { fileName: "my-intro.mp3" })) as {
        ok: boolean;
        error?: string;
      };
      expect(res.ok).toBe(false);
      expect(res.error).toContain("Could not determine your username");
      expect(await actions.get("hero:me")!.executes({ userId: 7777 })).toEqual({ fileName: null });
    });

    it("removing without a mapping is a no-op that still reports ok", async () => {
      await fs.mkdir(dataDir, { recursive: true });
      await fs.writeFile(path.join(dataDir, "user-cache.json"), JSON.stringify({ "42": "CachedUser" }));

      const { actions } = await loadPlugin(tmpDir);
      expect(await actions.get("hero:remove-me")!.executes({ userId: 42 })).toEqual({ ok: true });
    });
  });

  // -- Identity resolution -------------------------------------------------

  describe("resolveDisplayName", () => {
    it("falls back to user-cache.json when the in-memory cache misses", async () => {
      const { ctx } = createMockPluginContext({ path: tmpDir });
      // The mock covers the parts of PluginContext this plugin uses; the SDK
      // type is wider, so this one cast bridges the two (as loadPlugin does).
      const state = await initializePluginState(ctx as unknown as Parameters<typeof initializePluginState>[0]);
      // Written after load: only the on-disk fallback can see it.
      await fs.mkdir(dataDir, { recursive: true });
      await fs.writeFile(path.join(dataDir, "user-cache.json"), JSON.stringify({ "123": "LateUser" }));

      expect(state.userNameCache.has(123)).toBe(false);
      expect(await resolveDisplayName(state, 123)).toBe("LateUser");
      // The fallback warms the cache for the next call.
      expect(state.userNameCache.get(123)).toBe("LateUser");
    });

    it("prefers the in-memory cache over the file", async () => {
      const { ctx } = createMockPluginContext({ path: tmpDir });
      const state = await initializePluginState(ctx as unknown as Parameters<typeof initializePluginState>[0]);
      state.userNameCache.set(5, "MemoryName");

      expect(await resolveDisplayName(state, 5)).toBe("MemoryName");
    });

    it("returns null for an unknown userId", async () => {
      const { ctx } = createMockPluginContext({ path: tmpDir });
      const state = await initializePluginState(ctx as unknown as Parameters<typeof initializePluginState>[0]);
      expect(await resolveDisplayName(state, 424242)).toBeNull();
    });
  });
});
