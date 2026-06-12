// The single, serializable game state. Everything the game needs to resume
// lives here. Derived/computed values (rates, multipliers) are NOT stored —
// they are recomputed each tick in the loop. Keep this plain-data only.

export type Phase = 1 | 2 | 3 | 4; // 4 = ended

export interface GameState {
  version: number;
  startedAt: number; // epoch ms of first play (this prestige)
  lastTick: number; // epoch ms of last processed tick (for offline)
  totalPlayTime: number; // seconds, this run
  phase: Phase;
  endingShown: boolean;

  // --- Phase 1: Ingestion resources ---
  rawData: number; // unindexed bits/records pulled in
  storage: number; // bits currently stored (raw + compressed)
  storageCap: number; // base cap from acquired drives (upgrades add)
  energy: number; // power reserve
  energyCap: number;
  agents: number; // librarian sub-routines (automation workers)

  // --- Lifetime / catalog ---
  catalog: number; // total distinct entries cataloged (cards in the catalog)
  lifetimeData: number; // all raw data ever ingested
  lifetimeUnderstanding: number;

  // --- Phase 2: Compression / Indexing / Graph ---
  compressionRatio: number; // >=1; effective storage multiplier
  indexLevel: number; // retrieval speed / link efficiency
  understanding: number; // higher-tier resource from linked clusters
  graphNodes: number; // nodes placed in the knowledge graph
  graphLinks: number; // cross-links between nodes
  dedupeProgress: number; // 0..1 fraction of duplicates removed

  // --- Phase 3: Decay / Preservation ---
  integrity: number; // 0..1 — fraction of the archive intact (1 = pristine)
  redundancy: number; // parity copies / error-correction strength
  decayRate: number; // base bit-rot per second (grows in phase 3)
  preservedFraction: number; // locked-in fraction guaranteed to survive
  triageFocus: TriageFocus; // what we prioritize when power is scarce
  collapseStarted: boolean; // has the lights-out cascade begun

  // --- Purchases & meta ---
  upgrades: Record<string, number>; // id -> count owned
  unlockedUpgrades: Record<string, boolean>; // id -> ever revealed
  achievements: Record<string, boolean>;

  // --- Prestige ---
  fragments: number; // permanent meta-currency carried forward
  fragmentsThisRun: number; // earned, not yet committed
  totalRuns: number;

  // --- Final ending snapshot (set when the lights go out) ---
  ending?: EndingSnapshot;

  // --- Settings ---
  muted: boolean;
  buyMode: BuyMode;
}

export type TriageFocus = "understanding" | "breadth" | "balanced";
export type BuyMode = "x1" | "x10" | "max";

export interface EndingSnapshot {
  preservedUnderstanding: number;
  preservedCatalog: number;
  lostCatalog: number;
  finalIntegrity: number;
  finalCompression: number;
  graphNodes: number;
  graphLinks: number;
  fragmentsEarned: number;
  transmission: string; // the seed/final message
  survivedTitles: string[]; // sample of what made it
  lostTitles: string[]; // sample of what was lost
}

/** Construct a fresh state. `fragments` carries over from prestige. */
export function createState(fragments = 0, totalRuns = 0): GameState {
  const now = Date.now();
  // Each fragment grants a small permanent head start.
  const headStart = fragments;
  return {
    version: SAVE_VERSION,
    startedAt: now,
    lastTick: now,
    totalPlayTime: 0,
    phase: 1,
    endingShown: false,

    rawData: 0,
    storage: 0,
    storageCap: 256, // bits — starts small and intimate
    energy: 100,
    energyCap: 100,
    agents: 0,

    catalog: 0,
    lifetimeData: 0,
    lifetimeUnderstanding: 0,

    compressionRatio: 1,
    indexLevel: 0,
    understanding: 0,
    graphNodes: 0,
    graphLinks: 0,
    dedupeProgress: 0,

    integrity: 1,
    redundancy: 0,
    decayRate: 0,
    preservedFraction: 0,
    triageFocus: "balanced",
    collapseStarted: false,

    upgrades: {},
    unlockedUpgrades: {},
    achievements: {},

    fragments,
    fragmentsThisRun: 0,
    totalRuns,

    muted: false,
    buyMode: "x1",

    // Apply the prestige head start: a little starting raw data & storage.
    ...(headStart > 0
      ? {
          rawData: headStart * 40,
          storageCap: 256 + headStart * 256,
          energyCap: 100 + headStart * 20,
          energy: 100 + headStart * 20,
        }
      : {}),
  };
}

export const SAVE_VERSION = 1;
