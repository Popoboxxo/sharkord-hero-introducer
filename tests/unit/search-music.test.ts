import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import { createMockPluginContext } from "../helpers/mock-plugin-context";
import { mock } from "bun:test";
import fs from "fs/promises";
import path from "path";
import os from "os";

// /hero-search-music — REQ-CMD-017, SDK 2 path:
// ctx.channels.list() + ctx.messages.list({ channelId }) + ctx.files.getPath(id).
// No host db.sqlite / public/ anymore (see src/commands/hero-search-music.ts).

interface MockFile {
  id: number;
  name: string;
  originalName: string;
  mimeType: string;
  extension: string;
}

interface CommandDefinition {
  name: string;
  description: string;
  args: unknown[];
  executes: (...args: unknown[]) => Promise<string>;
}

async function loadPlugin(tmpDir: string) {
  const { ctx, settings } = createMockPluginContext({ path: tmpDir });
  const { onLoad } = await import("../../src/server");
  await (onLoad as Function)(ctx);
  const commands = new Map<string, CommandDefinition>();
  for (const call of (ctx.commands.register as ReturnType<typeof mock>).mock.calls) {
    const cmdDef = call[0] as CommandDefinition;
    commands.set(cmdDef.name, cmdDef);
  }
  return { ctx, settings, commands };
}

function stubAttachments(
  ctx: ReturnType<typeof createMockPluginContext>["ctx"],
  channels: Array<{ id: number; type: string }>,
  messagesByChannel: Record<number, Array<{ id: number; files: MockFile[] }>>,
  pathsById: Record<number, string>,
) {
  ctx.channels.list = mock(async () => channels);
  ctx.messages.list = mock(async (opts: { channelId: number }) => messagesByChannel[opts.channelId] ?? []);
  ctx.files.getPath = mock(async (id: number) => pathsById[id]);
}

describe("/hero-search-music (REQ-CMD-017)", () => {
  let tmpDir: string;
  let musicDir: string;
  let srcDir: string;

  beforeEach(async () => {
    tmpDir = path.join(os.tmpdir(), `hero-search-test-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    musicDir = path.join(tmpDir, "music");
    srcDir = path.join(tmpDir, "src");
    await fs.mkdir(srcDir, { recursive: true });
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it("[REQ-CMD-017-A] should copy all audio files from messages and report Copied: 2", async () => {
    await fs.writeFile(path.join(srcDir, "hash-1"), "audio-data-1");
    await fs.writeFile(path.join(srcDir, "hash-2"), "audio-data-2");
    const { ctx, commands } = await loadPlugin(tmpDir);
    stubAttachments(ctx, [{ id: 1, type: "TEXT" }], {
      1: [{ id: 10, files: [
        { id: 1, name: "hash-1", originalName: "song1.mp3", mimeType: "audio/mpeg", extension: ".mp3" },
        { id: 2, name: "hash-2", originalName: "song2.mp3", mimeType: "audio/mpeg", extension: ".mp3" },
      ] }],
    }, { 1: path.join(srcDir, "hash-1"), 2: path.join(srcDir, "hash-2") });
    const result = await commands.get("hero-search-music")!.executes({}, {});
    expect(result).toContain("Found: 2 audio file(s) in chat attachments");
    expect(result).toContain("Copied: 2");
    expect((await fs.stat(path.join(musicDir, "song1.mp3"))).isFile()).toBe(true);
    expect((await fs.stat(path.join(musicDir, "song2.mp3"))).isFile()).toBe(true);
  });

  it("[REQ-CMD-017-B] should report Found: 0 when no messages have audio files", async () => {
    const { ctx, commands } = await loadPlugin(tmpDir);
    stubAttachments(ctx, [{ id: 1, type: "TEXT" }], { 1: [] }, {});
    const result = await commands.get("hero-search-music")!.executes({}, {});
    expect(result).toContain("Found: 0 audio file(s) in chat attachments");
  });

  it("[REQ-CMD-017-C] should skip files that already exist in musicDir and report Skipped: 1", async () => {
    await fs.mkdir(musicDir, { recursive: true });
    await fs.writeFile(path.join(musicDir, "existing.mp3"), "already-here");
    await fs.writeFile(path.join(srcDir, "hash-3"), "new-audio-data");
    const { ctx, commands } = await loadPlugin(tmpDir);
    stubAttachments(ctx, [{ id: 1, type: "TEXT" }], {
      1: [{ id: 10, files: [{ id: 3, name: "hash-3", originalName: "existing.mp3", mimeType: "audio/mpeg", extension: ".mp3" }] }],
    }, { 3: path.join(srcDir, "hash-3") });
    const result = await commands.get("hero-search-music")!.executes({}, {});
    expect(result).toContain("Skipped (already exists): 1");
    expect(await fs.readFile(path.join(musicDir, "existing.mp3"), "utf8")).toBe("already-here");
  });

  it("[REQ-CMD-017-D] should return an error message when channels.list fails", async () => {
    const { ctx, commands } = await loadPlugin(tmpDir);
    ctx.channels.list = mock(async () => { throw new Error("no channels"); });
    let result: string;
    expect(async () => { result = await commands.get("hero-search-music")!.executes({}, {}); }).not.toThrow();
    result = await commands.get("hero-search-music")!.executes({}, {});
    expect(typeof result).toBe("string");
    expect(result.length).toBeGreaterThan(0);
    expect(result.toLowerCase()).toContain("failed");
  });

  it("[REQ-CMD-017-E] should only copy audio files and ignore non-audio entries", async () => {
    await fs.writeFile(path.join(srcDir, "audio-hash"), "audio-data");
    await fs.writeFile(path.join(srcDir, "image-hash"), "image-data");
    const { ctx, commands } = await loadPlugin(tmpDir);
    stubAttachments(ctx, [{ id: 1, type: "TEXT" }], {
      1: [{ id: 10, files: [
        { id: 10, name: "audio-hash", originalName: "intro.mp3", mimeType: "audio/mpeg", extension: ".mp3" },
        { id: 11, name: "image-hash", originalName: "photo.jpg", mimeType: "image/jpeg", extension: ".jpg" },
      ] }],
    }, { 10: path.join(srcDir, "audio-hash"), 11: path.join(srcDir, "image-hash") });
    const result = await commands.get("hero-search-music")!.executes({}, {});
    expect(result).toContain("Found: 1 audio file(s) in chat attachments");
    expect(result).toContain("Copied: 1");
    expect((await fs.stat(path.join(musicDir, "intro.mp3"))).isFile()).toBe(true);
    await expect(fs.stat(path.join(musicDir, "photo.jpg"))).rejects.toThrow();
  });

  it("[REQ-CMD-017-F] should execute without error when invokerCtx has no currentVoiceChannelId", async () => {
    await fs.writeFile(path.join(srcDir, "audio-nvc"), "audio-data-nvc");
    const { ctx, commands } = await loadPlugin(tmpDir);
    stubAttachments(ctx, [{ id: 1, type: "TEXT" }], {
      1: [{ id: 10, files: [{ id: 20, name: "audio-nvc", originalName: "novoice.mp3", mimeType: "audio/mpeg", extension: ".mp3" }] }],
    }, { 20: path.join(srcDir, "audio-nvc") });
    const invokerCtx = { userId: 1 };
    let result: string;
    expect(async () => { result = await commands.get("hero-search-music")!.executes(invokerCtx, {}); }).not.toThrow();
    result = await commands.get("hero-search-music")!.executes(invokerCtx, {});
    expect(typeof result).toBe("string");
    expect(result.toLowerCase()).not.toContain("voice channel");
  });

  it("[REQ-CMD-017-G] should ignore VOICE channels and dedupe files across channels", async () => {
    await fs.writeFile(path.join(srcDir, "hash-1"), "audio-data-1");
    const file = { id: 1, name: "hash-1", originalName: "song1.mp3", mimeType: "audio/mpeg", extension: ".mp3" };
    const { ctx, commands } = await loadPlugin(tmpDir);
    stubAttachments(ctx,
      [{ id: 1, type: "TEXT" }, { id: 2, type: "VOICE" }],
      { 1: [{ id: 10, files: [file] }], 2: [{ id: 11, files: [file] }] },
      { 1: path.join(srcDir, "hash-1") },
    );
    const result = await commands.get("hero-search-music")!.executes({}, {});
    expect(result).toContain("Found: 1 audio file(s) in chat attachments");
    expect(result).toContain("Copied: 1");
  });
});
