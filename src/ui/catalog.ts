// THE CENTRAL VISUAL — a growing card-catalog / knowledge-graph rendered on a
// canvas. Cards (index cards) accrete as the catalog grows; link-lines weave
// between them as the graph densifies; in phase 3 cards begin to CORRUPT —
// characters scramble, redaction bars fall, ink fades — and error-correction
// visibly restores them. Bit-rot must be SEEN.

import type { GameState } from "../sim/state";
import { CARD_TITLES } from "../data/titles";

interface CardNode {
  x: number; // normalized 0..1 layout position
  y: number;
  title: string;
  call: string;
  // Per-card decay seed so corruption is stable but varied.
  seed: number;
  corruption: number; // 0..1 current visible corruption
}

// A small fixed gallery of cards we actually draw (the graph is conceptually
// huge; we render a representative, growing sample so it stays legible & fast).
const MAX_CARDS = 60;

export class CatalogRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private cards: CardNode[] = [];
  private links: Array<[number, number]> = [];
  private dpr = 1;
  private w = 0;
  private h = 0;
  private t = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no 2d context");
    this.ctx = ctx;
    this.resize();
    window.addEventListener("resize", () => this.resize());
  }

  resize(): void {
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    const rect = this.canvas.getBoundingClientRect();
    this.w = rect.width;
    this.h = rect.height;
    this.canvas.width = Math.max(1, Math.floor(this.w * this.dpr));
    this.canvas.height = Math.max(1, Math.floor(this.h * this.dpr));
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  /** Reset everything (used on prestige / import). */
  reset(): void {
    this.cards = [];
    this.links = [];
  }

  /** Sync the rendered card/link set to the game state. */
  private sync(s: GameState): void {
    const targetCards = Math.min(MAX_CARDS, Math.floor(s.catalog));
    // Add cards as the catalog grows. Golden-angle scatter for an organic,
    // non-overlapping spread reminiscent of pinned cards on a board.
    while (this.cards.length < targetCards) {
      const i = this.cards.length;
      const golden = 2.399963;
      const r = 0.07 + 0.42 * Math.sqrt(i / MAX_CARDS);
      const a = i * golden;
      const x = 0.5 + r * Math.cos(a);
      const y = 0.5 + r * Math.sin(a) * 0.82;
      this.cards.push({
        x,
        y,
        title: CARD_TITLES[i % CARD_TITLES.length],
        call: callNumber(i),
        seed: (i * 2654435761) % 100000,
        corruption: 0,
      });
    }

    // Links proportional to graphLinks, capped by what's drawable.
    const targetLinks = Math.min(
      this.cards.length * 3,
      Math.floor((s.graphLinks / Math.max(1, s.graphNodes)) * this.cards.length * 2)
    );
    while (this.links.length < targetLinks && this.cards.length > 1) {
      const a = this.links.length % this.cards.length;
      // Link to a nearby-ish card for a meaningful web.
      const b = (a + 1 + ((this.links.length * 7) % (this.cards.length - 1))) % this.cards.length;
      if (a !== b) this.links.push([a, b]);
      else break;
    }
    if (targetLinks < this.links.length) this.links.length = Math.max(0, targetLinks);

    // Corruption tracks (1 - integrity) in phase 3, modulated per-card so some
    // cards rot faster. Preserved fraction protects a subset entirely.
    const rot = s.phase >= 3 ? 1 - s.integrity : 0;
    for (let i = 0; i < this.cards.length; i++) {
      const c = this.cards[i];
      const protectedCard = i / this.cards.length < s.preservedFraction;
      const localRot = protectedCard ? 0 : rot * (0.5 + ((c.seed % 100) / 100));
      // Ease toward target so restoration is visibly gradual.
      c.corruption += (Math.min(1, localRot) - c.corruption) * 0.08;
    }
  }

  /** Draw one frame. `dt` seconds since last frame (for subtle motion). */
  render(s: GameState, dt: number): void {
    this.t += dt;
    this.sync(s);
    const ctx = this.ctx;
    const W = this.w;
    const H = this.h;

    // --- Aged paper background with grain + vignette ---
    ctx.clearRect(0, 0, W, H);
    const phase3 = s.phase >= 3;
    // Background darkens as energy fails in phase 3.
    const dark = phase3 ? 1 - clamp(s.energy / Math.max(1, s.energyCap || 100), 0, 1) : 0;
    ctx.fillStyle = phase3
      ? mix("#efe7d4", "#15130f", dark * 0.85)
      : "#efe7d4";
    ctx.fillRect(0, 0, W, H);
    this.grain(dark);

    const px = (n: number) => n * W;
    const py = (n: number) => n * H;

    // --- Link lines (drawn under cards) ---
    for (const [ai, bi] of this.links) {
      const a = this.cards[ai];
      const b = this.cards[bi];
      if (!a || !b) continue;
      const corr = (a.corruption + b.corruption) / 2;
      ctx.strokeStyle = `rgba(74, 110, 110, ${0.28 * (1 - corr)})`; // faded teal
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(px(a.x), py(a.y));
      // Gentle curve for an organic, hand-strung-thread feel.
      const mx = (a.x + b.x) / 2 + (Math.sin((ai + bi) * 1.3 + this.t * 0.2) * 0.01);
      const my = (a.y + b.y) / 2 + (Math.cos((ai + bi) * 1.1) * 0.01);
      ctx.quadraticCurveTo(px(mx), py(my), px(b.x), py(b.y));
      ctx.stroke();
    }

    // --- Cards ---
    const cardW = clamp(W * 0.13, 64, 132);
    const cardH = cardW * 0.62;
    for (let i = 0; i < this.cards.length; i++) {
      const c = this.cards[i];
      const cx = px(c.x);
      const cy = py(c.y);
      const wobble = Math.sin(i * 1.7 + this.t * 0.15) * 1.2;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(((c.seed % 14) - 7) * 0.01 + wobble * 0.002);
      this.drawCard(c, cardW, cardH, phase3);
      ctx.restore();
    }

    // Phase-3 redaction sweep: occasional bars falling across the board.
    if (phase3) this.scanlines(W, H, dark);
  }

  private drawCard(c: CardNode, w: number, h: number, phase3: boolean): void {
    const ctx = this.ctx;
    const x = -w / 2;
    const y = -h / 2;
    const corr = c.corruption;
    const ink = mix("#2a2620", "#efe7d4", corr * 0.65); // ink fades toward paper

    // Card shadow + face.
    ctx.fillStyle = "rgba(0,0,0,0.12)";
    ctx.fillRect(x + 2, y + 3, w, h);
    ctx.fillStyle = mix("#f6f1e3", "#d8cdb2", corr * 0.4);
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = "rgba(60,50,38,0.35)";
    ctx.lineWidth = 0.75;
    ctx.strokeRect(x, y, w, h);

    // Call-number tab (top-left), typewriter mono.
    ctx.fillStyle = ink;
    ctx.font = `${Math.max(6, w * 0.075)}px "IBM Plex Mono", monospace`;
    ctx.textBaseline = "top";
    ctx.fillText(scramble(c.call, corr, c.seed), x + 5, y + 4);

    // A ruled line.
    ctx.strokeStyle = `rgba(74,110,110,${0.4 * (1 - corr)})`;
    ctx.beginPath();
    ctx.moveTo(x + 5, y + h * 0.32);
    ctx.lineTo(x + w - 5, y + h * 0.32);
    ctx.stroke();

    // Title text, wrapped across two short lines, scrambled by corruption.
    ctx.fillStyle = ink;
    ctx.font = `${Math.max(5, w * 0.066)}px "IBM Plex Mono", monospace`;
    const text = scramble(c.title, corr, c.seed);
    const words = text.split(" ");
    let line = "";
    let ly = y + h * 0.4;
    const maxW = w - 10;
    let lines = 0;
    for (const word of words) {
      const test = line ? line + " " + word : word;
      if (ctx.measureText(test).width > maxW && line) {
        ctx.fillText(line, x + 5, ly);
        line = word;
        ly += h * 0.16;
        if (++lines >= 3) break;
      } else {
        line = test;
      }
    }
    if (lines < 3) ctx.fillText(line, x + 5, ly);

    // Redaction bars on heavily corrupted cards.
    if (phase3 && corr > 0.35) {
      ctx.fillStyle = `rgba(20,18,14,${Math.min(0.9, corr)})`;
      const bars = Math.floor(corr * 4);
      for (let b = 0; b < bars; b++) {
        const by = y + h * (0.4 + b * 0.16);
        const bx = x + 5 + ((c.seed + b * 31) % 20);
        const bw = (w - 10) * (0.3 + ((c.seed + b) % 50) / 100);
        ctx.fillRect(bx, by, Math.min(bw, x + w - 5 - bx), h * 0.09);
      }
    }
  }

  // Paper grain via sparse translucent specks (cheap, redrawn each frame at
  // low density so it shimmers faintly like real fiber).
  private grain(dark: number): void {
    const ctx = this.ctx;
    const n = 220;
    ctx.fillStyle = `rgba(60,48,34,${0.05 + dark * 0.04})`;
    for (let i = 0; i < n; i++) {
      const x = (Math.sin(i * 12.9898 + this.t * 0.05) * 43758.5453) % 1;
      const y = (Math.sin(i * 78.233 + this.t * 0.03) * 12543.123) % 1;
      ctx.fillRect(Math.abs(x) * this.w, Math.abs(y) * this.h, 1, 1);
    }
    // Vignette.
    const g = ctx.createRadialGradient(
      this.w / 2, this.h / 2, this.h * 0.2,
      this.w / 2, this.h / 2, this.h * 0.8
    );
    g.addColorStop(0, "rgba(0,0,0,0)");
    g.addColorStop(1, `rgba(20,16,10,${0.18 + dark * 0.3})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, this.w, this.h);
  }

  private scanlines(W: number, H: number, dark: number): void {
    const ctx = this.ctx;
    // A slow descending corruption band.
    const y = ((this.t * 18) % (H + 80)) - 40;
    const grad = ctx.createLinearGradient(0, y, 0, y + 40);
    grad.addColorStop(0, "rgba(120,30,30,0)");
    grad.addColorStop(0.5, `rgba(120,30,30,${0.06 + dark * 0.08})`); // oxblood
    grad.addColorStop(1, "rgba(120,30,30,0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, y, W, 40);
  }
}

function callNumber(i: number): string {
  const cls = ["QA", "Z", "P", "BX", "ML", "GN", "TR"][i % 7];
  const num = 100 + ((i * 37) % 880);
  const sub = String.fromCharCode(65 + (i % 26));
  return `${cls}.${num}.${sub}`;
}

// Character scramble for bit-rot: progressively replaces glyphs with noise
// characters as corruption rises. Deterministic per (char, seed).
const NOISE = "▓▒░#%@*&§¶".split("");
function scramble(text: string, corr: number, seed: number): string {
  if (corr <= 0.02) return text;
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const r = pseudo(seed + i * 17);
    if (text[i] !== " " && r < corr) {
      out += NOISE[(seed + i) % NOISE.length];
    } else {
      out += text[i];
    }
  }
  return out;
}

function pseudo(n: number): number {
  const x = Math.sin(n * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

// Linear color mix between two hex colors by t in 0..1.
function mix(a: string, b: string, t: number): string {
  const ca = hex(a);
  const cb = hex(b);
  const r = Math.round(ca[0] + (cb[0] - ca[0]) * t);
  const g = Math.round(ca[1] + (cb[1] - ca[1]) * t);
  const bl = Math.round(ca[2] + (cb[2] - ca[2]) * t);
  return `rgb(${r},${g},${bl})`;
}
function hex(h: string): [number, number, number] {
  const s = h.replace("#", "");
  return [
    parseInt(s.slice(0, 2), 16),
    parseInt(s.slice(2, 4), 16),
    parseInt(s.slice(4, 6), 16),
  ];
}
