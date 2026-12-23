import { mock } from "bun:test";
import fs from "fs";
import os from "os";
import path from "path";

// INTRO_DELAY_MS (src/utils/helpers.ts) is read from the environment once, at
// first module evaluation. Tests must not wait the 5 s production default for
// auto-intro, and this helper is imported by every test file before any src
// module, so the override is set here instead of per test.
process.env.HERO_INTRO_DELAY_MS ??= "0";

// ---------------------------------------------------------------------------
// Mock PluginContext for unit testing
// ---------------------------------------------------------------------------
// Mirrors the PluginContext interface from @sharkord/plugin-sdk as used by
// server.ts.  Every method is a bun:test mock so tests can assert on calls.
// ---------------------------------------------------------------------------

export interface MockSettings {
  get: ReturnType<typeof mock>;
  set: ReturnType<typeof mock>;
}

export interface MockConsumer {
  id: string;
  paused: boolean;
  kind: string;
  rtpParameters: { codecs: Array<{ mimeType: string; payloadType: number }> };
  resume: ReturnType<typeof mock>;
  getStats: ReturnType<typeof mock>;
}

export interface MockProducer {
  id: string;
  paused: boolean;
  close: ReturnType<typeof mock>;
  on: ReturnType<typeof mock>;
  observer: { on: ReturnType<typeof mock> };
  getStats: ReturnType<typeof mock>;
  resume: ReturnType<typeof mock>;
}

export interface MockPlainTransport {
  tuple: { localPort: number; localIp: string };
  produce: ReturnType<typeof mock>;
  consume: ReturnType<typeof mock>;
  close: ReturnType<typeof mock>;
}

export interface MockRouter {
  createPlainTransport: ReturnType<typeof mock>;
  rtpCapabilities: Record<string, unknown>;
  dump: ReturnType<typeof mock>;
}

export interface MockStream {
  remove: ReturnType<typeof mock>;
}

export interface MockPluginContext {
  path: string;
  dataPath: string;
  logger: {
    log: ReturnType<typeof mock>;
    debug: ReturnType<typeof mock>;
    error: ReturnType<typeof mock>;
  };
  log: ReturnType<typeof mock>;
  debug: ReturnType<typeof mock>;
  error: ReturnType<typeof mock>;
  settings: {
    register: ReturnType<typeof mock>;
  };
  permissions: { userCan: (userId: number, permission: unknown) => Promise<boolean> };
  events: {
    on: ReturnType<typeof mock>;
  };
  commands: {
    register: ReturnType<typeof mock>;
  };
  ui: {
    enable: ReturnType<typeof mock>;
  };
  channels: {
    list: ReturnType<typeof mock>;
  };
  messages: {
    list: ReturnType<typeof mock>;
  };
  files: {
    getPath: ReturnType<typeof mock>;
  };
  actions: {
    register: ReturnType<typeof mock>;
    voice: {
      getRouter: ReturnType<typeof mock>;
      getListenInfo: ReturnType<typeof mock>;
      createStream: ReturnType<typeof mock>;
    };
  };
}

// ---------------------------------------------------------------------------
// Captures: inspect what playAudio() passed to mocks
// ---------------------------------------------------------------------------

export interface MockCaptures {
  producer: MockProducer;
  consumer: MockConsumer;
  transport: MockPlainTransport;
  router: MockRouter;
  stream: MockStream;
  /** All Bun.spawn calls captured: { cmd, opts } */
  spawnCalls: Array<{ cmd: string[]; opts: Record<string, unknown> }>;
}

/**
 * Temp roots handed out by createMockPluginContext, removed when the test
 * process exits so the suite does not litter os.tmpdir().
 */
const tempRoots: string[] = [];
let cleanupRegistered = false;

function makeTempRoot(): string {
  if (!cleanupRegistered) {
    cleanupRegistered = true;
    process.on("exit", () => {
      for (const dir of tempRoots) {
        try {
          fs.rmSync(dir, { recursive: true, force: true });
        } catch {
          // best effort: a leftover temp dir must never fail the run
        }
      }
    });
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sharkord-hero-ctx-"));
  tempRoots.push(dir);
  return dir;
}

/**
 * Creates a fresh MockPluginContext with sensible defaults.
 *
 * `settings.register` resolves to a MockSettings object with `get`/`set`.
 *
 * `dataPath` (SDK 2) is always a real temp directory: tests that write files
 * never touch the repo. It defaults to `path` when only `path` is overridden,
 * because every caller passes a temp dir there and the tests expect the
 * plugin's data next to the plugin folder.
 *
 * Returns `captures` for inspecting what playAudio() passed to transport,
 * producer, router, createStream, and Bun.spawn.
 */
export function createMockPluginContext(
  overrides: Partial<{ path: string; dataPath: string }> = {},
): { ctx: MockPluginContext; settings: MockSettings; captures: MockCaptures } {
  const pathOverride = overrides.path;
  const tempRoot = pathOverride ?? makeTempRoot();
  const dataPath = overrides.dataPath ?? tempRoot;
  fs.mkdirSync(tempRoot, { recursive: true });

  // SDK 2: log/debug/error are deprecated aliases of logger.*; share the same
  // mock functions so assertions on either name see every call.
  const logMock = mock(() => {});
  const debugMock = mock(() => {});
  const errorMock = mock(() => {});

  const settingsObj: MockSettings = {
    get: mock((key: string) => {
      if (key === "enabled") return true;
      if (key === "oncePerDay") return true;
      if (key === "debug") return false;
      if (key === "volume") return 25;
      // Legacy-Modus: die Referenz-Tests prüfen die alten ffmpeg-Args.
      if (key === "fastStart") return false;
      return undefined;
    }),
    set: mock(() => {}),
  };

  const mockConsumer: MockConsumer = {
    id: "mock-consumer-id",
    paused: true,
    kind: "audio",
    rtpParameters: { codecs: [{ mimeType: "audio/opus", payloadType: 111 }] },
    resume: mock(async () => { mockConsumer.paused = false; }),
    getStats: mock(async () => [{ type: "inbound-rtp", packetCount: 0, byteCount: 0 }]),
  };

  const mockProducer: MockProducer = {
    id: "mock-producer-id",
    paused: false,
    close: mock(() => {}),
    on: mock(() => {}),
    observer: { on: mock(() => {}) },
    getStats: mock(async () => [{ packetCount: 0, byteCount: 0, score: 0 }]),
    resume: mock(async () => { mockProducer.paused = false; }),
  };

  const mockTransport: MockPlainTransport = {
    tuple: { localPort: 40100, localIp: "127.0.0.1" },
    produce: mock(async () => mockProducer),
    consume: mock(async () => mockConsumer),
    close: mock(() => {}),
  };

  const mockRouter: MockRouter = {
    createPlainTransport: mock(async () => mockTransport),
    rtpCapabilities: { codecs: [{ mimeType: "audio/opus", preferredPayloadType: 111, clockRate: 48000, channels: 2 }] },
    dump: mock(async () => ({
      transportIds: ["mock-transport-id"],
      mapProducerIdConsumerIds: [{ key: mockProducer.id, values: [mockConsumer.id] }],
    })),
  };

  const mockStream: MockStream = { remove: mock(() => {}) };

  const ctx: MockPluginContext = {
    path: tempRoot,
    dataPath,
    logger: {
      log: logMock,
      debug: debugMock,
      error: errorMock,
    },
    log: logMock,
    debug: debugMock,
    error: errorMock,
    settings: {
      register: mock(async () => settingsObj),
    },
    permissions: { userCan: async () => true },
    events: {
      on: mock(() => {}),
    },
    commands: {
      register: mock(() => {}),
    },
    ui: {
      enable: mock(() => {}),
    },
    channels: {
      list: mock(async () => []),
    },
    messages: {
      list: mock(async () => []),
    },
    files: {
      getPath: mock(async () => undefined),
    },
    actions: {
      register: mock(() => {}),
      voice: {
        getRouter: mock(() => mockRouter),
        getListenInfo: mock(async () => ({
          ip: "127.0.0.1",
          announcedAddress: "127.0.0.1",
        })),
        createStream: mock(() => mockStream),
      },
    },
  };

  const captures: MockCaptures = {
    producer: mockProducer,
    consumer: mockConsumer,
    transport: mockTransport,
    router: mockRouter,
    stream: mockStream,
    spawnCalls: [],
  };

  return { ctx, settings: settingsObj, captures };
}
