/**
 * /hero-install-deps — installs ffmpeg and ffprobe into the plugin data
 * directory (bin/), only after the admin armed the install gate in the
 * settings. Default URL and SHA-256 are pre-filled there.
 */
import type { TInvokerContext } from "@sharkord/plugin-sdk";
import type { PluginState } from "../types";
import { ADMIN_ONLY_MESSAGE, ADMIN_PERMISSION, isPluginAdmin } from "../utils/permissions";
import { installFfmpeg, installFfprobe, isInstallArmed } from "../services/dependency-install";

export const HERO_INSTALL_GATE_HELP =
  'Nicht entsperrt: In den Plugin-Einstellungen das Feld "Dependencies installieren (Freigabe)" ' +
  '(dependencyInstall) auf "install" setzen, dann /hero-install-deps erneut ausfuehren. Die empfohlene ' +
  "Download-URL und der SHA-256-Wert sind dort bereits hinterlegt.";

function timeoutMsFrom(value: unknown): number {
  const raw = Number(value ?? 10);
  const minutes = Number.isFinite(raw) && raw >= 1 && raw <= 60 ? Math.floor(raw) : 10;
  return minutes * 60_000;
}

export function registerHeroInstallDepsCommand(state: PluginState): void {
  const { ctx, settings } = state;

  ctx.commands.register({
    name: "hero-install-deps",
    requires: ADMIN_PERMISSION as import("@sharkord/plugin-sdk").Permission,
    ephemeral: true,
    description: "Install ffmpeg and ffprobe into the plugin data directory after checking URL, SHA-256 and version (admin).",
    async executes(invokerCtx: TInvokerContext) {
      if (!(await isPluginAdmin(ctx, invokerCtx.userId))) return ADMIN_ONLY_MESSAGE;
      if (!isInstallArmed(settings.get("dependencyInstall"))) return HERO_INSTALL_GATE_HELP;

      const timeoutMs = timeoutMsFrom(settings.get("ffmpegTimeoutMin"));
      const fetchImpl = (ctx as unknown as { fetchImpl?: typeof fetch }).fetchImpl;
      const ff = await installFfmpeg({
        dataPath: ctx.dataPath,
        url: settings.get("ffmpegDownloadUrl"),
        sha256: settings.get("ffmpegDownloadSha256"),
        timeoutMs,
        fetchImpl,
      });
      const lines: string[] = [];
      if (ff.ok) lines.push(`ffmpeg: ${ff.action === "already" ? "already installed" : "installed"} -> ${ff.path} (${ff.version})`);
      else lines.push(`ffmpeg: FAILED - ${ff.message}`);

      if (ff.ok) {
        const fp = await installFfprobe({ dataPath: ctx.dataPath, timeoutMs, fetchImpl, url: settings.get("ffprobeDownloadUrl"), sha256: settings.get("ffprobeDownloadSha256") }).catch((err) => ({
          ok: false as const,
          message: String(err),
        }));
        if (fp.ok) lines.push(`ffprobe: ${fp.action === "already" ? "already installed" : "installed"} -> ${fp.path} (${fp.version})`);
        else lines.push(`ffprobe: WARN - ${fp.message}`);
        try {
          settings.set("dependencyInstall", "");
        } catch {
          // Host refused the write: the admin can clear the gate by hand.
        }
        ctx.log(`[sharkord-hero-introducer] dependencies installed: ${lines.join(" | ")}`);
        return [
          "Dependencies installiert (geprueft: HTTPS, SHA-256, Testlauf -version):",
          ...lines.map((line) => `• ${line}`),
          "",
          'Das Freigabefeld "dependencyInstall" wurde wieder geleert.',
        ].join("\n");
      }
      ctx.error(`[sharkord-hero-introducer] dependency install failed: ${ff.message}`);
      return [
        "Installation fehlgeschlagen:",
        ...lines.map((line) => `• ${line}`),
        "",
        "Das Freigabefeld bleibt gesetzt; Einstellungen pruefen und /hero-install-deps erneut ausfuehren.",
      ].join("\n");
    },
  });
}
