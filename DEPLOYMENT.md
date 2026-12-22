# Deployment — sharkord-hero-introducer

Standard-Checkliste für jedes Release (Teststack sandbox120, `~/stacks/sharkord`).

## 1. Build und Tests

```bash
bun test tests/unit
bun run build (erzeugt dist/sharkord-hero-introducer)
```

Das Plugin-Archiv bleibt binary-frei; ffmpeg/yt-dlp werden bei Bedarf vom Plugin selbst installiert.

## 2. Ausrollen

```bash
tar czf /tmp/sharkord-hero-introducer.tgz -C dist/sharkord-hero-introducer .
scp /tmp/sharkord-hero-introducer.tgz sandbox120:~/stacks/sharkord/plugins/sharkord-hero-introducer.tgz
ssh sandbox120 'cd ~/stacks/sharkord && docker compose up -d && docker compose restart sharkord'
```

Vor dem Update `plugins/` sichern (nicht innerhalb von `plugins/`), Plugin-Update nur als `.tgz` ablegen — kein manuelles Entpacken.

## 3. Verifizieren

```bash
ssh sandbox120 'docker logs sharkord-compose | grep 'Plugin loaded: sharkord-hero-introducer''
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:4991/healthz   # 200
```

Admin-Befehle prüfen: /hero-diagnose, /hero-install-deps. ffmpeg/ffprobe: dependencyInstall=install setzen, /hero-install-deps ausführen (Ziel <dataPath>/bin, optional ffmpegPath/ffmpegTimeoutMin).

## 4. Konventionen (Plugin-Suite)

- Admin-Befehle: `requires: MANAGE_PLUGINS` in der Registrierung **und** `isPluginAdmin(ctx, userId)` im Handler (`src/utils/permissions.ts`, Meldung `You do not have access to this command.`).
- Dependency-Schema: Settings `dependencyInstall` (Freigabe exakt `install`), `ffmpegDownloadUrl`, `ffmpegDownloadSha256`, `ffmpegPath`, `ffmpegTimeoutMin` (1–60, Default 10); Ziel `<dataPath>/bin`; Prüfungen HTTPS, SHA-256, `-version`, atomar 0755; Gate wird nach Erfolg geleert.
- CHANGELOG-Einträge als `## [x.y.z] - YYYY-MM-DD`; README Englisch, übrige Doku Deutsch; Commit-Messages Englisch.
