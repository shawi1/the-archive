// Achievements — quiet acknowledgements, not score. Each is a predicate over
// state + the current derived snapshot. Once earned, stays earned (across
// prestige? no — they live on state, which resets; but `fragments`/`totalRuns`
// based ones persist via those carried fields).

import type { GameState } from "./state";
import type { Derived } from "../data/content";

export interface AchievementDef {
  id: string;
  name: string;
  desc: string;
  test: (s: GameState, d: Derived) => boolean;
}

export const ACHIEVEMENTS: AchievementDef[] = [
  {
    id: "firstCard",
    name: "Accession",
    desc: "Catalog your first entry.",
    test: (s) => s.catalog >= 1,
  },
  {
    id: "kilobit",
    name: "A Thousand Bits",
    desc: "Ingest 1,000 raw data.",
    test: (s) => s.lifetimeData >= 1000,
  },
  {
    id: "firstAgent",
    name: "Not Alone",
    desc: "Bring a librarian sub-routine online.",
    test: (s) => (s.upgrades.agent ?? 0) >= 1,
  },
  {
    id: "phase2",
    name: "Make It Mean",
    desc: "Reach the Compression & Indexing phase.",
    test: (s) => s.phase >= 2,
  },
  {
    id: "compressed",
    name: "Toward Shannon",
    desc: "Reach a compression ratio of 4×.",
    test: (s) => s.compressionRatio >= 4,
  },
  {
    id: "entropyLimit",
    name: "At the Entropy Floor",
    desc: "Reach a compression ratio of 7.5× — near the theoretical limit.",
    test: (s) => s.compressionRatio >= 7.5,
  },
  {
    id: "deduped",
    name: "One True Line",
    desc: "Complete a full de-duplication sweep.",
    test: (s) => s.dedupeProgress >= 0.999,
  },
  {
    id: "graph100",
    name: "A Web of Things",
    desc: "Form 100 cross-links in the knowledge graph.",
    test: (s) => s.graphLinks >= 100,
  },
  {
    id: "understanding",
    name: "Condensation",
    desc: "Accumulate 1,000 Understanding.",
    test: (s) => s.lifetimeUnderstanding >= 1000,
  },
  {
    id: "phase3",
    name: "The Lights Dim",
    desc: "Reach the Decay & Preservation phase.",
    test: (s) => s.phase >= 3,
  },
  {
    id: "redundant",
    name: "Belt and Suspenders",
    desc: "Reach redundancy strength of 20.",
    test: (s) => s.redundancy >= 20,
  },
  {
    id: "bedrock",
    name: "Etched in Quartz",
    desc: "Lock 25% of the archive permanently to bedrock.",
    test: (s) => s.preservedFraction >= 0.25,
  },
  {
    id: "ending",
    name: "The Last Erg",
    desc: "Witness the ending — the lights go out.",
    test: (s) => s.phase >= 4,
  },
  {
    id: "carried",
    name: "A Fragment Carried Forward",
    desc: "Complete a prestige and carry a fragment forward.",
    test: (s) => s.totalRuns >= 1,
  },
  {
    id: "perfectist",
    name: "Almost Everything Held",
    desc: "End a run with over 90% of the archive surviving.",
    test: (s) => s.phase >= 4 && s.ending !== undefined && Math.max(s.preservedFraction, s.integrity) >= 0.9,
  },
];

/** Test all achievements against current state; mark newly earned. Returns
 *  the list of ids newly unlocked this call (for toast notifications). */
export function checkAchievements(s: GameState, d: Derived): string[] {
  const earned: string[] = [];
  for (const a of ACHIEVEMENTS) {
    if (!s.achievements[a.id] && a.test(s, d)) {
      s.achievements[a.id] = true;
      earned.push(a.id);
    }
  }
  return earned;
}
