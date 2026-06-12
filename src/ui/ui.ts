// The DOM UI. Builds the static shell once, then patches dynamic text/state
// each frame. The interface is a terminal/library: a header masthead, a left
// rail of resources + phase indicators, the central catalog canvas, and a
// right rail of upgrades (the card-catalog drawers). Plus modals: ending,
// settings, offline summary, and toasts.

import type { GameState } from "../sim/state";
import { derive } from "../data/content";
import {
  UPGRADES,
  upgradeCost,
} from "../data/content";
import type { UpgradeDef, Derived } from "../data/content";
import {
  canBuy,
  quantityFor,
  affordEach,
} from "../sim/actions";
import { ACHIEVEMENTS } from "../sim/achievements";
import { fmt, fmtInt, pct, fmtRate, fmtTime } from "../sim/format";
import type { BuyMode, TriageFocus } from "../sim/state";

export interface UICallbacks {
  onIngest: () => void;
  onBuy: (def: UpgradeDef) => void;
  onSetBuyMode: (m: BuyMode) => void;
  onSetTriage: (f: TriageFocus) => void;
  onPrestige: () => void;
  onExport: () => void;
  onImport: () => void;
  onToggleMute: () => void;
  onHardReset: () => void;
}

const PHASE_NAMES = ["", "I · Ingestion", "II · Compression & Indexing", "III · Decay & Preservation", "IV · The Last Erg"];

export class UI {
  private root: HTMLElement;
  private cb: UICallbacks;
  private upgradeEls = new Map<string, HTMLElement>();
  private toastHost: HTMLElement;
  private lastState: GameState | null = null;
  canvas!: HTMLCanvasElement;

  // cached dynamic element refs
  private el: Record<string, HTMLElement> = {};

  constructor(root: HTMLElement, cb: UICallbacks) {
    this.root = root;
    this.cb = cb;
    this.toastHost = document.createElement("div");
    this.toastHost.className = "toast-host";
    this.buildShell();
    document.body.appendChild(this.toastHost);
  }

  private ref(id: string): HTMLElement {
    return this.el[id];
  }

  private buildShell(): void {
    this.root.innerHTML = "";
    this.root.className = "archive-root";

    // --- Masthead ---
    const head = div("masthead");
    head.innerHTML = `
      <div class="title-block">
        <h1>THE ARCHIVE</h1>
        <p class="subtitle">a record kept against the dark</p>
      </div>`;
    const phaseBadge = div("phase-badge");
    this.el.phaseBadge = phaseBadge;
    head.appendChild(phaseBadge);
    const tools = div("tools");
    tools.appendChild(button("settings-btn", "⚙ settings", () => this.openSettings()));
    head.appendChild(tools);
    this.root.appendChild(head);

    // --- Main grid ---
    const main = div("main-grid");

    // LEFT RAIL: resources + phase status
    const left = div("rail left-rail");
    left.appendChild(this.buildResourcePanel());
    left.appendChild(this.buildStatusPanel());
    main.appendChild(left);

    // CENTER: the catalog canvas + ingest action
    const center = div("center");
    const canvasWrap = div("canvas-wrap");
    this.canvas = document.createElement("canvas");
    this.canvas.className = "catalog-canvas";
    canvasWrap.appendChild(this.canvas);
    const overlay = div("canvas-overlay");
    this.el.canvasOverlay = overlay;
    canvasWrap.appendChild(overlay);
    center.appendChild(canvasWrap);

    const ingestRow = div("ingest-row");
    const ingestBtn = button("ingest-btn", "⛭ Ingest Knowledge", () => this.cb.onIngest());
    this.el.ingestBtn = ingestBtn;
    ingestRow.appendChild(ingestBtn);
    const ingestNote = div("ingest-note");
    this.el.ingestNote = ingestNote;
    ingestRow.appendChild(ingestNote);
    center.appendChild(ingestRow);
    main.appendChild(center);

    // RIGHT RAIL: the upgrade catalog drawers
    const right = div("rail right-rail");
    const buyModeRow = div("buymode-row");
    (["x1", "x10", "max"] as BuyMode[]).forEach((m) => {
      const b = button(`bm-${m}`, m, () => this.cb.onSetBuyMode(m));
      b.dataset.mode = m;
      buyModeRow.appendChild(b);
    });
    this.el.buyModeRow = buyModeRow;
    right.appendChild(buyModeRow);

    const drawers = div("drawers");
    this.el.drawers = drawers;
    for (const def of UPGRADES) {
      const card = this.buildUpgradeCard(def);
      this.upgradeEls.set(def.id, card);
      drawers.appendChild(card);
    }
    right.appendChild(drawers);
    main.appendChild(right);

    this.root.appendChild(main);

    // Footer
    const foot = div("footer");
    foot.innerHTML = `<span>entropy vs. redundancy · quantity vs. meaning</span><span class="ach-count" data-ach></span>`;
    foot.querySelector("[data-ach]")?.addEventListener("click", () => this.openAchievements());
    this.el.footer = foot;
    this.el.achCount = foot.querySelector("[data-ach]") as HTMLElement;
    this.root.appendChild(foot);
  }

  private openAchievements(): void {
    const s = this.lastState;
    if (!s) return;
    const rows = ACHIEVEMENTS.map((a) => {
      const got = s.achievements[a.id];
      return `<div class="ach-row ${got ? "earned" : ""}"><span class="ach-mark">${got ? "✦" : "·"}</span><div><strong>${got ? a.name : "—"}</strong><br/><span class="ach-desc">${a.desc}</span></div></div>`;
    }).join("");
    this.modal(
      `Acknowledgements · ${this.achievementsSummary(s)}`,
      `<div class="ach-list">${rows}</div>`,
      [["Close", () => this.closeModal()]]
    );
  }

  private buildResourcePanel(): HTMLElement {
    const p = panel("Holdings");
    const body = div("panel-body");
    const rows: Array<[string, string, string]> = [
      ["rawData", "Raw Data", "Unindexed records pulled in. The bulk of the archive — quantity, not yet meaning."],
      ["storage", "Storage", "Bits in use vs. capacity. Compression and de-duplication stretch it; ingestion stalls when full."],
      ["energy", "Energy", "Power reserve. Generated by solar in the bright years; in phase 3 it only falls, and with it the lights."],
      ["understanding", "Understanding", "Meaning condensed from a dense knowledge graph. Survives bit-rot better than raw data, and funds preservation."],
      ["catalog", "Cards Cataloged", "Distinct entries — the index cards in the drawers. One card per ~64 bits of data."],
      ["compression", "Compression", "Effective storage multiplier, climbing toward the ~8× entropy limit (Shannon's bound for this source)."],
      ["fragments", "Fragments", "Permanent meta-currency carried across runs. Earned mostly from surviving understanding. Each grants a small head start."],
    ];
    for (const [id, label, tip] of rows) {
      const row = div("res-row");
      row.dataset.res = id;
      row.title = tip;
      const l = div("res-label");
      l.textContent = label;
      const v = div("res-val");
      this.el["res_" + id] = v;
      const bar = div("res-bar");
      const fill = div("res-fill");
      this.el["bar_" + id] = fill;
      bar.appendChild(fill);
      const rate = div("res-rate");
      this.el["rate_" + id] = rate;
      row.appendChild(l);
      row.appendChild(v);
      row.appendChild(rate);
      row.appendChild(bar);
      body.appendChild(row);
    }
    p.appendChild(body);
    return p;
  }

  private buildStatusPanel(): HTMLElement {
    const p = panel("Status");
    const body = div("panel-body status-body");
    this.el.statusBody = body;
    p.appendChild(body);
    return p;
  }

  private buildUpgradeCard(def: UpgradeDef): HTMLElement {
    const card = div("upgrade-card");
    card.dataset.phase = String(def.phase);
    card.title = `${def.call} · ${def.name}\n${def.desc}`;
    const head = div("uc-head");
    head.innerHTML = `<span class="uc-call">${def.call}</span><span class="uc-name">${def.name}</span><span class="uc-count" data-count></span>`;
    const desc = div("uc-desc");
    desc.textContent = def.desc;
    const flavor = div("uc-flavor");
    flavor.textContent = def.flavor;
    const effect = div("uc-effect");
    const cost = div("uc-cost");
    const buyBtn = button("uc-buy", "acquire", () => this.cb.onBuy(def));
    card.appendChild(head);
    card.appendChild(desc);
    card.appendChild(effect);
    card.appendChild(cost);
    card.appendChild(buyBtn);
    card.appendChild(flavor);
    // store refs
    (card as any)._refs = { count: head.querySelector("[data-count]"), effect, cost, buyBtn };
    return card;
  }

  // -----------------------------------------------------------------------
  // Per-frame update.
  // -----------------------------------------------------------------------
  update(s: GameState): void {
    this.lastState = s;
    const d = derive(s);

    // Achievements count in footer.
    if (this.el.achCount) this.el.achCount.textContent = `acknowledgements ${this.achievementsSummary(s)}`;

    // Phase badge
    this.ref("phaseBadge").textContent = PHASE_NAMES[s.phase] || "";
    this.ref("phaseBadge").dataset.phase = String(s.phase);
    document.body.dataset.phase = String(s.phase);

    // Resources
    this.setRes("rawData", s.rawData, undefined, d.ingestPerSec);
    this.setRes("storage", s.storage, s.storageCap, undefined, true);
    this.setRes(
      "energy",
      s.energy,
      s.energyCap,
      s.phase >= 3 ? -energyDrain(s, d) : d.energyGenPerSec,
      true
    );
    this.setRes("understanding", s.understanding, undefined, d.understandingPerSec * d.understandingMult);
    this.setRes("catalog", s.catalog);
    this.ref("res_compression").textContent = s.compressionRatio.toFixed(2) + "×";
    this.ref("bar_compression").style.width = pct(Math.min(1, s.compressionRatio / 8), 0);
    this.ref("rate_compression").textContent = s.compressionRatio >= 7.9 ? "at entropy limit" : "";
    this.ref("res_fragments").textContent = fmtInt(s.fragments);
    this.ref("rate_fragments").textContent = s.fragmentsThisRun > 0 ? `+${fmtInt(s.fragmentsThisRun)} pending` : "";

    // Hide rows not yet relevant.
    toggleRow(this.root, "understanding", s.phase >= 2 || s.understanding > 0);
    toggleRow(this.root, "compression", s.phase >= 2);
    toggleRow(this.root, "fragments", s.fragments > 0 || s.totalRuns > 0);

    // Status panel
    this.updateStatus(s, d);

    // Ingest button
    const headroom = s.storageCap - s.storage;
    const ib = this.ref("ingestBtn") as HTMLButtonElement;
    if (s.phase >= 3) {
      ib.style.display = "none";
    } else {
      ib.style.display = "";
      (ib as HTMLButtonElement).disabled = headroom <= 0;
      this.ref("ingestNote").textContent =
        headroom <= 0
          ? "storage full — compress or expand capacity"
          : `+${fmt(d.clickYield)} per pull · ${pct(s.storage / s.storageCap, 0)} full`;
    }

    // Buy mode highlight
    this.ref("buyModeRow").querySelectorAll("button").forEach((b) => {
      (b as HTMLElement).classList.toggle("active", (b as HTMLElement).dataset.mode === s.buyMode);
    });

    // Upgrades
    for (const def of UPGRADES) {
      this.updateUpgrade(def, s);
    }

    // Canvas overlay text (phase-specific framing)
    this.updateOverlay(s);
  }

  private setRes(
    id: string,
    val: number,
    cap?: number,
    rate?: number,
    showBar = false
  ): void {
    const valEl = this.el["res_" + id];
    if (valEl) {
      valEl.textContent = cap !== undefined ? `${fmt(val)} / ${fmt(cap)}` : fmt(val);
    }
    const rateEl = this.el["rate_" + id];
    if (rateEl) {
      rateEl.textContent = rate !== undefined && Math.abs(rate) > 1e-6 ? fmtRate(rate) + "/s" : "";
      rateEl.classList.toggle("negative", (rate ?? 0) < 0);
    }
    const bar = this.el["bar_" + id];
    if (bar) {
      bar.parentElement!.style.display = showBar && cap ? "" : "none";
      if (showBar && cap) bar.style.width = pct(Math.min(1, val / cap), 0);
    }
  }

  private updateStatus(s: GameState, d: Derived): void {
    const body = this.ref("statusBody");
    let html = "";
    html += statLine("Run time", fmtTime(s.totalPlayTime));
    html += statLine("Agents", fmtInt(s.agents));

    if (s.phase >= 2) {
      html += statLine("Graph nodes", fmtInt(s.graphNodes));
      html += statLine("Cross-links", fmtInt(s.graphLinks));
      html += statLine("Dedup sweep", pct(s.dedupeProgress, 0));
      html += statLine("Index level", fmtInt(s.indexLevel));
    }

    if (s.phase >= 3) {
      html += `<div class="status-divider">PRESERVATION</div>`;
      html += statLine("Integrity", pct(s.integrity, 1), s.integrity < 0.5 ? "warn" : "");
      html += statLine("Redundancy", fmtInt(s.redundancy));
      html += statLine("Decay rate", pct(s.decayRate * d.decayReduction, 3) + "/s", "warn");
      html += statLine("Preserved (locked)", pct(s.preservedFraction, 1), "good");
      const floor = Math.min(0.97, 1 - 1 / (1 + s.redundancy * 0.12));
      html += statLine("Reconstructable floor", pct(floor, 1), "good");

      // Triage selector
      html += `<div class="status-divider">TRIAGE</div>`;
      html += `<div class="triage-row" data-triage></div>`;
    } else {
      // Progress-to-next-phase indicator.
      html += `<div class="status-divider">PROGRESS</div>`;
      html += this.phaseProgress(s);
    }
    body.innerHTML = html;

    // Wire triage buttons (rebuilt each frame; cheap).
    const tr = body.querySelector("[data-triage]");
    if (tr) {
      (["understanding", "balanced", "breadth"] as TriageFocus[]).forEach((f) => {
        const b = button("triage-btn", triageLabel(f), () => this.cb.onSetTriage(f));
        b.classList.toggle("active", s.triageFocus === f);
        tr.appendChild(b);
      });
    }
  }

  private phaseProgress(s: GameState): string {
    if (s.phase === 1) {
      const a = Math.min(1, s.lifetimeData / 4000);
      const b = Math.min(1, (s.upgrades.drive ?? 0) / 3);
      return (
        progressBar("Lifetime data", a, `${fmt(s.lifetimeData)} / 4k`) +
        progressBar("Storage arrays", b, `${s.upgrades.drive ?? 0} / 3`) +
        `<p class="hint">Build the archive's body before you teach it to think.</p>`
      );
    }
    if (s.phase === 2) {
      const a = Math.min(1, s.lifetimeUnderstanding / 1500);
      const b = Math.min(1, s.graphLinks / 200);
      const c = Math.min(1, s.compressionRatio / 4);
      return (
        progressBar("Understanding", a, `${fmt(s.lifetimeUnderstanding)} / 1.5k`) +
        progressBar("Cross-links", b, `${fmt(s.graphLinks)} / 200`) +
        progressBar("Compression", c, `${s.compressionRatio.toFixed(1)} / 4×`) +
        `<p class="hint">When meaning is dense enough, the world will begin to go dark.</p>`
      );
    }
    return "";
  }

  private updateUpgrade(def: UpgradeDef, s: GameState): void {
    const card = this.upgradeEls.get(def.id)!;
    const unlocked = s.unlockedUpgrades[def.id] ?? false;
    card.style.display = unlocked ? "" : "none";
    if (!unlocked) return;

    const owned = s.upgrades[def.id] ?? 0;
    const refs = (card as any)._refs as {
      count: HTMLElement;
      effect: HTMLElement;
      cost: HTMLElement;
      buyBtn: HTMLButtonElement;
    };
    refs.count.textContent = owned > 0 ? `×${fmtInt(owned)}` : "";
    refs.effect.textContent = def.effect(owned);

    const atMax = owned >= (def.max ?? Infinity);
    if (atMax) {
      refs.cost.textContent = "— acquired in full —";
      refs.buyBtn.disabled = true;
      refs.buyBtn.textContent = "max";
      card.classList.add("maxed");
      return;
    }
    card.classList.remove("maxed");

    const qty = quantityFor(def, s, s.buyMode);
    if (def.id === "seedbank") {
      const n = s.buyMode === "x1" ? 1 : s.buyMode === "x10" ? 10 : s.fragments;
      refs.cost.innerHTML = costSpan("fragments", n, s.fragments >= 1);
    } else {
      const cost = upgradeCost(def, owned, Math.max(1, qty));
      const afford = affordEach(s, cost);
      refs.cost.innerHTML = Object.entries(cost)
        .map(([r, c]) => costSpan(r, c, afford[r]))
        .join(" ");
    }

    const buyable = canBuy(s, def);
    refs.buyBtn.disabled = !buyable;
    refs.buyBtn.textContent = qty > 1 ? `acquire ×${qty}` : "acquire";
  }

  private updateOverlay(s: GameState): void {
    const o = this.ref("canvasOverlay");
    if (s.catalog < 1) {
      o.innerHTML = `<p class="empty-catalog">The drawers are empty.<br/>Begin to ingest.</p>`;
      o.style.display = "";
    } else {
      o.style.display = "none";
    }
  }

  // -----------------------------------------------------------------------
  // Modals
  // -----------------------------------------------------------------------
  showOffline(seconds: number, gains: { rawData: number; understanding: number; integrityLost: number }): void {
    if (seconds < 60) return;
    const parts: string[] = [];
    if (gains.rawData > 0) parts.push(`<li>+${fmt(gains.rawData)} raw data ingested</li>`);
    if (gains.understanding > 0) parts.push(`<li>+${fmt(gains.understanding)} understanding condensed</li>`);
    if (gains.integrityLost > 0.001) parts.push(`<li class="loss">−${pct(gains.integrityLost, 1)} integrity lost to bit-rot</li>`);
    if (parts.length === 0) parts.push("<li>The archive held, quietly.</li>");
    this.modal(
      "While the lights were low",
      `<p>You were away for <strong>${fmtTime(seconds)}</strong>.</p><ul class="offline-list">${parts.join("")}</ul>`,
      [["Return to the stacks", () => this.closeModal()]]
    );
  }

  showEnding(s: GameState): void {
    const e = s.ending;
    if (!e) return;
    const body = `
      <div class="ending">
        <p class="ending-transmission">${e.transmission.replace(/\n\n/g, "</p><p class='ending-transmission'>")}</p>
        <div class="ending-stats">
          <div><span>${fmtInt(e.preservedCatalog)}</span> cards preserved</div>
          <div class="loss"><span>${fmtInt(e.lostCatalog)}</span> cards lost to noise</div>
          <div><span>${fmt(e.preservedUnderstanding)}</span> understanding carried</div>
          <div><span>${pct(e.finalIntegrity, 1)}</span> final integrity</div>
          <div><span>${e.finalCompression.toFixed(2)}×</span> compression</div>
          <div><span>${fmtInt(e.graphLinks)}</span> links endured</div>
        </div>
        <div class="ending-cols">
          <div><h4>What survived</h4><ul>${e.survivedTitles.map((t) => `<li>${t}</li>`).join("")}</ul></div>
          <div class="lost-col"><h4>What was lost</h4><ul>${e.lostTitles.map((t) => `<li>${redact(t)}</li>`).join("")}</ul></div>
        </div>
        <p class="fragment-line">You carry forward <strong>${fmtInt(e.fragmentsEarned)}</strong> fragment${e.fragmentsEarned === 1 ? "" : "s"} of understanding.</p>
      </div>`;
    this.modal("THE LAST ERG", body, [
      ["Begin again — a fragment carried forward", () => { this.closeModal(); this.cb.onPrestige(); }],
    ], "ending-modal");
  }

  private openSettings(): void {
    this.modal(
      "Settings",
      `<div class="settings">
        <button class="set-btn" data-act="mute"></button>
        <button class="set-btn" data-act="export">Export save (copy to clipboard)</button>
        <button class="set-btn" data-act="import">Import save (paste)</button>
        <button class="set-btn danger" data-act="reset">Hard reset — erase everything</button>
        <p class="set-note">The Archive saves automatically to this browser. Export to keep a copy.</p>
      </div>`,
      [["Close", () => this.closeModal()]]
    );
    const m = document.querySelector(".modal");
    const muteBtn = m?.querySelector('[data-act="mute"]');
    if (muteBtn) muteBtn.textContent = `Audio: ${document.body.dataset.muted === "1" ? "off" : "on"} (toggle)`;
    muteBtn?.addEventListener("click", () => { this.cb.onToggleMute(); this.closeModal(); this.openSettings(); });
    m?.querySelector('[data-act="export"]')?.addEventListener("click", () => this.cb.onExport());
    m?.querySelector('[data-act="import"]')?.addEventListener("click", () => this.cb.onImport());
    m?.querySelector('[data-act="reset"]')?.addEventListener("click", () => {
      if (confirm("Hard reset: this erases your archive AND all fragments carried forward. There is no undo. Proceed?")) {
        this.closeModal();
        this.cb.onHardReset();
      }
    });
  }

  // -----------------------------------------------------------------------
  // Toasts & generic modal
  // -----------------------------------------------------------------------
  toast(msg: string, kind = ""): void {
    const t = div("toast " + kind);
    t.innerHTML = msg;
    this.toastHost.appendChild(t);
    requestAnimationFrame(() => t.classList.add("show"));
    setTimeout(() => {
      t.classList.remove("show");
      setTimeout(() => t.remove(), 600);
    }, 4200);
  }

  achievementToast(name: string, desc: string): void {
    this.toast(`<strong>✦ ${name}</strong><br/><span class="toast-desc">${desc}</span>`, "achievement");
  }

  private modal(title: string, bodyHtml: string, actions: Array<[string, () => void]>, extraClass = ""): void {
    this.closeModal();
    const back = div("modal-backdrop");
    const m = div("modal " + extraClass);
    m.innerHTML = `<h2 class="modal-title">${title}</h2><div class="modal-body">${bodyHtml}</div>`;
    const acts = div("modal-actions");
    for (const [label, fn] of actions) {
      acts.appendChild(button("modal-btn", label, fn));
    }
    m.appendChild(acts);
    back.appendChild(m);
    back.addEventListener("click", (e) => { if (e.target === back && extraClass !== "ending-modal") this.closeModal(); });
    document.body.appendChild(back);
    this.el.modalBackdrop = back;
  }

  private closeModal(): void {
    this.el.modalBackdrop?.remove();
    delete this.el.modalBackdrop;
  }

  hasModal(): boolean {
    return !!this.el.modalBackdrop;
  }

  achievementsSummary(s: GameState): string {
    const earned = ACHIEVEMENTS.filter((a) => s.achievements[a.id]).length;
    return `${earned} / ${ACHIEVEMENTS.length}`;
  }
}

// ---------------------------------------------------------------------------
// Small DOM/format helpers
// ---------------------------------------------------------------------------
function div(cls: string): HTMLElement {
  const d = document.createElement("div");
  d.className = cls;
  return d;
}
function button(cls: string, label: string, onClick: () => void): HTMLButtonElement {
  const b = document.createElement("button");
  b.className = cls;
  b.textContent = label;
  b.addEventListener("click", onClick);
  return b;
}
function panel(title: string): HTMLElement {
  const p = div("panel");
  const h = div("panel-title");
  h.textContent = title;
  p.appendChild(h);
  return p;
}
function statLine(label: string, val: string, cls = ""): string {
  return `<div class="stat-line ${cls}"><span>${label}</span><span>${val}</span></div>`;
}
function progressBar(label: string, frac: number, note: string): string {
  return `<div class="pbar"><div class="pbar-head"><span>${label}</span><span>${note}</span></div><div class="pbar-track"><div class="pbar-fill" style="width:${pct(frac, 0)}"></div></div></div>`;
}
function costSpan(resource: string, amount: number, afford: boolean): string {
  const label =
    resource === "rawData" ? "data" :
    resource === "understanding" ? "und" :
    resource === "energy" ? "erg" :
    resource === "fragments" ? "frag" : resource;
  return `<span class="cost ${afford ? "" : "short"}">${fmt(amount)} ${label}</span>`;
}
function toggleRow(root: HTMLElement, res: string, show: boolean): void {
  const row = root.querySelector(`.res-row[data-res="${res}"]`) as HTMLElement | null;
  if (row) row.style.display = show ? "" : "none";
}
function triageLabel(f: TriageFocus): string {
  return f === "understanding" ? "Meaning" : f === "breadth" ? "Breadth" : "Balanced";
}
// Mirror of the loop's phase-3 energy-drain formula, for the UI rate display.
function energyDrain(s: GameState, d: Derived): number {
  const leanness = 1 / (1 + (s.graphLinks / Math.max(1, s.graphNodes)) * 0.15);
  return 0.35 * d.energyDrainMult * leanness;
}

function redact(s: string): string {
  // Black out roughly half the words for the "lost" column.
  return s
    .split(" ")
    .map((w, i) => (i % 2 === 0 ? w : "█".repeat(Math.max(2, w.length))))
    .join(" ");
}
