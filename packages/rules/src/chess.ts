/**
 * The laws of chess (FIDE Laws of Chess, 2023), as pure functions.
 * Squares are 0..63, index = rank * 8 + file, rank 0 is White's back rank (a1 = 0, h8 = 63).
 */
export type Color = 'w' | 'b';
export type PieceType = 'P' | 'N' | 'B' | 'R' | 'Q' | 'K';
/** e.g. 'wK', 'bP', or '' for an empty square. */
export type Piece = '' | `${Color}${PieceType}`;
export type Promo = 'Q' | 'R' | 'B' | 'N';

export interface Castling { wK: boolean; wQ: boolean; bK: boolean; bQ: boolean }
export interface Position {
  board: Piece[];
  turn: Color;
  castling: Castling;
  /** Square a pawn can be captured on en passant, or -1. */
  ep: number;
  /** Half-moves since the last capture or pawn move (50 and 75 move rules). */
  half: number;
  /** Full move number, starts at 1 and goes up after Black moves. */
  full: number;
}
export interface Move {
  from: number;
  to: number;
  piece: Piece;
  captured: Piece;
  promo?: Promo;
  castle?: 'K' | 'Q';
  ep?: boolean;
  double?: boolean;
}

const N8 = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];
const K8 = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const ORTH = [[1, 0], [-1, 0], [0, 1], [0, -1]];
export const PIECE_VALUE: Record<PieceType, number> = { P: 1, N: 3, B: 3, R: 5, Q: 9, K: 0 };

export const fileOf = (s: number) => s & 7;
export const rankOf = (s: number) => s >> 3;
const at = (f: number, r: number) => (f < 0 || f > 7 || r < 0 || r > 7 ? -1 : r * 8 + f);
export const other = (c: Color): Color => (c === 'w' ? 'b' : 'w');
export const squareName = (s: number) => 'abcdefgh'[fileOf(s)] + (rankOf(s) + 1);
export function parseSquare(n: string): number {
  const f = 'abcdefgh'.indexOf(n[0]), r = Number(n[1]) - 1;
  return f < 0 || !(r >= 0 && r <= 7) || n.length !== 2 ? -1 : r * 8 + f;
}

export function startPosition(): Position {
  const board: Piece[] = Array(64).fill('');
  const back: PieceType[] = ['R', 'N', 'B', 'Q', 'K', 'B', 'N', 'R'];
  for (let f = 0; f < 8; f++) {
    board[f] = `w${back[f]}`; board[8 + f] = 'wP'; board[48 + f] = 'bP'; board[56 + f] = `b${back[f]}`;
  }
  return { board, turn: 'w', castling: { wK: true, wQ: true, bK: true, bQ: true }, ep: -1, half: 0, full: 1 };
}

export function fromFen(fen: string): Position {
  const [placement, turn, cast, ep, half, full] = fen.trim().split(/\s+/);
  const board: Piece[] = Array(64).fill('');
  let r = 7, f = 0;
  for (const ch of placement) {
    if (ch === '/') { r--; f = 0; continue; }
    if (/\d/.test(ch)) { f += Number(ch); continue; }
    const c: Color = ch === ch.toUpperCase() ? 'w' : 'b';
    board[r * 8 + f] = `${c}${ch.toUpperCase() as PieceType}`;
    f++;
  }
  return {
    board, turn: turn === 'b' ? 'b' : 'w',
    castling: { wK: cast?.includes('K') ?? false, wQ: cast?.includes('Q') ?? false, bK: cast?.includes('k') ?? false, bQ: cast?.includes('q') ?? false },
    ep: !ep || ep === '-' ? -1 : parseSquare(ep), half: Number(half) || 0, full: Number(full) || 1,
  };
}

export function toFen(p: Position): string {
  const rows: string[] = [];
  for (let r = 7; r >= 0; r--) {
    let row = '', empty = 0;
    for (let f = 0; f < 8; f++) {
      const pc = p.board[r * 8 + f];
      if (!pc) { empty++; continue; }
      if (empty) { row += empty; empty = 0; }
      row += pc[0] === 'w' ? pc[1] : pc[1].toLowerCase();
    }
    rows.push(row + (empty || ''));
  }
  const c = p.castling, cs = (c.wK ? 'K' : '') + (c.wQ ? 'Q' : '') + (c.bK ? 'k' : '') + (c.bQ ? 'q' : '');
  return `${rows.join('/')} ${p.turn} ${cs || '-'} ${p.ep >= 0 ? squareName(p.ep) : '-'} ${p.half} ${p.full}`;
}

export function isAttacked(board: Piece[], s: number, by: Color): boolean {
  const f = fileOf(s), r = rankOf(s);
  const pr = by === 'w' ? r - 1 : r + 1;
  let t = at(f - 1, pr); if (t >= 0 && board[t] === `${by}P`) return true;
  t = at(f + 1, pr); if (t >= 0 && board[t] === `${by}P`) return true;
  for (const [df, dr] of N8) { t = at(f + df, r + dr); if (t >= 0 && board[t] === `${by}N`) return true; }
  for (const [df, dr] of K8) { t = at(f + df, r + dr); if (t >= 0 && board[t] === `${by}K`) return true; }
  for (let i = 0; i < 4; i++) {
    for (const [dirs, a, b] of [[DIAG, 'B', 'Q'], [ORTH, 'R', 'Q']] as const) {
      const [df, dr] = dirs[i];
      for (let k = 1; k < 8; k++) {
        t = at(f + df * k, r + dr * k);
        if (t < 0) break;
        const pc = board[t];
        if (pc) { if (pc === `${by}${a}` || pc === `${by}${b}`) return true; break; }
      }
    }
  }
  return false;
}

export const kingSquare = (board: Piece[], c: Color) => board.indexOf(`${c}K`);
export const inCheck = (p: Position, c: Color = p.turn) => isAttacked(p.board, kingSquare(p.board, c), other(c));

function pseudoMoves(p: Position): Move[] {
  const { board } = p, c = p.turn, o = other(c), out: Move[] = [];
  const add = (from: number, to: number, extra?: Partial<Move>) => out.push({ from, to, piece: board[from], captured: board[to], ...extra });
  for (let s = 0; s < 64; s++) {
    const pc = board[s];
    if (!pc || pc[0] !== c) continue;
    const f = fileOf(s), r = rankOf(s), type = pc[1] as PieceType;
    if (type === 'P') {
      const dir = c === 'w' ? 1 : -1, last = c === 'w' ? 7 : 0, home = c === 'w' ? 1 : 6;
      const push = (to: number, extra?: Partial<Move>) => {
        if (rankOf(to) === last) for (const q of ['Q', 'R', 'B', 'N'] as Promo[]) add(s, to, { ...extra, promo: q });
        else add(s, to, extra);
      };
      const one = at(f, r + dir);
      if (one >= 0 && !board[one]) {
        push(one);
        const two = at(f, r + 2 * dir);
        if (r === home && !board[two]) add(s, two, { double: true });
      }
      for (const df of [-1, 1]) {
        const t = at(f + df, r + dir);
        if (t < 0) continue;
        if (board[t] && board[t][0] === o) push(t);
        else if (t === p.ep) push(t, { ep: true, captured: `${o}P` });
      }
    } else if (type === 'N' || type === 'K') {
      for (const [df, dr] of type === 'N' ? N8 : K8) {
        const t = at(f + df, r + dr);
        if (t >= 0 && (!board[t] || board[t][0] === o)) add(s, t);
      }
      if (type === 'K') {
        const base = c === 'w' ? 0 : 56;
        if (s === base + 4 && !isAttacked(board, s, o)) {
          if (p.castling[`${c}K`] && board[base + 7] === `${c}R` && !board[base + 5] && !board[base + 6]
            && !isAttacked(board, base + 5, o) && !isAttacked(board, base + 6, o)) add(s, base + 6, { castle: 'K' });
          if (p.castling[`${c}Q`] && board[base] === `${c}R` && !board[base + 1] && !board[base + 2] && !board[base + 3]
            && !isAttacked(board, base + 3, o) && !isAttacked(board, base + 2, o)) add(s, base + 2, { castle: 'Q' });
        }
      }
    } else {
      const dirs = type === 'B' ? DIAG : type === 'R' ? ORTH : [...DIAG, ...ORTH];
      for (const [df, dr] of dirs) {
        for (let k = 1; k < 8; k++) {
          const t = at(f + df * k, r + dr * k);
          if (t < 0) break;
          if (!board[t]) add(s, t);
          else { if (board[t][0] === o) add(s, t); break; }
        }
      }
    }
  }
  return out;
}

export function makeMove(p: Position, m: Move): Position {
  const board = p.board.slice(), c = p.turn;
  const castling = { ...p.castling };
  board[m.to] = m.promo ? `${c}${m.promo}` : board[m.from];
  board[m.from] = '';
  if (m.ep) board[m.to + (c === 'w' ? -8 : 8)] = '';
  if (m.castle) {
    const base = c === 'w' ? 0 : 56;
    if (m.castle === 'K') { board[base + 5] = board[base + 7]; board[base + 7] = ''; }
    else { board[base + 3] = board[base]; board[base] = ''; }
  }
  if (m.piece[1] === 'K') { castling[`${c}K`] = false; castling[`${c}Q`] = false; }
  for (const [sq, k] of [[0, 'wQ'], [7, 'wK'], [56, 'bQ'], [63, 'bK']] as const) if (m.from === sq || m.to === sq) castling[k] = false;
  return {
    board, turn: other(c), castling,
    ep: m.double ? (m.from + m.to) / 2 : -1,
    half: m.piece[1] === 'P' || m.captured ? 0 : p.half + 1,
    full: p.full + (c === 'b' ? 1 : 0),
  };
}

export function legalMoves(p: Position): Move[] {
  const c = p.turn;
  return pseudoMoves(p).filter(m => { const n = makeMove(p, m); return !isAttacked(n.board, kingSquare(n.board, c), other(c)); });
}

/**
 * Position identity for repetition (Article 9.2.3): same pieces on the same squares, same side to move, same castling
 * rights, and the same en passant capture actually possible.
 */
export function positionKey(p: Position): string {
  let ep = '-';
  if (p.ep >= 0 && legalMoves(p).some(m => m.ep)) ep = String(p.ep);
  const c = p.castling;
  return p.board.map(x => x || '.').join('') + p.turn + (c.wK ? 'K' : '') + (c.wQ ? 'Q' : '') + (c.bK ? 'k' : '') + (c.bQ ? 'q' : '') + ep;
}

/** Dead position (Article 5.2.2) in the cases that come up in play: no checkmate is possible by any series of moves. */
export function isDeadPosition(board: Piece[]): boolean {
  const minors: { t: string; sq: number }[] = [];
  for (let i = 0; i < 64; i++) {
    const pc = board[i];
    if (!pc || pc[1] === 'K') continue;
    if (pc[1] !== 'B' && pc[1] !== 'N') return false;
    minors.push({ t: pc[1], sq: (fileOf(i) + rankOf(i)) & 1 });
  }
  if (minors.length <= 1) return true;
  return minors.every(m => m.t === 'B' && m.sq === minors[0].sq);
}

/**
 * Article 6.9: when a flag falls, the player still loses unless the opponent cannot checkmate by any possible series
 * of legal moves. True when colour `c` has mating material, given the whole board.
 */
export function canEverMate(board: Piece[], c: Color): boolean {
  const mine: { t: string; sq: number }[] = [];
  let theirs = 0;
  for (let i = 0; i < 64; i++) {
    const pc = board[i];
    if (!pc || pc[1] === 'K') continue;
    if (pc[0] !== c) { theirs++; continue; }
    if (pc[1] === 'P' || pc[1] === 'R' || pc[1] === 'Q') return true;
    mine.push({ t: pc[1], sq: (fileOf(i) + rankOf(i)) & 1 });
  }
  if (!mine.length) return false;
  const sameColourBishops = mine.every(m => m.t === 'B' && m.sq === mine[0].sq);
  // A lone minor piece (or bishops all on one colour) can only mate with the opponent's own pieces boxing in their king.
  if (mine.length === 1 || sameColourBishops) return theirs > 0;
  return true;
}

/** Standard Algebraic Notation for a legal move in position p. */
export function toSan(p: Position, m: Move, legal: Move[] = legalMoves(p)): string {
  let s: string;
  if (m.castle) s = m.castle === 'K' ? 'O-O' : 'O-O-O';
  else {
    const t = m.piece[1], cap = !!m.captured;
    if (t === 'P') s = (cap ? 'abcdefgh'[fileOf(m.from)] + 'x' : '') + squareName(m.to) + (m.promo ? '=' + m.promo : '');
    else {
      const rivals = legal.filter(x => x.piece === m.piece && x.to === m.to && x.from !== m.from);
      let dis = '';
      if (rivals.length) {
        if (!rivals.some(x => fileOf(x.from) === fileOf(m.from))) dis = 'abcdefgh'[fileOf(m.from)];
        else if (!rivals.some(x => rankOf(x.from) === rankOf(m.from))) dis = String(rankOf(m.from) + 1);
        else dis = squareName(m.from);
      }
      s = t + dis + (cap ? 'x' : '') + squareName(m.to);
    }
  }
  const n = makeMove(p, m);
  if (inCheck(n)) s += legalMoves(n).length ? '+' : '#';
  return s;
}

export function perft(p: Position, depth: number): number {
  if (!depth) return 1;
  let n = 0;
  for (const m of legalMoves(p)) n += perft(makeMove(p, m), depth - 1);
  return n;
}
