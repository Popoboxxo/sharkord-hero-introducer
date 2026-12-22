import type { PluginState } from "../types";
import type { MusicMap, DailyGreets } from "../types";
import { enqueuePlayback } from "../services/queue";
import { readJsonFile, writeJsonFile } from "../utils/json-io";
import { todayISO, INTRO_DELAY_MS } from "../utils/helpers";
import path from "path";
import fs from "fs/promises";

export function registerVoiceEvents(state: PluginState): void {
  const { ctx, activeChannels, activeSessions, playbackQueues, queueProcessing, introInFlight, userNameCache, musicMapFile, musicDir, dailyGreetsFile, debugLog, settings } = state;

  ctx.events.on("voice:runtime_initialized", ({ channelId }: { channelId: number }) => {
    activeChannels.add(channelId);
    debugLog(`Voice channel ${channelId} is now active (total: ${activeChannels.size})`);
  });

  ctx.events.on("voice:runtime_closed", ({ channelId }: { channelId: number }) => {
    activeChannels.delete(channelId);
    for (const [key, session] of activeSessions) {
      if (key.startsWith(`${channelId}-`)) {
        session.ffmpeg.kill();
        session.cleanup();
        activeSessions.delete(key);
      }
    }
    playbackQueues.delete(channelId);
    queueProcessing.delete(channelId);
    debugLog(`Voice channel ${channelId} closed (remaining: ${activeChannels.size})`);
  });

  ctx.events.on("user:joined_voice", async (payload) => {
    const { channelId, userId } = payload;
    // The v2 payload has no username; the name comes from the user:joined cache.
    const cachedUsername = userNameCache.get(userId);
    const username = cachedUsername;

    debugLog(`>>> user:joined_voice event — channelId=${channelId}, userId=${userId}, username="${username ?? "unknown"}"`);

    if (!activeChannels.has(channelId)) {
      debugLog(`Auto-intro skipped for userId=${userId} — voice channel ${channelId} is not active`);
      return;
    }

    // Concurrency guard: a rapid rejoin of the same user in the same channel can
    // race the once-per-day check-and-set (they are separated by the intro delay).
    // Serialize per channel-user so the second event is dropped instead of
    // producing a duplicate intro.
    const introKey = `${channelId}-${userId}`;
    if (introInFlight.has(introKey)) {
      debugLog(`Auto-intro skipped for userId=${userId} — intro already in progress for ${introKey}`);
      return;
    }
    introInFlight.add(introKey);

    try {
      if (!username) {
        debugLog(`Auto-intro skipped for userId=${userId} — no username in payload or cache`);
        return;
      }

      const musicMap = await readJsonFile<MusicMap>(musicMapFile, {});
      // Gruppen-Intro: a user without an own mapping falls back to the intro
      // configured for one of their roles (first match in role order).
      let audioFileName = musicMap[username];
      if (!audioFileName) {
        const roleMap = await readJsonFile<Record<string, string>>(state.roleMapFile, {});
        const user = await ctx.users.get(userId).catch(() => undefined);
        const roleId = (user?.roleIds ?? []).map(String).find((id) => roleMap[id]);
        if (roleId) {
          audioFileName = roleMap[roleId];
          debugLog(`Using role intro ${audioFileName} (role ${roleId}) for "${username}"`);
        }
      }
      if (!audioFileName) {
        debugLog(`Auto-intro skipped for "${username}" — no mapping found`);
        return;
      }

      const oncePerDay = settings.get("oncePerDay");
      if (oncePerDay) {
        const dailyGreets = await readJsonFile<DailyGreets>(dailyGreetsFile, {});
        const lastGreet = dailyGreets[String(userId)];
        if (lastGreet === todayISO()) {
          debugLog(`Skipping intro for "${username}" — already greeted today`);
          return;
        }
      }

      const mp3Path = path.join(musicDir, audioFileName);
      const exists = await fs.access(mp3Path).then(() => true).catch(() => false);
      if (!exists) {
        ctx.error(`Mapped file for "${username}" not found: ${mp3Path}`);
        return;
      }

      if (INTRO_DELAY_MS > 0) {
        await new Promise((resolve) => setTimeout(resolve, INTRO_DELAY_MS));
      }

      if (!activeChannels.has(channelId)) {
        debugLog(`Auto-intro skipped for "${username}" — channel ${channelId} became inactive during delay`);
        return;
      }

      if (oncePerDay) {
        const dailyGreets = await readJsonFile<DailyGreets>(dailyGreetsFile, {});
        dailyGreets[String(userId)] = todayISO();
        await writeJsonFile(dailyGreetsFile, dailyGreets);
      }

      enqueuePlayback(state, { channelId, userId, label: username, mp3Path });
    } catch (err) {
      ctx.error(`user:joined_voice handler failed for userId=${userId}: ${String(err)}`);
    } finally {
      introInFlight.delete(introKey);
    }
  });

  ctx.events.on("user:left_voice", (payload) => {
    const { channelId, userId } = payload;
    const sessionKey = `${channelId}-${userId}`;

    const queue = playbackQueues.get(channelId);
    if (queue) {
      const filtered = queue.filter((entry) => entry.userId !== userId);
      if (filtered.length > 0) {
        playbackQueues.set(channelId, filtered);
      } else {
        playbackQueues.delete(channelId);
      }
    }

    const active = activeSessions.get(sessionKey);
    if (active) {
      active.ffmpeg.kill();
      active.cleanup();
      activeSessions.delete(sessionKey);
      debugLog(`Stopped active intro on user:left_voice — channelId=${channelId}, userId=${userId}`);
    }
  });
}
