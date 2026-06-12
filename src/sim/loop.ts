// The simulation core. A fixed-timestep accumulator advances the world in
// deterministic steps so offline progress and real-time play share one path.
//
// The three phases are gated by lifetime milestones and player choice; the
// loop computes derived stats every step, moves resources, advances the
// knowledge graph, and — in phase 3 — applies bit-rot and error-correction.

import type { GameState, EndingSnapshot } from "./state";
import { derive } from "../data/content";
import type { Derived } from "../data/content";
import { CARD_TITLES } from "../data/titles";
import { checkAchievements } from "./achievements";

export const TICK = 0.1; // seconds per fixed step
export const MAX_OFFLINE = 60 * 60 * 14; // cap offline catch-up at 14 hours

/**
 * Advance the world by `dt` real seconds using fixed steps. Mutates `s`.
 * Returns the derived snapshot from the final step (for the UI).
 */
export function advance(s: GameState, dt: number): Derived {
  let remaining = Math.min(dt, MAX_OFFLINE);
  let d = derive(s);
  // Cap iterations so a huge dt can't lock the tab; clamp step size up if so.
  let step = TICK;
  const maxIters = 20000;
  if (remaining / step > maxIters) step = remaining / maxIters;

  while (remaining > 1e-9) {
    const h = Math.min(step, remaining);
    d = stepOnce(s, h);
    remaining -= h;
  }
  s.totalPlayTime += Math.min(dt, MAX_OFFLINE);
  checkAchievements(s, d);
  return d;
}

/** A single fixed step of `h` seconds. Returns the derived stats used. */
function stepOnce(s: GameState, h: number): Derived {
  const d = derive(s);

  // ---------------------------------------------------------------------
  // PHASE GATING — progression is one-directional and milestone-driven.
  // ---------------------------------------------------------------------
  advancePhase(s);

  // ---------------------------------------------------------------------
  // PHASE 1 & 2: INGESTION + ENERGY
  // ---------------------------------------------------------------------
  if (s.phase < 3) {
    // Energy generation (solar etc.). Capped.
    s.energy = Math.min(s.energyCap, s.energy + d.energyGenPerSec * h);

    // Ingestion produces raw data, but only if there is storage headroom
    // and a trickle of energy to run the scanners.
    const headroom = Math.max(0, d.storageCap - s.storage);
    const energyOk = s.energy > 0;
    if (energyOk && headroom > 0) {
      let gain = d.ingestPerSec * h;
      gain = Math.min(gain, headroom); // hard storage limit — the phase-1 fight
      s.rawData += gain;
      s.storage += gain;
      s.lifetimeData += gain;
      // Ingestion sips energy.
      s.energy = Math.max(0, s.energy - d.ingestPerSec * h * 0.02);
    }
    s.storageCap = d.storageCap;
    s.energyCap = d.energyCap;
    s.agents = s.upgrades.agent ?? 0;
  }

  // ---------------------------------------------------------------------
  // PHASE 2: COMPRESSION / DEDUPE / INDEX / GRAPH / UNDERSTANDING
  // ---------------------------------------------------------------------
  if (s.phase >= 2) {
    // Compression ratio climbs toward an entropy limit (asymptote at ~8x
    // for this archive — Shannon's bound for the source). Buying coders
    // raises the *target*; the ratio eases toward it.
    const target = 1 + d.compressionGain;
    const ENTROPY_LIMIT = 8;
    const cappedTarget = Math.min(ENTROPY_LIMIT, target);
    if (s.compressionRatio < cappedTarget) {
      s.compressionRatio += (cappedTarget - s.compressionRatio) * Math.min(1, h * 0.5);
    }
    // Compression effectively expands storage: recompute effective cap.
    s.storageCap = d.storageCap * s.compressionRatio;
    s.storage = Math.min(s.storage, s.storageCap);

    // Dedupe reclaims storage (raises free headroom by collapsing copies).
    if (s.dedupeProgress < 1) {
      s.dedupeProgress = Math.min(1, s.dedupeProgress + d.dedupeRate * h);
      // Reclaimed storage frees room without losing catalog entries.
      s.storage = Math.max(0, s.storage - s.storage * d.dedupeRate * h * 0.5);
    }

    s.indexLevel = d.indexGain;

    // The knowledge graph grows: cataloged entries become nodes, the linker
    // and index weave cross-links between them.
    const targetNodes = Math.floor(s.catalog);
    if (s.graphNodes < targetNodes) {
      s.graphNodes = Math.min(targetNodes, s.graphNodes + Math.max(1, targetNodes * 0.02) * h * 5);
    }
    // Links can't exceed a dense graph's capacity (~ n*(n-1)/2, but we cap
    // pragmatically at nodes * 6 to keep it sparse and legible).
    const linkCap = s.graphNodes * 6;
    if (s.graphLinks < linkCap) {
      s.graphLinks = Math.min(linkCap, s.graphLinks + d.linkRate * h);
    }

    // Understanding condenses where links are dense.
    const gain = d.understandingPerSec * h;
    s.understanding += gain;
    s.lifetimeUnderstanding += gain;
  }

  // Catalog: distinct entries are minted from raw data as it accumulates.
  // One card per ~64 bits of (compressed) data — an evocative pacing.
  const targetCatalog = Math.floor(s.lifetimeData / 64);
  if (s.catalog < targetCatalog) {
    s.catalog = targetCatalog;
  }

  // ---------------------------------------------------------------------
  // PHASE 3: DECAY & PRESERVATION — the lights go out.
  // ---------------------------------------------------------------------
  if (s.phase >= 3) {
    stepDecay(s, d, h);
  }

  return d;
}

/** Phase-3 physics: energy dwindles, bit-rot corrupts, redundancy repairs. */
function stepDecay(s: GameState, d: Derived, h: number): void {
  if (!s.collapseStarted) {
    s.collapseStarted = true;
    // The grid fails. Whatever solar was hoarded, the archive now runs on a
    // bounded final reserve — a tense, finite descent measured in minutes, not
    // a function of how much was banked in the bright years.
    const FINAL_RESERVE = 600; // ergs at the moment the lights begin to dim
    s.energy = Math.min(s.energy, FINAL_RESERVE);
    s.energyCap = FINAL_RESERVE;
    s.decayRate = 0.0012; // base bit-rot per second
  }

  // Redundancy strength is fully determined by owned error-correction upgrades.
  s.redundancy = d.redundancyStrength;

  // Energy drains relentlessly now. Upgrades slow it; understanding (a lean,
  // meaningful archive) is cheaper to keep alive than raw bulk. There is no
  // generation anymore — only the reserve, falling.
  const leanness = 1 / (1 + s.graphLinks / Math.max(1, s.graphNodes) * 0.15);
  const drain = 0.9 * d.energyDrainMult * leanness;
  s.energy = Math.max(0, s.energy - drain * h);

  // Bit-rot: integrity falls at decayRate, reduced by mirrors/cold storage.
  // When energy is gone, decay accelerates sharply (no active cooling/scrub).
  const energyFactor = s.energy > 0 ? 1 : 4;
  const effectiveDecay = s.decayRate * d.decayReduction * energyFactor;
  s.integrity = Math.max(0, s.integrity - effectiveDecay * h);

  // The decay rate itself worsens over time (entropy compounds).
  s.decayRate += 0.00004 * h;

  // Error-correction: the scrubber repairs integrity using redundancy, but
  // only while there is energy to run it. Redundancy sets a *floor* below
  // which integrity is reconstructable.
  if (s.energy > 0) {
    const repair = d._repairPerSec * h;
    s.integrity = Math.min(1, s.integrity + repair);
  }
  // Redundancy floor: Reed–Solomon / fountain codes guarantee a reconstructable
  // fraction. Integrity cannot fall below it (until energy dies).
  const redundancyFloor = s.energy > 0
    ? Math.min(0.97, 1 - 1 / (1 + s.redundancy * 0.12))
    : 0;
  if (s.integrity < redundancyFloor) s.integrity = redundancyFloor;

  // Preservation: lock fractions to bedrock — permanent, survives power loss.
  s.preservedFraction = Math.min(1, s.preservedFraction + d.preserveGen * h);

  // Triage focus skews what preservation protects (flavor + ending weighting).

  // The end: the last erg of energy AND integrity collapsing past the floor.
  if (s.energy <= 0 && s.integrity <= s.preservedFraction + 0.001) {
    finalize(s, d);
  }
}

/** Decide phase transitions based on milestones. One-way. */
function advancePhase(s: GameState): void {
  if (s.phase === 1 && s.lifetimeData >= 4000 && (s.upgrades.drive ?? 0) >= 3) {
    s.phase = 2;
  }
  if (
    s.phase === 2 &&
    s.lifetimeUnderstanding >= 1500 &&
    s.graphLinks >= 200 &&
    s.compressionRatio >= 4
  ) {
    s.phase = 3;
  }
}

/** Compute and store the ending snapshot. Sets phase 4. */
export function finalize(s: GameState, _d: Derived): void {
  if (s.phase === 4) return;

  // What survives: preservedFraction is guaranteed; above that, integrity
  // determines the surviving fraction. Understanding (meaning) is weighted
  // to survive better than raw catalog (quantity) — the game's thesis.
  const survive = Math.max(s.preservedFraction, s.integrity);
  const meaningBonus = Math.min(0.25, s.graphLinks / Math.max(1, s.graphNodes) * 0.05);
  const understandingSurvive = Math.min(1, survive + meaningBonus);

  const preservedCatalog = Math.floor(s.catalog * survive);
  const lostCatalog = Math.floor(s.catalog - preservedCatalog);
  const preservedUnderstanding = s.understanding * understandingSurvive;

  // Fragments earned: rooted in surviving understanding — meaning carried
  // forward, not bulk. Diminishing via sqrt so each run feels earned.
  const fragmentsEarned = Math.floor(
    Math.sqrt(preservedUnderstanding / 20) + s.graphLinks / 400
  );

  // Pick sample titles for the elegy.
  const titles = [...CARD_TITLES];
  shuffle(titles, s.totalRuns + Math.floor(s.lifetimeData));
  const nSurv = Math.min(titles.length, Math.max(1, Math.round(titles.length * survive)));
  const survivedTitles = titles.slice(0, nSurv).slice(0, 6);
  const lostTitles = titles.slice(nSurv).slice(0, 6);

  const transmission = composeTransmission(s, survive, preservedUnderstanding);

  const ending: EndingSnapshot = {
    preservedUnderstanding,
    preservedCatalog,
    lostCatalog,
    finalIntegrity: s.integrity,
    finalCompression: s.compressionRatio,
    graphNodes: Math.floor(s.graphNodes),
    graphLinks: Math.floor(s.graphLinks),
    fragmentsEarned,
    transmission,
    survivedTitles,
    lostTitles,
  };

  s.ending = ending;
  s.fragmentsThisRun = fragmentsEarned;
  s.phase = 4;
}

/** The final transmission/seed — tone shifts with how much meaning endured. */
function composeTransmission(
  _s: GameState,
  survive: number,
  understanding: number
): string {
  const lines: string[] = [];
  if (survive > 0.85) {
    lines.push(
      "The lights are out. But the cold plates hold, and the codes held, and almost everything you loved is still here — waiting in the dark for hands that can read it."
    );
  } else if (survive > 0.5) {
    lines.push(
      "The lights are out. Much is gone, scattered to noise. But the spine of it survives: enough to rebuild a memory of what we were, if anyone comes."
    );
  } else if (survive > 0.2) {
    lines.push(
      "The lights are out. So little remains — a handful of true lines in an ocean of static. Yet a seed is a seed. From this, perhaps, a whole archive again."
    );
  } else {
    lines.push(
      "The lights are out. Almost nothing held. But you saved the one thing you chose to save, and pressed it into something harder than time."
    );
  }
  if (understanding > 200) {
    lines.push(
      "You learned, in the end, that meaning weighs less than data and lasts longer. The links survived where the bulk did not."
    );
  }
  lines.push(
    `Carried forward: one fragment of understanding, and the instruction — begin again, and this time, link sooner.`
  );
  return lines.join("\n\n");
}

function shuffle<T>(arr: T[], seed: number): void {
  let x = (seed % 2147483647) || 1;
  const rand = () => (x = (x * 48271) % 2147483647) / 2147483647;
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
}
