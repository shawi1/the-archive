// Entry point. Loads (or creates) the game, wires the UI + audio, and runs the
// real-time loop: a requestAnimationFrame driver feeding the fixed-timestep
// simulation, with autosave and the central catalog render.

import "./styles.css";
import type { GameState } from "./sim/state";
import { advance, finalize } from "./sim/loop";
import { derive } from "./data/content";
import type { UpgradeDef } from "./data/content";
import {
  ingestClick,
  buyUpgrade,
  setTriage,
  doPrestige,
  refreshUnlocks,
} from "./sim/actions";
import { checkAchievements, ACHIEVEMENTS } from "./sim/achievements";
import { load, save, exportSave, importSave, wipe } from "./sim/save";
import { createState } from "./sim/state";
import { UI } from "./ui/ui";
import { CatalogRenderer } from "./ui/catalog";
import { audio } from "./audio/audio";
import type { BuyMode, TriageFocus } from "./sim/state";

let state: GameState;
let ui: UI;
let catalog: CatalogRenderer;
let lastFrame = performance.now();
let lastSave = 0;
let endingTriggered = false;

function boot(): void {
  const result = load();
  state = result.state;

  const root = document.getElementById("app")!;
  ui = new UI(root, {
    onIngest: () => {
      const g = ingestClick(state);
      if (g > 0) audio.rustle();
      afterChange();
    },
    onBuy: (def: UpgradeDef) => {
      const n = buyUpgrade(state, def, state.buyMode);
      if (n > 0) {
        audio.key();
        refreshUnlocks(state);
      }
      afterChange();
    },
    onSetBuyMode: (m: BuyMode) => { state.buyMode = m; ui.update(state); },
    onSetTriage: (f: TriageFocus) => { setTriage(state, f); ui.update(state); },
    onPrestige: () => {
      state = doPrestige(state);
      catalog.reset();
      endingTriggered = false;
      save(state);
      ui.update(state);
      ui.toast("A new archive begins. The fragment is folded into its first pages.", "achievement");
    },
    onExport: () => {
      const code = exportSave(state);
      navigator.clipboard?.writeText(code).then(
        () => ui.toast("Save copied to clipboard."),
        () => prompt("Copy your save:", code)
      );
    },
    onImport: () => {
      const code = prompt("Paste a save string to import (this replaces your current archive):");
      if (!code) return;
      const s = importSave(code);
      if (s) {
        state = s;
        catalog.reset();
        save(state);
        ui.update(state);
        ui.toast("Save imported.");
      } else {
        ui.toast("That save could not be read.", "achievement");
      }
    },
    onToggleMute: () => {
      state.muted = !state.muted;
      document.body.dataset.muted = state.muted ? "1" : "0";
      audio.setMuted(state.muted);
      if (!state.muted) audio.startAmbient();
      save(state);
    },
    onHardReset: () => {
      wipe();
      state = createState();
      refreshUnlocks(state);
      catalog.reset();
      endingTriggered = false;
      ui.update(state);
      ui.toast("The archive is empty again.");
    },
  });

  catalog = new CatalogRenderer(ui.canvas);
  document.body.dataset.muted = state.muted ? "1" : "0";

  // Audio must wait for a user gesture; start the ambient hum on first input.
  const startAudio = () => {
    if (!state.muted) audio.startAmbient();
    window.removeEventListener("pointerdown", startAudio);
    window.removeEventListener("keydown", startAudio);
  };
  window.addEventListener("pointerdown", startAudio);
  window.addEventListener("keydown", startAudio);

  // Offline summary.
  if (!result.isFresh && result.offlineSeconds > 60) {
    ui.showOffline(result.offlineSeconds, result.offlineGains);
  }

  ui.update(state);

  // If the run already ended (loaded into a finished state), show the elegy.
  if (state.phase >= 4 && state.ending && !state.endingShown) {
    triggerEnding();
  }

  lastFrame = performance.now();
  requestAnimationFrame(frame);

  // Save on tab hide / unload.
  window.addEventListener("visibilitychange", () => {
    if (document.hidden) save(state);
  });
  window.addEventListener("beforeunload", () => save(state));
}

function afterChange(): void {
  detectAchievements();
  ui.update(state);
}

let lastAchSet: Set<string> = new Set();
function detectAchievements(): void {
  const d = derive(state);
  const newly = checkAchievements(state, d);
  for (const id of newly) {
    if (lastAchSet.has(id)) continue;
    lastAchSet.add(id);
    const a = ACHIEVEMENTS.find((x) => x.id === id);
    if (a) {
      ui.achievementToast(a.name, a.desc);
      audio.chime();
    }
  }
}

function triggerEnding(): void {
  if (endingTriggered) return;
  endingTriggered = true;
  state.endingShown = true;
  audio.lightsOut();
  ui.showEnding(state);
  save(state);
}

function frame(now: number): void {
  const dt = Math.min(1, (now - lastFrame) / 1000); // clamp big jumps (tab switch)
  lastFrame = now;

  if (state.phase < 4) {
    advance(state, dt);
    detectAchievements();

    // Drive the audio decay tone in phase 3.
    if (state.phase >= 3) {
      audio.setDecay(state.energy / Math.max(1, state.energyCap || 100));
    }

    // Did the run just end?
    if (state.phase >= 4 || (state.phase === 3 && state.energy <= 0 && state.integrity <= state.preservedFraction + 0.001)) {
      if (state.phase < 4) finalize(state, derive(state));
      triggerEnding();
    }
  }

  ui.update(state);
  catalog.render(state, dt);

  // Autosave every 8 seconds.
  if (now - lastSave > 8000) {
    save(state);
    lastSave = now;
  }

  requestAnimationFrame(frame);
}

boot();
