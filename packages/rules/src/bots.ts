import { fileOf, inCheck, isDeadPosition, legalMoves, makeMove, rankOf, type Move, type Piece, type Position } from './chess.js';

export type BotLevel = 0 | 1 | 2 | 3;
export const BOT_LEVELS = ['Easy', 'Normal', 'Hard', 'Expert'] as const;
export const BOT_BLURB: Record<BotLevel, string> = {
  0: 'Easy: plays loose and grabs pieces',
  1: 'Normal: sees one move ahead',
  2: 'Hard: looks two moves deep',
  3: 'Expert: calculates three moves deep plus every capture',
};
/** Rough strength, shown in the lobby. */
export const BOT_ELO: Record<BotLevel, number> = { 0: 600, 1: 1000, 2: 1400, 3: 1800 };

const VAL: Record<string, number> = { P: 100, N: 320, B: 330, R: 500, Q: 900, K: 0 };
const PST_N = [
  -50, -40, -30, -30, -30, -30, -40, -50, -40, -20, 0, 5, 5, 0, -20, -40, -30, 5, 10, 15, 15, 10, 5, -30, -30, 0, 15, 20, 20, 15, 0, -30,
  -30, 5, 15, 20, 20, 15, 5, -30, -30, 0, 10, 15, 15, 10, 0, -30, -40, -20, 0, 0, 0, 0, -20, -40, -50, -40, -30, -30, -30, -30, -40, -50,
];

/** Static evaluation in centipawns from White's point of view. */
export function evaluate(board: Piece[]): number {
  let score = 0, material = 0;
  for (let i = 0; i < 64; i++) { const p = board[i]; if (p && p[1] !== 'K' && p[1] !== 'P') material += VAL[p[1]]; }
  const endgame = material <= 2600;
  for (let i = 0; i < 64; i++) {
    const p = board[i];
    if (!p) continue;
    const f = fileOf(i), r = rankOf(i), rr = p[0] === 'w' ? r : 7 - r;
    let v = VAL[p[1]];
    switch (p[1]) {
      case 'P': v += rr * (endgame ? 14 : 6) + (f === 3 || f === 4 ? rr * 5 : 0); break;
      case 'N': v += PST_N[i]; break;
      case 'B': v += PST_N[i] / 2 + 10; break;
      case 'R': v += rr === 6 ? 20 : 0; break;
      case 'Q': v += rr === 0 ? 0 : 4; break;
      case 'K': v += endgame ? 20 - (Math.abs(3.5 - f) + Math.abs(3.5 - r)) * 8 : rr === 0 && (f <= 2 || f >= 6) ? 30 : -rr * 12; break;
    }
    score += p[0] === 'w' ? v : -v;
  }
  return score;
}

const moveScore = (m: Move) => (m.captured ? VAL[m.captured[1]] * 10 - VAL[m.piece[1]] : 0) + (m.promo === 'Q' ? 900 : 0) + (m.castle ? 50 : 0);
const order = (ms: Move[]) => ms.sort((a, b) => moveScore(b) - moveScore(a));

interface Budget { nodes: number; max: number }
const MATE = 100000;

function quiesce(p: Position, alpha: number, beta: number, b: Budget, depth: number): number {
  b.nodes++;
  const stand = evaluate(p.board) * (p.turn === 'w' ? 1 : -1);
  if (stand >= beta) return beta;
  if (stand > alpha) alpha = stand;
  if (depth <= 0 || b.nodes > b.max) return alpha;
  const caps = order(legalMoves(p).filter(m => m.captured || m.promo === 'Q'));
  for (const m of caps) {
    const v = -quiesce(makeMove(p, m), -beta, -alpha, b, depth - 1);
    if (v >= beta) return beta;
    if (v > alpha) alpha = v;
  }
  return alpha;
}

function search(p: Position, depth: number, alpha: number, beta: number, ply: number, b: Budget, q: boolean): number {
  b.nodes++;
  const ms = legalMoves(p);
  if (!ms.length) return inCheck(p) ? -MATE + ply : 0;
  if (p.half >= 100 || isDeadPosition(p.board)) return 0;
  if (depth <= 0 || b.nodes > b.max) return q ? quiesce(p, alpha, beta, b, 4) : evaluate(p.board) * (p.turn === 'w' ? 1 : -1);
  order(ms);
  for (const m of ms) {
    const v = -search(makeMove(p, m), depth - 1, -beta, -alpha, ply + 1, b, q);
    if (v > alpha) alpha = v;
    if (alpha >= beta) break;
  }
  return alpha;
}

const SETTINGS: Record<BotLevel, { depth: number; noise: number; q: boolean; max: number }> = {
  0: { depth: 0, noise: 0, q: false, max: 0 },
  1: { depth: 1, noise: 90, q: false, max: 5_000 },
  2: { depth: 2, noise: 30, q: true, max: 40_000 },
  3: { depth: 3, noise: 8, q: true, max: 150_000 },
};

/** Pick a move for the side to move. `rand` lets tests make bots repeatable. */
export function botMove(p: Position, level: BotLevel, rand: () => number = Math.random): Move | null {
  const ms = legalMoves(p);
  if (!ms.length) return null;
  if (level === 0) {
    const caps = ms.filter(m => m.captured);
    const mates = ms.filter(m => { const n = makeMove(p, m); return inCheck(n) && !legalMoves(n).length; });
    if (mates.length && rand() < 0.5) return mates[0];
    if (caps.length && rand() < 0.45) return caps[Math.floor(rand() * caps.length)];
    return ms[Math.floor(rand() * ms.length)];
  }
  const s = SETTINGS[level], b: Budget = { nodes: 0, max: s.max };
  order(ms);
  const scored = ms.map(m => ({ m, v: -search(makeMove(p, m), s.depth - 1, -MATE * 2, MATE * 2, 1, b, s.q) + rand() * s.noise }));
  scored.sort((a, c) => c.v - a.v);
  return scored[0].m;
}

/** Bots accept a draw when they are clearly worse (or it's an Easy bot that just wants to play again). */
export function botAcceptsDraw(p: Position, botColor: 'w' | 'b', level: BotLevel): boolean {
  const e = evaluate(p.board) * (botColor === 'w' ? 1 : -1);
  return level === 0 ? e < 100 : e < -150;
}
