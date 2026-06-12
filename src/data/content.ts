// Data-driven content: upgrades, achievements, and the derived-stat model.
// Upgrades are the primary lever. Each upgrade has a cost curve, an effect
// (folded into `derive()`), an unlock predicate, and prose flavor.
//
// Resources used by costs: rawData, energy, understanding, fragments.
// Effects mutate a `Derived` accumulator that the loop reads each tick.

import type { GameState } from "../sim/state";

export type CostResource = "rawData" | "energy" | "understanding" | "storage";

export interface UpgradeCost {
  resource: CostResource;
  base: number;
  growth: number; // multiplicative per owned (e.g. 1.15)
}

export interface UpgradeDef {
  id: string;
  name: string;
  // Card-catalog "call number" — a typographic flourish.
  call: string;
  phase: 1 | 2 | 3;
  desc: string; // mechanical
  flavor: string; // literary
  costs: UpgradeCost[];
  max?: number; // cap on count (default Infinity)
  // Reveal when this returns true; once revealed it stays revealed.
  unlock: (s: GameState) => boolean;
  // One-line dynamic effect summary for tooltips.
  effect: (count: number) => string;
}

// ---------------------------------------------------------------------------
// Derived stats — recomputed every tick from owned upgrades + state.
// ---------------------------------------------------------------------------

export interface Derived {
  ingestPerSec: number; // raw data gained per second (passive)
  clickYield: number; // raw data per manual "Ingest" action
  storageCap: number;
  energyCap: number;
  energyGenPerSec: number; // positive = generating, used in phases 1-2
  agentEfficiency: number; // multiplier on agent ingestion
  compressionGain: number; // per-buy compression improvement
  indexGain: number;
  understandingPerSec: number; // passive understanding from graph
  linkRate: number; // links formed per second
  redundancyStrength: number; // resistance to decay (0..)
  decayReduction: number; // multiplier on decayRate (lower = better)
  preserveGen: number; // preservedFraction gained per sec in phase 3
  dedupeRate: number; // dedupe progress per sec
  understandingMult: number; // global multiplier on understanding value
  energyDrainMult: number; // phase-3 drain modifier (lower = better)
  _repairPerSec: number; // integrity repaired per second by the scrubber
}

function baseDerived(): Derived {
  return {
    ingestPerSec: 0,
    clickYield: 1,
    storageCap: 256,
    energyCap: 100,
    energyGenPerSec: 0,
    agentEfficiency: 1,
    compressionGain: 0,
    indexGain: 0,
    understandingPerSec: 0,
    linkRate: 0,
    redundancyStrength: 0,
    decayReduction: 1,
    preserveGen: 0,
    dedupeRate: 0,
    understandingMult: 1,
    energyDrainMult: 1,
    _repairPerSec: 0,
  };
}

// ---------------------------------------------------------------------------
// Upgrade catalog. 32 upgrades across three phases.
// ---------------------------------------------------------------------------

export const UPGRADES: UpgradeDef[] = [
  // ===================== PHASE 1: INGESTION =====================
  {
    id: "scanner",
    name: "Optical Scanner",
    call: "QA.001",
    phase: 1,
    desc: "+0.4 raw data / sec each.",
    flavor: "A patient eye that reads the brittle pages so you don't have to.",
    costs: [{ resource: "rawData", base: 12, growth: 1.13 }],
    unlock: () => true,
    effect: (c) => `+${(0.4 * c).toFixed(1)}/s ingestion`,
  },
  {
    id: "ocrArrays",
    name: "OCR Arrays",
    call: "QA.014",
    phase: 1,
    desc: "+150% to manual ingest yield each.",
    flavor: "Letters resolve out of stains and foxing, one glyph at a time.",
    costs: [{ resource: "rawData", base: 40, growth: 1.18 }],
    unlock: (s) => s.lifetimeData >= 30,
    effect: (c) => `manual ingest ×${(1 + 1.5 * c).toFixed(1)}`,
  },
  {
    id: "drive",
    name: "Cold Storage Array",
    call: "QA.027",
    phase: 1,
    desc: "+2,048 bits of storage capacity each.",
    flavor: "Spinning rust in a cold room, humming against forgetting.",
    costs: [{ resource: "rawData", base: 30, growth: 1.16 }],
    unlock: (s) => s.lifetimeData >= 20,
    effect: (c) => `+${2048 * c} storage cap`,
  },
  {
    id: "agent",
    name: "Librarian Sub-routine",
    call: "QA.040",
    phase: 1,
    desc: "An autonomous agent: +1.2 raw data / sec each (scaled by efficiency).",
    flavor: "A small, tireless mind that shelves through the long night.",
    costs: [{ resource: "rawData", base: 120, growth: 1.2 }],
    unlock: (s) => s.lifetimeData >= 120,
    effect: (c) => `${c} agents working`,
  },
  {
    id: "solar",
    name: "Reclaimed Solar Cell",
    call: "QA.052",
    phase: 1,
    desc: "+0.6 energy / sec and +60 energy cap each.",
    flavor: "Cracked panels salvaged from a roof, still drinking the sun.",
    costs: [{ resource: "rawData", base: 80, growth: 1.17 }],
    unlock: (s) => s.lifetimeData >= 80,
    effect: (c) => `+${(0.6 * c).toFixed(1)} energy/s, +${60 * c} cap`,
  },
  {
    id: "couriers",
    name: "Salvage Couriers",
    call: "QA.066",
    phase: 1,
    desc: "+0.9 raw data / sec each; boosts agent efficiency by 8% each.",
    flavor: "They return from dead libraries with satchels of water-warped paper.",
    costs: [{ resource: "rawData", base: 300, growth: 1.19 }],
    unlock: (s) => s.agents >= 3,
    effect: (c) => `+${(0.9 * c).toFixed(1)}/s, agents +${8 * c}%`,
  },
  {
    id: "feeds",
    name: "Sensor-Log Feeds",
    call: "QA.081",
    phase: 1,
    desc: "+4 raw data / sec each. The world still chatters, faintly.",
    flavor: "Weather stations, tide gauges, satellites no one switched off.",
    costs: [{ resource: "rawData", base: 1500, growth: 1.21 }],
    unlock: (s) => s.lifetimeData >= 2000,
    effect: (c) => `+${4 * c}/s ingestion`,
  },
  {
    id: "vault",
    name: "Deep Vault",
    call: "QA.097",
    phase: 1,
    desc: "×3 storage capacity each. Built into the bedrock.",
    flavor: "Below the frost line, where heat and war can't easily reach.",
    costs: [{ resource: "rawData", base: 5000, growth: 1.6 }],
    max: 12,
    unlock: (s) => s.lifetimeData >= 6000,
    effect: (c) => `storage cap ×${Math.pow(3, c)}`,
  },

  // ===================== PHASE 2: COMPRESSION / INDEX / GRAPH =====================
  {
    id: "huffman",
    name: "Huffman Coder",
    call: "Z.103",
    phase: 2,
    desc: "+0.18 compression ratio each (toward the entropy limit).",
    flavor: "Frequent words pay less; rare ones pay more. A fair economy of bits.",
    costs: [{ resource: "rawData", base: 4000, growth: 1.25 }],
    unlock: (s) => s.phase >= 2,
    effect: (c) => `compression +${(0.18 * c).toFixed(2)}`,
  },
  {
    id: "arithmetic",
    name: "Arithmetic Coding",
    call: "Z.118",
    phase: 2,
    desc: "+0.5 compression ratio each. Approaches Shannon's bound.",
    flavor: "The whole message becomes a single, impossibly precise number.",
    costs: [{ resource: "rawData", base: 25000, growth: 1.3 }],
    unlock: (s) => (s.upgrades.huffman ?? 0) >= 3,
    effect: (c) => `compression +${(0.5 * c).toFixed(2)}`,
  },
  {
    id: "dedup",
    name: "De-duplication Sweep",
    call: "Z.131",
    phase: 2,
    desc: "+40% dedupe speed each; recovers storage from copies.",
    flavor: "Ten thousand reprints of the same psalm collapse into one true line.",
    costs: [{ resource: "rawData", base: 12000, growth: 1.28 }],
    unlock: (s) => s.phase >= 2,
    effect: (c) => `dedupe rate ×${(1 + 0.4 * c).toFixed(1)}`,
  },
  {
    id: "btree",
    name: "B-Tree Index",
    call: "Z.144",
    phase: 2,
    desc: "+1 index level each. Faster retrieval; more links per second.",
    flavor: "A spine of pointers so any page is moments away from any other.",
    costs: [{ resource: "rawData", base: 18000, growth: 1.27 }],
    unlock: (s) => s.phase >= 2,
    effect: (c) => `index +${c}, links +${(c * 0.5).toFixed(1)}/s`,
  },
  {
    id: "linker",
    name: "Semantic Linker",
    call: "Z.158",
    phase: 2,
    desc: "+0.6 cross-links / sec each. Builds the knowledge graph.",
    flavor: "It notices that the recipe and the famine and the river are one story.",
    costs: [{ resource: "rawData", base: 30000, growth: 1.3 }],
    unlock: (s) => s.indexLevel >= 1,
    effect: (c) => `+${(0.6 * c).toFixed(1)} links/s`,
  },
  {
    id: "clusters",
    name: "Cluster Synthesis",
    call: "Z.172",
    phase: 2,
    desc: "+0.2 understanding / sec per linked region each.",
    flavor: "Where links grow dense, meaning condenses like dew.",
    costs: [{ resource: "understanding", base: 20, growth: 1.32 }],
    unlock: (s) => s.graphLinks >= 25,
    effect: (c) => `understanding +${(0.2 * c).toFixed(1)}/s`,
  },
  {
    id: "ontology",
    name: "Living Ontology",
    call: "Z.189",
    phase: 2,
    desc: "+25% to all understanding value each.",
    flavor: "A scaffolding of categories that lets a fact mean more than itself.",
    costs: [{ resource: "understanding", base: 60, growth: 1.5 }],
    max: 15,
    unlock: (s) => s.understanding >= 40,
    effect: (c) => `understanding value ×${(1 + 0.25 * c).toFixed(2)}`,
  },
  {
    id: "context",
    name: "Context Windows",
    call: "Z.203",
    phase: 2,
    desc: "Agents also generate understanding: +0.05/s each (per agent).",
    flavor: "Each sub-routine learns to read in paragraphs, then in arcs.",
    costs: [{ resource: "understanding", base: 120, growth: 1.45 }],
    unlock: (s) => s.understanding >= 120,
    effect: (c) => `+${(0.05 * c).toFixed(2)} understanding/s per agent`,
  },
  {
    id: "entropyCoder",
    name: "Asymmetric Numeral System",
    call: "Z.221",
    phase: 2,
    desc: "+1.2 compression ratio each. State-of-the-art coding.",
    flavor: "Speed and optimality at last reconciled, near the theoretical floor.",
    costs: [{ resource: "understanding", base: 250, growth: 1.55 }],
    unlock: (s) => s.compressionRatio >= 4,
    effect: (c) => `compression +${(1.2 * c).toFixed(1)}`,
  },

  // ===================== PHASE 3: PRESERVATION =====================
  {
    id: "parity",
    name: "Parity Blocks",
    call: "P.301",
    phase: 3,
    desc: "+1 redundancy each. Simple checksums catch single-bit rot.",
    flavor: "One extra bit per word, whispering: this is still what it was.",
    costs: [{ resource: "understanding", base: 80, growth: 1.4 }],
    unlock: (s) => s.phase >= 3,
    effect: (c) => `redundancy +${c}`,
  },
  {
    id: "reedsolomon",
    name: "Reed–Solomon Coding",
    call: "P.317",
    phase: 3,
    desc: "+3 redundancy each; reconstructs whole lost blocks.",
    flavor: "Even if a quarter of the page burns, the words can be rebuilt entire.",
    costs: [{ resource: "understanding", base: 220, growth: 1.5 }],
    unlock: (s) => (s.upgrades.parity ?? 0) >= 3,
    effect: (c) => `redundancy +${3 * c}`,
  },
  {
    id: "mirrors",
    name: "Distributed Mirrors",
    call: "P.332",
    phase: 3,
    desc: "−12% decay rate each. Copies in distant, colder places.",
    flavor: "A twin archive beneath a mountain, and another in deep ocean cold.",
    costs: [{ resource: "understanding", base: 300, growth: 1.55 }],
    max: 18,
    unlock: (s) => s.phase >= 3,
    effect: (c) => `decay ×${Math.pow(0.88, c).toFixed(3)}`,
  },
  {
    id: "scrub",
    name: "Integrity Scrubber",
    call: "P.348",
    phase: 3,
    desc: "Continuously repairs: +0.4% integrity / sec each (uses redundancy).",
    flavor: "It walks the stacks at night, comparing every copy against its kin.",
    costs: [{ resource: "understanding", base: 400, growth: 1.5 }],
    unlock: (s) => s.redundancy >= 4,
    effect: (c) => `+${(0.4 * c).toFixed(1)}% integrity/s`,
  },
  {
    id: "lowpower",
    name: "Low-Power Dormancy",
    call: "P.364",
    phase: 3,
    desc: "−15% energy drain each. The archive learns to sleep.",
    flavor: "Systems dim themselves, dreaming only of the most-asked questions.",
    costs: [{ resource: "understanding", base: 350, growth: 1.5 }],
    max: 12,
    unlock: (s) => s.phase >= 3,
    effect: (c) => `energy drain ×${Math.pow(0.85, c).toFixed(3)}`,
  },
  {
    id: "preserve",
    name: "Lock to Bedrock",
    call: "P.381",
    phase: 3,
    desc: "+0.3% guaranteed-preserved fraction / sec each.",
    flavor: "Etched into nickel plates, into quartz, into things that outlast power.",
    costs: [{ resource: "understanding", base: 600, growth: 1.6 }],
    unlock: (s) => s.redundancy >= 10,
    effect: (c) => `+${(0.3 * c).toFixed(1)}% preserved/s`,
  },
  {
    id: "fountain",
    name: "Fountain Codes",
    call: "P.398",
    phase: 3,
    desc: "+5 redundancy each; rateless — endless parity from any fragment.",
    flavor: "From a few surviving drops, the whole river can be poured again.",
    costs: [{ resource: "understanding", base: 1200, growth: 1.65 }],
    unlock: (s) => s.redundancy >= 18,
    effect: (c) => `redundancy +${5 * c}`,
  },
  {
    id: "coldlatch",
    name: "Cryo-Latch Vault",
    call: "P.414",
    phase: 3,
    desc: "−10% decay and +0.2% preserved/s each.",
    flavor: "At the temperature of the void, even rust forgets how to spread.",
    costs: [{ resource: "understanding", base: 2000, growth: 1.7 }],
    max: 10,
    unlock: (s) => s.preservedFraction >= 0.1,
    effect: (c) => `decay ×${Math.pow(0.9, c).toFixed(3)}, +${(0.2 * c).toFixed(1)}% preserved/s`,
  },

  // ===================== META / PRESTIGE-FUNDED =====================
  {
    id: "seedbank",
    name: "Seed-Bank Protocol",
    call: "M.901",
    phase: 1,
    desc: "Uses Fragments. +1 base agent efficiency multiplier each. Permanent-feeling.",
    flavor: "What you carried forward teaches the new archive how to begin.",
    costs: [{ resource: "rawData", base: 1, growth: 1 }], // gated by fragments below
    unlock: (s) => s.fragments >= 1,
    effect: (c) => `agent efficiency +${(0.5 * c).toFixed(1)}`,
  },
];

// ---------------------------------------------------------------------------
// Compute the cost of the next `n` levels of an upgrade for each resource.
// Returns a map resource -> total cost.
// ---------------------------------------------------------------------------

export function upgradeCost(
  def: UpgradeDef,
  owned: number,
  quantity: number
): Record<string, number> {
  const totals: Record<string, number> = {};
  for (const c of def.costs) {
    let sum = 0;
    for (let i = 0; i < quantity; i++) {
      sum += c.base * Math.pow(c.growth, owned + i);
    }
    totals[c.resource] = (totals[c.resource] ?? 0) + sum;
  }
  return totals;
}

/** How many of `def` can be afforded right now (capped & by available res). */
export function maxAffordable(def: UpgradeDef, s: GameState): number {
  const owned = s.upgrades[def.id] ?? 0;
  const cap = def.max ?? Infinity;
  let n = 0;
  // Geometric-ish; just iterate, bounded.
  while (owned + n < cap && n < 100000) {
    const cost = upgradeCost(def, owned, n + 1);
    if (!canAfford(cost, s)) break;
    n++;
  }
  return n;
}

export function canAfford(cost: Record<string, number>, s: GameState): boolean {
  for (const r in cost) {
    if (resourceAmount(s, r as CostResource) < cost[r]) return false;
  }
  return true;
}

export function resourceAmount(s: GameState, r: CostResource): number {
  switch (r) {
    case "rawData":
      return s.rawData;
    case "energy":
      return s.energy;
    case "understanding":
      return s.understanding;
    case "storage":
      return s.storage;
  }
}

// ---------------------------------------------------------------------------
// The big one: derive all per-tick stats from owned upgrades + state.
// ---------------------------------------------------------------------------

export function derive(s: GameState): Derived {
  const d = baseDerived();
  const u = s.upgrades;
  const own = (id: string) => u[id] ?? 0;

  // Prestige fragments give a flat global production multiplier.
  const fragMult = 1 + s.fragments * 0.05;

  // ---- Phase 1 ----
  d.ingestPerSec += 0.4 * own("scanner");
  d.ingestPerSec += 0.9 * own("couriers");
  d.ingestPerSec += 4 * own("feeds");

  d.clickYield = 1 + 1.5 * own("ocrArrays");

  d.storageCap = 256 + 2048 * own("drive");
  d.storageCap *= Math.pow(3, own("vault"));

  d.energyCap = 100 + 60 * own("solar");
  d.energyGenPerSec = 0.6 * own("solar");

  d.agentEfficiency = 1 + 0.08 * own("couriers") + 0.5 * own("seedbank");

  // Agents ingest raw data, scaled by efficiency.
  const agents = own("agent");
  d.ingestPerSec += agents * 1.2 * d.agentEfficiency;

  // ---- Phase 2 ----
  d.compressionGain =
    0.18 * own("huffman") + 0.5 * own("arithmetic") + 1.2 * own("entropyCoder");
  d.indexGain = own("btree");
  d.dedupeRate = (0.01 + 0.01 * own("dedup")) * (1 + 0.4 * own("dedup"));

  d.linkRate = 0.6 * own("linker") + 0.5 * own("btree");
  // Meaning condenses spontaneously where links grow dense — this baseline
  // trickle (active in phase 2+) lets the player earn their first Understanding
  // before they can afford the understanding-priced synthesis upgrades.
  if (s.phase >= 2) {
    d.understandingPerSec += 0.02 * Math.floor(s.graphLinks / 10);
  }
  d.understandingPerSec +=
    0.2 * own("clusters") * Math.max(1, Math.floor(s.graphLinks / 10));
  d.understandingPerSec += 0.05 * own("context") * agents;

  d.understandingMult = (1 + 0.25 * own("ontology")) * fragMult;

  // ---- Phase 3 ----
  d.redundancyStrength =
    own("parity") + 3 * own("reedsolomon") + 5 * own("fountain");
  d.decayReduction =
    Math.pow(0.88, own("mirrors")) * Math.pow(0.9, own("coldlatch"));
  d.preserveGen =
    0.003 * own("preserve") + 0.002 * own("coldlatch");
  d.energyDrainMult = Math.pow(0.85, own("lowpower"));

  // Integrity scrubber: repair rate scaled by available redundancy.
  const scrub = own("scrub");
  d._repairPerSec = 0.004 * scrub * Math.min(1, s.redundancy / 5 + 0.2);

  // Apply global fragment multiplier to production-type stats.
  d.ingestPerSec *= fragMult;
  d.understandingPerSec *= d.understandingMult;
  d.linkRate *= fragMult;

  return d;
}
