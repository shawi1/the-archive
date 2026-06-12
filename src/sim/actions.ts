// Player actions: manual ingest, buying upgrades (x1/x10/max), choosing a
// triage focus, and prestige (carrying a fragment forward). These are the only
// ways the player mutates state directly; the loop does the rest.

import type { GameState, BuyMode, TriageFocus } from "./state";
import { createState } from "./state";
import {
  UPGRADES,
  upgradeCost,
  maxAffordable,
  canAfford,
  derive,
  resourceAmount,
} from "../data/content";
import type { UpgradeDef, CostResource } from "../data/content";

/** Manual ingest action — the click. Yields raw data per clickYield, bounded
 *  by storage headroom. Returns the amount actually gained. */
export function ingestClick(s: GameState): number {
  if (s.phase >= 3) return 0; // no more pulling in once the world is dark
  const d = derive(s);
  const headroom = Math.max(0, s.storageCap - s.storage);
  const gain = Math.min(d.clickYield, headroom);
  if (gain <= 0) return 0;
  s.rawData += gain;
  s.storage += gain;
  s.lifetimeData += gain;
  return gain;
}

/** Quantity implied by a buy mode for a given upgrade. */
export function quantityFor(def: UpgradeDef, s: GameState, mode: BuyMode): number {
  if (mode === "x1") return 1;
  if (mode === "x10") return 10;
  return Math.max(1, maxAffordable(def, s));
}

/** Spend resources for a cost map. Assumes affordability already checked. */
function spend(cost: Record<string, number>, s: GameState): void {
  for (const r in cost) {
    deduct(s, r as CostResource, cost[r]);
  }
}

function deduct(s: GameState, r: CostResource, amt: number): void {
  switch (r) {
    case "rawData":
      s.rawData = Math.max(0, s.rawData - amt);
      s.storage = Math.max(0, s.storage - amt); // raw data lives in storage
      break;
    case "energy":
      s.energy = Math.max(0, s.energy - amt);
      break;
    case "understanding":
      s.understanding = Math.max(0, s.understanding - amt);
      break;
    case "storage":
      s.storage = Math.max(0, s.storage - amt);
      break;
  }
}

/**
 * Attempt to buy `def`. Respects buy mode and the max cap. Special-cases the
 * fragment-funded "seedbank" upgrade. Returns the number actually bought.
 */
export function buyUpgrade(s: GameState, def: UpgradeDef, mode: BuyMode): number {
  const owned = s.upgrades[def.id] ?? 0;
  const cap = def.max ?? Infinity;
  if (owned >= cap) return 0;

  // Fragment-funded meta upgrade: costs 1 fragment per level.
  if (def.id === "seedbank") {
    let bought = 0;
    const want = mode === "x1" ? 1 : mode === "x10" ? 10 : s.fragments;
    while (bought < want && s.fragments >= 1 && owned + bought < cap) {
      s.fragments -= 1;
      bought++;
    }
    if (bought > 0) s.upgrades[def.id] = owned + bought;
    return bought;
  }

  let want = quantityFor(def, s, mode);
  want = Math.min(want, cap - owned);
  if (want <= 0) return 0;

  // For x10 we still require full affordability; clamp down if not affordable.
  let qty = want;
  while (qty > 0) {
    const cost = upgradeCost(def, owned, qty);
    if (canAfford(cost, s)) {
      spend(cost, s);
      s.upgrades[def.id] = owned + qty;
      return qty;
    }
    qty--;
  }
  return 0;
}

/** Whether at least one of `def` is affordable+available right now. */
export function canBuy(s: GameState, def: UpgradeDef): boolean {
  const owned = s.upgrades[def.id] ?? 0;
  if (owned >= (def.max ?? Infinity)) return false;
  if (def.id === "seedbank") return s.fragments >= 1;
  return canAfford(upgradeCost(def, owned, 1), s);
}

/** Reveal logic: mark any upgrade whose unlock predicate now passes. */
export function refreshUnlocks(s: GameState): void {
  for (const def of UPGRADES) {
    if (!s.unlockedUpgrades[def.id] && def.unlock(s)) {
      s.unlockedUpgrades[def.id] = true;
    }
  }
}

export function setTriage(s: GameState, focus: TriageFocus): void {
  s.triageFocus = focus;
}

/** Whether prestige is available (run has ended). */
export function canPrestige(s: GameState): boolean {
  return s.phase >= 4 && s.fragmentsThisRun > 0;
}

/**
 * Prestige: commit the fragments earned this run and begin a new archive,
 * carrying the total fragment count (and run count) forward.
 */
export function doPrestige(s: GameState): GameState {
  const totalFragments = s.fragments + s.fragmentsThisRun;
  const next = createState(totalFragments, s.totalRuns + 1);
  // Achievements & meta persist conceptually by being re-tested; but we keep
  // the earned achievement record across runs so the elegy of progress holds.
  next.achievements = { ...s.achievements };
  refreshUnlocks(next);
  return next;
}

/** Helper for UI: a per-resource affordability check for arbitrary costs. */
export function affordEach(
  s: GameState,
  cost: Record<string, number>
): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  for (const r in cost) {
    out[r] = resourceAmount(s, r as CostResource) >= cost[r];
  }
  return out;
}
