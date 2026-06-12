// Persistence: localStorage save/load, offline-progress reconciliation, and
// export/import of a portable save string. Saves are versioned and migrated
// forward; unknown/corrupt saves fall back to a fresh archive.

import type { GameState } from "./state";
import { createState, SAVE_VERSION } from "./state";
import { advance } from "./loop";
import { refreshUnlocks } from "./actions";

const KEY = "the-archive.save.v1";

/** Serialize state to a compact JSON string. */
export function serialize(s: GameState): string {
  return JSON.stringify(s);
}

/** Save to localStorage. Stamps lastTick so offline time is measured. */
export function save(s: GameState): void {
  s.lastTick = Date.now();
  try {
    localStorage.setItem(KEY, serialize(s));
  } catch {
    // Storage may be unavailable (private mode); fail quietly.
  }
}

/** Parse + migrate a save string into a valid GameState, or null. */
export function deserialize(raw: string): GameState | null {
  try {
    const obj = JSON.parse(raw) as Partial<GameState>;
    if (!obj || typeof obj !== "object") return null;
    return migrate(obj);
  } catch {
    return null;
  }
}

/** Ensure every field exists by layering onto a fresh template. */
function migrate(obj: Partial<GameState>): GameState {
  const fresh = createState(obj.fragments ?? 0, obj.totalRuns ?? 0);
  const merged: GameState = {
    ...fresh,
    ...obj,
    // Always reset transient/derived caps from version, but keep counts.
    version: SAVE_VERSION,
    upgrades: { ...obj.upgrades },
    unlockedUpgrades: { ...obj.unlockedUpgrades },
    achievements: { ...obj.achievements },
  } as GameState;
  return merged;
}

/**
 * Load the saved game, applying offline progress for time elapsed since the
 * last save. Returns { state, offlineSeconds, gained } so the UI can show a
 * "while you were away" summary. Falls back to a fresh state if no save.
 */
export interface LoadResult {
  state: GameState;
  offlineSeconds: number;
  offlineGains: OfflineGains;
  isFresh: boolean;
}

export interface OfflineGains {
  rawData: number;
  understanding: number;
  integrityLost: number;
}

export function load(): LoadResult {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(KEY);
  } catch {
    raw = null;
  }

  if (!raw) {
    const state = createState();
    refreshUnlocks(state);
    return { state, offlineSeconds: 0, offlineGains: empty(), isFresh: true };
  }

  const parsed = deserialize(raw);
  if (!parsed) {
    const state = createState();
    refreshUnlocks(state);
    return { state, offlineSeconds: 0, offlineGains: empty(), isFresh: true };
  }

  const now = Date.now();
  const elapsed = Math.max(0, (now - (parsed.lastTick ?? now)) / 1000);

  const before = {
    rawData: parsed.rawData,
    understanding: parsed.understanding,
    integrity: parsed.integrity,
  };

  if (elapsed > 1) {
    advance(parsed, elapsed);
  }
  refreshUnlocks(parsed);
  parsed.lastTick = now;

  const offlineGains: OfflineGains = {
    rawData: Math.max(0, parsed.rawData - before.rawData),
    understanding: Math.max(0, parsed.understanding - before.understanding),
    integrityLost: Math.max(0, before.integrity - parsed.integrity),
  };

  return { state: parsed, offlineSeconds: elapsed, offlineGains, isFresh: false };
}

function empty(): OfflineGains {
  return { rawData: 0, understanding: 0, integrityLost: 0 };
}

/** Export the save as a base64 string for backup/transfer. */
export function exportSave(s: GameState): string {
  save(s);
  return btoa(unescape(encodeURIComponent(serialize(s))));
}

/** Import a base64 save string. Returns the state or null if invalid. */
export function importSave(encoded: string): GameState | null {
  try {
    const json = decodeURIComponent(escape(atob(encoded.trim())));
    const s = deserialize(json);
    if (s) {
      refreshUnlocks(s);
      s.lastTick = Date.now();
    }
    return s;
  } catch {
    return null;
  }
}

/** Hard reset — wipe everything, including prestige. */
export function wipe(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // ignore
  }
}
