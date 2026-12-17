import { squareName, type Piece, type PlayedMove } from '@kingfall/rules';
import { shade } from './cosmetics.js';

/** Piece outlines, drawn standing up (viewBox 0 0 100 120, base at the bottom). Original artwork. */
export const PIECE_PATH: Record<string, string> = {
  P: 'M18 118h64v-7q0-6-7-7H25q-7 1-7 7zM26 104h48l-3-6H29zM31 98h38l-7-28H38zM33 71h34v-6H33zM36 50a14 14 0 1 0 28 0a14 14 0 1 0-28 0z',
  R: 'M18 118h64v-7q0-6-7-7H25q-7 1-7 7zM26 104h48l-3-6H29zM31 98h38l-4-44H35zM28 56h44V28h-9v9h-7v-9H44v9h-7v-9h-9z',
  N: 'M18 118h64v-7q0-6-7-7H25q-7 1-7 7zM26 104h48l-3-6H29zM30 98h44c1-22-3-38-11-50c-3-6-3-14 1-21c-11-3-23 3-30 11L20 52c-4 5-2 11 4 11l11-3c5 0 6 3 3 7c-7 9-9 18-8 31z',
  B: 'M18 118h64v-7q0-6-7-7H25q-7 1-7 7zM26 104h48l-3-6H29zM32 98h36l-8-32H40zM34 67h32v-6H34zM50 20c-15 10-19 25-14 37h28c5-12 1-27-14-37zM45 14a5 5 0 1 0 10 0a5 5 0 1 0-10 0z',
  Q: 'M18 118h64v-7q0-6-7-7H25q-7 1-7 7zM26 104h48l-3-6H29zM30 98h40l-8-42H38zM32 57h36v-6H32zM30 51l-7-27l13 14l6-21l8 19l8-19l6 21l13-14l-7 27z',
  K: 'M18 118h64v-7q0-6-7-7H25q-7 1-7 7zM26 104h48l-3-6H29zM30 98h40l-8-42H38zM32 57h36v-6H32zM34 51c-4-14 4-23 16-23s20 9 16 23zM47 4h6v8h8v6h-8v10h-6V18h-8v-6h8z',
};
const EYE = 'M49 40a3 3 0 1 0 6 0a3 3 0 1 0-6 0z';
export const PIECE_NAME: Record<string, string> = { P: 'pawn', N: 'knight', B: 'bishop', R: 'rook', Q: 'queen', K: 'king' };

/** One inline SVG of a piece (for trays, the promotion picker and the lobby). */
export function pieceSvg(p: string, size = 28) {
  const white = p[0] === 'w';
  return `<svg viewBox="0 0 100 120" width="${size}" height="${Math.round(size * 1.2)}" aria-hidden="true"><path d="${PIECE_PATH[p[1]]}" fill="url(#${white ? 'kfIvory' : 'kfEbony'})" stroke="${white ? '#4a3420' : '#050506'}" stroke-width="3" stroke-linejoin="round"/>${p[1] === 'N' ? `<path d="${EYE}" fill="${white ? '#4a3420' : '#e8a91c'}"/>` : ''}</svg>`;
}

/** Gradients and symbols shared by every piece on the page. Added once. */
function ensureDefs() {
  if (document.getElementById('kfDefs')) return;
  const d = document.createElement('div');
  d.id = 'kfDefs';
  d.innerHTML = `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
    <linearGradient id="kfIvory" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fffdf6"/><stop offset=".42" stop-color="#f1e5cc"/><stop offset="1" stop-color="#b99f74"/></linearGradient>
    <linearGradient id="kfEbony" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#5a606c"/><stop offset=".38" stop-color="#262a31"/><stop offset="1" stop-color="#08090b"/></linearGradient>
    </defs></svg>`;
  document.body.prepend(d);
}

const S = 64;      // logical square size; the whole board is scaled to fit
const FR = 26;     // frame width
const W = 8 * S + 2 * FR;
const TILT = 40;

interface PieceEl { id: number; el: HTMLElement; hop: HTMLElement; svg: HTMLElement; sq: number; p: Piece }

export interface BoardState {
  board: Piece[];
  moves: PlayedMove[];
  sel: number;
  targets: number[];
  check: number;
}

export class Board3D {
  private fit: HTMLElement;
  private plane: HTMLElement;
  private squares: HTMLButtonElement[] = [];
  private layer: HTMLElement;
  private pieces = new Map<number, PieceEl>();
  private at: (number | null)[] = Array(64).fill(null);
  private nextId = 1;
  private seen = -1;
  private flipped = false;
  private flat = false;
  private ro: ResizeObserver;

  constructor(private host: HTMLElement, private onTap: (sq: number) => void) {
    ensureDefs();
    host.classList.add('b3d');
    host.innerHTML = '';
    this.fit = document.createElement('div');
    this.fit.className = 'fit';
    this.plane = document.createElement('div');
    this.plane.className = 'plane';
    this.plane.style.width = this.plane.style.height = `${W}px`;
    const files = 'abcdefgh'.split('').map(c => `<span>${c}</span>`).join('');
    const ranks = [8, 7, 6, 5, 4, 3, 2, 1].map(n => `<span>${n}</span>`).join('');
    this.plane.innerHTML = `<div class="wood"></div><div class="side s-b"></div><div class="side s-t"></div><div class="side s-l"></div><div class="side s-r"></div>
      <div class="coords c-b">${files}</div><div class="coords c-t">${files}</div><div class="coords c-l">${ranks}</div><div class="coords c-r">${ranks}</div>
      <div class="squares"></div>`;
    const sqWrap = this.plane.querySelector('.squares') as HTMLElement;
    for (let r = 7; r >= 0; r--) for (let f = 0; f < 8; f++) {
      const i = r * 8 + f, b = document.createElement('button');
      b.className = `sq ${(f + r) % 2 ? 'lt' : 'dk'}`;
      b.style.left = `${f * S}px`; b.style.top = `${(7 - r) * S}px`;
      b.dataset.sq = String(i);
      b.setAttribute('aria-label', squareName(i));
      b.innerHTML = '<i></i>';
      sqWrap.appendChild(b);
      this.squares[i] = b;
    }
    this.layer = document.createElement('div');
    this.layer.className = 'pieces';
    sqWrap.appendChild(this.layer);
    this.fit.appendChild(this.plane);
    host.appendChild(this.fit);
    host.addEventListener('click', e => {
      const t = (e.target as HTMLElement).closest<HTMLElement>('[data-sq]');
      if (t) this.onTap(Number(t.dataset.sq));
    });
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.camera();
  }

  destroy() { this.ro.disconnect(); this.host.innerHTML = ''; }

  setView(o: { flipped?: boolean; flat?: boolean; theme?: string; coords?: boolean }) {
    if (o.flipped !== undefined) this.flipped = o.flipped;
    if (o.flat !== undefined) this.flat = o.flat;
    if (o.theme) this.host.dataset.theme = o.theme;
    if (o.coords !== undefined) this.host.classList.toggle('nocoords', !o.coords);
    this.camera();
    this.resize();
  }
  /**
   * Chess sets from the launcher Locker (cosmetics.ts): white pieces in the white player's set, black pieces
   * in the black player's set, squares in the viewer's set. null keeps the normal look.
   */
  setLook(o: { white: string | null; black: string | null; squares: [string, string] | null }) {
    const stops = (id: string, c: string | null, def: [string, string, string]) => {
      const g = document.getElementById(id);
      if (!g) return;
      const cols = c ? [shade(c, 0.45), c, shade(c, -0.4)] : def;
      g.querySelectorAll('stop').forEach((st, i) => st.setAttribute('stop-color', cols[i]));
    };
    stops('kfIvory', o.white, ['#fffdf6', '#f1e5cc', '#b99f74']);
    stops('kfEbony', o.black, ['#5a606c', '#262a31', '#08090b']);
    const st = this.host.style;
    if (o.squares) { st.setProperty('--lt', o.squares[0]); st.setProperty('--dk', o.squares[1]); st.setProperty('--wood1', shade(o.squares[1], -0.35)); st.setProperty('--wood2', shade(o.squares[1], -0.7)); }
    else for (const v of ['--lt', '--dk', '--wood1', '--wood2']) st.removeProperty(v);
  }
  get isFlipped() { return this.flipped; }
  get isFlat() { return this.flat; }

  private camera() {
    this.plane.style.setProperty('--tilt', `${this.flat ? 0 : TILT}deg`);
    this.plane.style.setProperty('--cam', `${this.flipped ? 180 : 0}deg`);
  }

  resize() {
    const w = this.host.clientWidth, h = this.host.clientHeight;
    if (!w || !h) return;
    // A tilted board is shorter on screen but its pieces stand up above the far edge.
    const needH = this.flat ? W + 8 : W * Math.cos((TILT * Math.PI) / 180) + 130;
    const k = Math.max(0.2, Math.min((w - 8) / (W + 8), h / needH));
    this.fit.style.transform = `translate(-50%, -50%) scale(${k})`;
  }

  /** Bring the board up to date. Animates when exactly one new move was played; otherwise redraws. */
  render(s: BoardState) {
    const n = s.moves.length;
    if (n === this.seen + 1 && this.seen >= 0 && this.applyMove(s.moves[n - 1]) && this.matches(s.board)) { /* animated */ }
    else if (n !== this.seen || !this.matches(s.board)) this.rebuild(s.board);
    this.seen = n;
    const last = s.moves[n - 1];
    const tg = new Set(s.targets);
    this.squares.forEach((b, i) => {
      b.classList.toggle('last', !!last && (i === last.from || i === last.to));
      b.classList.toggle('sel', i === s.sel);
      b.classList.toggle('tgt', tg.has(i) && !s.board[i]);
      b.classList.toggle('cap', tg.has(i) && !!s.board[i]);
      b.classList.toggle('chk', i === s.check);
      const p = s.board[i];
      b.setAttribute('aria-label', `${squareName(i)}${p ? `, ${p[0] === 'w' ? 'white' : 'black'} ${PIECE_NAME[p[1]]}` : ''}`);
    });
  }

  private matches(board: Piece[]) {
    for (let i = 0; i < 64; i++) {
      const id = this.at[i];
      const p = id === null ? '' : this.pieces.get(id)!.p;
      if (p !== board[i]) return false;
    }
    return true;
  }

  private rebuild(board: Piece[]) {
    this.pieces.forEach(pc => pc.el.remove());
    this.pieces.clear();
    this.at = Array(64).fill(null);
    board.forEach((p, i) => { if (p) this.add(p, i); });
  }

  private add(p: Piece, sq: number) {
    const id = this.nextId++;
    const el = document.createElement('div');
    el.className = 'pc';
    el.innerHTML = '<div class="shd"></div><div class="hop"><div class="bb" data-sq=""></div></div>';
    const hop = el.querySelector('.hop') as HTMLElement, svg = el.querySelector('.bb') as HTMLElement;
    const pc: PieceEl = { id, el, hop, svg, sq, p };
    this.draw(pc);
    this.place(pc, false);
    this.layer.appendChild(el);
    this.pieces.set(id, pc);
    this.at[sq] = id;
    return pc;
  }

  private draw(pc: PieceEl) {
    const white = pc.p[0] === 'w', t = pc.p[1];
    pc.svg.innerHTML = `<svg viewBox="0 0 100 120" aria-hidden="true"><path d="${PIECE_PATH[t]}" fill="url(#${white ? 'kfIvory' : 'kfEbony'})" stroke="${white ? '#4a3420' : '#050506'}" stroke-width="2.6" stroke-linejoin="round"/>${t === 'N' ? `<path d="${EYE}" fill="${white ? '#4a3420' : '#e8a91c'}"/>` : ''}</svg><i class="hit"></i>`;
    pc.el.dataset.p = pc.p;
  }

  private place(pc: PieceEl, animate: boolean) {
    const f = pc.sq & 7, r = pc.sq >> 3;
    pc.el.classList.toggle('moving', animate);
    pc.el.style.transform = `translate3d(${f * S}px, ${(7 - r) * S}px, 0)`;
    (pc.svg as HTMLElement).dataset.sq = String(pc.sq);
  }

  private motion() { return !matchMedia('(prefers-reduced-motion: reduce)').matches; }

  private applyMove(m: PlayedMove): boolean {
    const id = this.at[m.from];
    if (id === null) return false;
    const pc = this.pieces.get(id)!;
    const capSq = m.ep ? m.to + (m.color === 'w' ? -8 : 8) : m.to;
    const vid = this.at[capSq];
    if (vid !== null && vid !== id) {
      const v = this.pieces.get(vid)!;
      this.pieces.delete(vid);
      this.at[capSq] = null;
      if (this.motion()) {
        v.el.classList.add('taken');
        setTimeout(() => v.el.remove(), 650);
      } else v.el.remove();
    }
    this.at[m.from] = null;
    this.at[m.to] = id;
    pc.sq = m.to;
    this.place(pc, true);
    if (this.motion()) pc.hop.animate([{ transform: 'translateZ(0)' }, { transform: 'translateZ(48px)', offset: 0.45 }, { transform: 'translateZ(-2px)', offset: 0.85 }, { transform: 'translateZ(0)' }], { duration: 450, easing: 'ease-out' });
    if (m.promo) setTimeout(() => { pc.p = `${m.color}${m.promo}` as Piece; this.draw(pc); }, 300);
    if (m.promo) pc.p = `${m.color}${m.promo}` as Piece;
    if (m.castle) {
      const base = m.color === 'w' ? 0 : 56;
      const [rf, rt] = m.castle === 'K' ? [base + 7, base + 5] : [base, base + 3];
      const rid = this.at[rf];
      if (rid === null) return false;
      const rook = this.pieces.get(rid)!;
      this.at[rf] = null; this.at[rt] = rid; rook.sq = rt;
      setTimeout(() => this.place(rook, true), 120);
    }
    return true;
  }
}
