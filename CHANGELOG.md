## [0.4.10] - 2026-12-23

### Changed

- `hero-search-music` nutzt jetzt SDK-2-APIs (`channels.list`, `messages.list`, `files.getPath`) statt Host-DB/`public/`-Pfaden; Audiodateien werden dedupliziert ins `musicDir` kopiert.

## [0.4.7] - 2026-12-22

## [0.4.9] - 2026-12-22

### Added

- Settings `ffprobeDownloadUrl` and `ffprobeDownloadSha256` (pinned raw ffprobe-static b6.1.1 defaults); `/hero-install-deps` passes them to the verifier.
- README settings table documents all settings; `DEPENDENCIES.md` canonical table + guard test (`tests/unit/dependencies-doc.test.ts`).

## [0.4.8] - 2026-12-22

### Changed

- **Suite-Standard (siehe STANDARD.md):** Settings-Texte deutsch, explizites `ephemeral` an allen Befehlen,
  Log-Praefix `[sharkord-hero-introducer]`, `errorMessage`-Util, geklemmte Lautstaerke/Lead-in via `clampNumber`,
  Installer heisst jetzt `services/dependency-install.ts`, `DEPENDENCIES.md` + `STANDARD.md` aufgenommen.
- Testabdeckung: `/hero-install-deps` mit injiziertem Fetch (Download, Gate leeren, Checksum-Fehler).

### Changed

- **Dependency schema matches the plugin suite**: new settings `ffmpegPath`
  (override), `dependencyInstall` (gate, must be `install`), `ffmpegDownloadUrl`,
  `ffmpegDownloadSha256` (pinned raw ffmpeg-static b6.1.1 assets) and
  `ffmpegTimeoutMin` (1-60, default 10); new admin command `/hero-install-deps`
  (MANAGE_PLUGINS, ephemeral) installs ffmpeg + ffprobe into `<dataPath>/bin`
  after HTTPS/SHA-256/`-version` checks and clears the gate on success.
- Automatic ffmpeg download on load now requires the armed gate; without it the
  log points to `/hero-install-deps`.
- Admin commands (`hero-set/remove/list/files`, `hero-diagnose`,
  `hero-dump-context`, `hero-search-music`, role commands) now also verify
  MANAGE_PLUGINS inside the handler via shared `utils/permissions.ts`.

## [0.4.6] - 2026-12-22

### Added

- **ffmpeg self-provisioning**: when no usable ffmpeg exists (plugin `bin/`
  directory, then PATH), a pinned static build (release b6.1.1, sha256 + byte
  length verified, atomic rename into `<dataPath>/bin/`) is installed in the
  background and picked up for playback once ready.
- **Permissions on admin commands**: `hero-set`, `hero-remove`, `hero-list`,
  `hero-files`, `hero-set-role`, `hero-remove-role`, `hero-list-roles`,
  `hero-diagnose`, `hero-dump-context`, `hero-search-music` now declare
  `requires: MANAGE_PLUGINS` (host permission page still overrides). User
  commands (`hero-play-me`, `hero-set-me`, `hero-reset-me`, `hero-volume`,
  `hero-play`, `hero-play-song`, `hero-stop`) stay open.

## [0.4.5] - 2026-12-22

### Added

- **Group intros per role**: `/hero-set-role <roleId>[,<roleId>] <audioFileName>`,
  `/hero-remove-role <roleId>[,<roleId>]` and `/hero-list-roles`
  (`data/role-intros.json`). A user without an own intro mapping gets the intro
  of the first of their roles that has one; own intro always wins.
- **Discoverability**: page labelled **Hero Introducer** instead of "Intros".

## [0.4.4] - 2026-12-22

### Fixed

- Playback: RTP destination falls back to 127.0.0.1 when the listen address is
  a wildcard (`0.0.0.0` / `::`)
- Playback: producer score diagnostics attach to `producer.observer` when the
  producer has no `.on`, instead of throwing after ffmpeg already started
- Types: `fastStart` added to the typed settings contract (it was registered
  but missing from `HeroSettings`, breaking `tsc`)

# Changelog

All notable changes to sharkord-hero-introducer are documented here.

## [0.3.1] — 2026-07-14

### Dokumentation

- Command Reference in README hinzugefügt (PR #7)

## [0.3.0] — 2026-07-13

### Features

- `/hero-volume` command — shows current volume or sets it (0–100, validated, persisted)

### Bug Fixes

- Fix race condition in `voice:user_joined` — `introInFlight` set prevents double-intro on parallel joins
- Add async error handlers in `voice-events.ts` and `user-events.ts`
- Fix queue stale-reference bug — `processQueue()` re-reads queue on every iteration
- Fix `jsx` option in `tsconfig.json` + add `vendor/sharkord-plugin-sdk.d.ts` for correct SDK 0.0.22 types

## [0.2.0]

Initial release.
