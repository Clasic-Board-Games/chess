import { botAcceptsDraw, type BotLevel } from './bots.js';
import {
  canEverMate, inCheck, isDeadPosition, kingSquare, legalMoves, makeMove, positionKey, startPosition, toFen, toSan,
  type Color, type Move, type Piece, type Position, type Promo,
} from './chess.js';

export type LadderId = 'blitz' | 'rapid' | 'classical';
export type TableKind = 'ranked' | 'casual' | 'learn';

export interface TableSettings {
  name: string;
  /** Minutes on each clock. 0 = no clock. */
  minutes: number;
  /** Seconds added after each move (Fischer increment). */
  increment: number;
  /** Who the host plays: white, black or random. */
  hostColor: 'w' | 'b' | 'r';
  /** Ask the opponent to take back a move. Never in ranked games. */
  takebacks: boolean;
  /** Show the squares a piece can move to. Never in ranked games. */
  hints: boolean;
  /** Either player may offer a draw. */
  drawOffers: boolean;
  ranked: boolean;
  /** Always 2: chess is two players. Kept for the shared table code. */
  players: 2;
}

export interface Preset { label: string; blurb: string; rules: TableSettings }
const base = (minutes: number, increment: number, name: string): TableSettings =>
  ({ name, minutes, increment, hostColor: 'r', takebacks: false, hints: false, drawOffers: true, ranked: true, players: 2 });

/** One ranked ladder per clock speed. A table is ranked only with exactly these settings. */
export const PRESETS: Record<LadderId, Preset> = {
  blitz: { label: 'Blitz', blurb: '3 minutes each, +2 seconds a move', rules: base(3, 2, 'Blitz') },
  rapid: { label: 'Rapid', blurb: '10 minutes each, +5 seconds a move', rules: base(10, 5, 'Rapid') },
  classical: { label: 'Classical', blurb: '30 minutes each, +20 seconds a move', rules: base(30, 20, 'Classical') },
};
export const LADDERS = Object.keys(PRESETS) as LadderId[];

/** Rank titles shown next to a rating (the launcher keeps the rating; new players start at 1200). */
export const TITLES: { min: number; name: string }[] = [
  { min: 0, name: 'Pawn' }, { min: 1100, name: 'Knight' }, { min: 1250, name: 'Bishop' },
  { min: 1400, name: 'Rook' }, { min: 1600, name: 'Queen' }, { min: 1800, name: 'King' },
];
export const titleFor = (rating: number) => TITLES.filter(t => rating >= t.min).pop()!.name;

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
export function sanitizeTable(s: Partial<TableSettings>): TableSettings {
  const minutes = clamp(Math.round(Number(s.minutes ?? 10)), 0, 90);
  return {
    name: String(s.name ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 40),
    minutes,
    increment: minutes ? clamp(Math.round(Number(s.increment ?? 0)), 0, 60) : 0,
    hostColor: s.hostColor === 'w' || s.hostColor === 'b' ? s.hostColor : 'r',
    takebacks: !!s.takebacks,
    hints: !!s.hints,
    drawOffers: s.drawOffers !== false,
    ranked: !!s.ranked,
    players: 2,
  };
}

/** The ladder these settings are ranked on, or null if they don't match a ranked preset exactly. */
export function ladderFor(s: TableSettings): LadderId | null {
  if (s.takebacks || s.hints || !s.drawOffers) return null;
  return LADDERS.find(l => PRESETS[l].rules.minutes === s.minutes && PRESETS[l].rules.increment === s.increment) ?? null;
}

export const clockLabel = (s: { minutes: number; increment: number }) => (s.minutes ? `${s.minutes} + ${s.increment}` : 'No clock');

export function rulesSummary(s: TableSettings): string[] {
  const out = [s.minutes ? `Clock: ${s.minutes} minutes each, plus ${s.increment} second${s.increment === 1 ? '' : 's'} after every move.` : 'No clock: take as long as you like.'];
  out.push(s.hostColor === 'r' ? 'Colours are picked at random.' : `The host plays ${s.hostColor === 'w' ? 'White' : 'Black'}.`);
  out.push('Full official rules: castling, en passant, promotion to any piece, stalemate, threefold and fivefold repetition, 50 and 75 move rules.');
  if (s.drawOffers) out.push('Draw offers allowed.');
  if (s.takebacks) out.push('Takebacks allowed when the other player agrees.');
  if (s.hints) out.push('Legal moves are highlighted.');
  return out;
}

/* ------------------------------------------------------------------ game state */

export interface SeatPlayer { id: string; name: string; bot: boolean; level: BotLevel }
export interface PlayedMove { san: string; from: number; to: number; promo?: Promo; captured?: Piece; castle?: 'K' | 'Q'; ep?: boolean; color: Color; check: boolean }
export type EndReason = 'checkmate' | 'stalemate' | 'dead' | 'fivefold' | 'seventyfive' | 'threefold' | 'fifty' | 'agreement' | 'resign' | 'timeout' | 'timeout-draw' | 'abandon';
export type Phase = { k: 'play' } | { k: 'over'; reason: EndReason; winner: Color | null; text: string };

export interface GameState {
  rules: TableSettings;
  ladder: LadderId | null;
  /** players[0] plays White, players[1] plays Black. */
  players: [SeatPlayer, SeatPlayer];
  pos: Position;
  /** Snapshots for takebacks: the position before each move. */
  before: Position[];
  moves: PlayedMove[];
  counts: Record<string, number>;
  /** Milliseconds left on each clock. */
  clock: Record<Color, number>;
  /** When the side to move's clock started running (0 = clock stopped). */
  runningSince: number;
  drawOffer: Color | null;
  takeback: Color | null;
  phase: Phase;
  startedAt: number;
  endedAt: number | null;
}

export type Action =
  | { t: 'move'; from: number; to: number; promo?: Promo }
  | { t: 'resign' } | { t: 'offerDraw' } | { t: 'acceptDraw' } | { t: 'declineDraw' } | { t: 'claimDraw' }
  | { t: 'takeback' } | { t: 'acceptTakeback' } | { t: 'declineTakeback' };

export const colorOf = (seat: number): Color => (seat === 0 ? 'w' : 'b');
export const seatOf = (c: Color) => (c === 'w' ? 0 : 1);
const NAME: Record<Color, string> = { w: 'White', b: 'Black' };

export function createGame(opts: { rules: TableSettings; ladder: LadderId | null; players: [SeatPlayer, SeatPlayer]; now?: number }): GameState {
  const pos = startPosition(), ms = opts.rules.minutes * 60_000;
  return {
    rules: opts.rules, ladder: opts.ladder, players: opts.players, pos, before: [], moves: [], counts: { [positionKey(pos)]: 1 },
    clock: { w: ms, b: ms }, runningSince: 0, drawOffer: null, takeback: null, phase: { k: 'play' },
    startedAt: opts.now ?? Date.now(), endedAt: null,
  };
}

/** Clock time left for colour c right now. */
export function timeLeft(g: GameState, c: Color, now: number): number {
  if (!g.rules.minutes) return Infinity;
  const run = g.phase.k === 'play' && g.runningSince && g.pos.turn === c ? now - g.runningSince : 0;
  return Math.max(0, g.clock[c] - run);
}

function end(g: GameState, reason: EndReason, winner: Color | null, text: string, now: number) {
  if (g.rules.minutes && g.runningSince) g.clock[g.pos.turn] = Math.max(0, g.clock[g.pos.turn] - (now - g.runningSince));
  g.runningSince = 0;
  g.phase = { k: 'over', reason, winner, text };
  g.endedAt = now;
  g.drawOffer = null; g.takeback = null;
}

/** If the side to move has run out of time, end the game (Article 6.9). Returns true if it ended. */
export function checkFlag(g: GameState, now: number): boolean {
  if (g.phase.k !== 'play' || !g.rules.minutes || !g.runningSince) return false;
  const c = g.pos.turn;
  if (timeLeft(g, c, now) > 0) return false;
  const o: Color = c === 'w' ? 'b' : 'w';
  g.runningSince = now; // so end() zeroes the clock
  if (canEverMate(g.pos.board, o)) end(g, 'timeout', o, `${NAME[c]} ran out of time. ${NAME[o]} wins.`, now);
  else end(g, 'timeout-draw', null, `${NAME[c]} ran out of time, but ${NAME[o]} can't checkmate. Draw.`, now);
  return true;
}

export const canMove = (g: GameState, seat: number) => g.phase.k === 'play' && colorOf(seat) === g.pos.turn;
/** Moves can only be made by the side to move; the other actions are allowed any time during play. */
export const canAct = canMove;

export function claimable(g: GameState): 'threefold' | 'fifty' | null {
  if (g.phase.k !== 'play') return null;
  if ((g.counts[positionKey(g.pos)] ?? 0) >= 3) return 'threefold';
  if (g.pos.half >= 100) return 'fifty';
  return null;
}

export type ApplyResult = { ok: true } | { ok: false; error: string };

export function apply(g: GameState, seat: number, a: Action, now: number): ApplyResult {
  if (g.phase.k !== 'play') return { ok: false, error: 'The game is over' };
  if (checkFlag(g, now)) return { ok: false, error: 'Time ran out' };
  const me = colorOf(seat), opp: Color = me === 'w' ? 'b' : 'w';
  switch (a?.t) {
    case 'move': {
      if (g.pos.turn !== me) return { ok: false, error: 'It is not your turn' };
      const legal = legalMoves(g.pos);
      const cands = legal.filter(m => m.from === a.from && m.to === a.to);
      if (!cands.length) return { ok: false, error: 'That move is not legal' };
      const m = cands.length > 1 ? cands.find(x => x.promo === (a.promo ?? 'Q')) : cands[0];
      if (!m) return { ok: false, error: 'Pick a piece to promote to' };
      playMove(g, m, legal, now);
      return { ok: true };
    }
    case 'resign':
      end(g, 'resign', opp, `${NAME[me]} resigned. ${NAME[opp]} wins.`, now);
      return { ok: true };
    case 'offerDraw':
      if (!g.rules.drawOffers) return { ok: false, error: 'Draw offers are off at this table' };
      if (g.drawOffer === opp) { end(g, 'agreement', null, 'Draw agreed.', now); return { ok: true }; }
      g.drawOffer = me;
      return { ok: true };
    case 'acceptDraw':
      if (g.drawOffer !== opp) return { ok: false, error: 'There is no draw offer' };
      end(g, 'agreement', null, 'Draw agreed.', now);
      return { ok: true };
    case 'declineDraw':
      if (g.drawOffer !== opp) return { ok: false, error: 'There is no draw offer' };
      g.drawOffer = null;
      return { ok: true };
    case 'claimDraw': {
      const c = claimable(g);
      if (!c) return { ok: false, error: 'There is no draw to claim yet' };
      end(g, c, null, c === 'threefold' ? 'Draw claimed: the same position three times.' : 'Draw claimed: 50 moves each without a capture or pawn move.', now);
      return { ok: true };
    }
    case 'takeback':
      if (!g.rules.takebacks) return { ok: false, error: 'Takebacks are off at this table' };
      if (!g.moves.some(m => m.color === me)) return { ok: false, error: 'You have no move to take back' };
      g.takeback = me;
      return { ok: true };
    case 'acceptTakeback':
      if (g.takeback !== opp) return { ok: false, error: 'There is no takeback request' };
      undoFor(g, opp, now);
      return { ok: true };
    case 'declineTakeback':
      if (g.takeback !== opp) return { ok: false, error: 'There is no takeback request' };
      g.takeback = null;
      return { ok: true };
  }
  return { ok: false, error: 'Unknown action' };
}

function playMove(g: GameState, m: Move, legal: Move[], now: number) {
  const mover = g.pos.turn;
  const san = toSan(g.pos, m, legal);
  if (g.rules.minutes) {
    if (g.runningSince) g.clock[mover] = Math.max(0, g.clock[mover] - (now - g.runningSince)) + g.rules.increment * 1000;
    g.runningSince = now; // the opponent's clock starts (White's first move is free, as online)
  }
  g.before.push(g.pos);
  g.pos = makeMove(g.pos, m);
  const check = inCheck(g.pos);
  g.moves.push({ san, from: m.from, to: m.to, promo: m.promo, captured: m.captured || undefined, castle: m.castle, ep: m.ep, color: mover, check });
  const key = positionKey(g.pos);
  g.counts[key] = (g.counts[key] ?? 0) + 1;
  g.drawOffer = g.drawOffer === mover ? mover : null; // making a move answers (declines) the opponent's offer
  g.takeback = null;
  const replies = legalMoves(g.pos);
  const opp = g.pos.turn;
  if (!replies.length) {
    if (check) end(g, 'checkmate', mover, `Checkmate. ${NAME[mover]} wins.`, now);
    else end(g, 'stalemate', null, `Stalemate: ${NAME[opp]} has no legal move. Draw.`, now);
  } else if (isDeadPosition(g.pos.board)) end(g, 'dead', null, 'Neither side can checkmate any more. Draw.', now);
  else if (g.counts[key] >= 5) end(g, 'fivefold', null, 'The same position five times. Automatic draw.', now);
  else if (g.pos.half >= 150) end(g, 'seventyfive', null, '75 moves each without a capture or pawn move. Automatic draw.', now);
}

/** Take back the last move by colour c (and the opponent's reply after it, if any). */
function undoFor(g: GameState, c: Color, now: number) {
  let n = g.moves[g.moves.length - 1]?.color === c ? 1 : 2;
  while (n-- > 0 && g.moves.length) {
    const key = positionKey(g.pos);
    g.counts[key] = Math.max(0, (g.counts[key] ?? 1) - 1);
    g.pos = g.before.pop()!;
    g.moves.pop();
  }
  g.takeback = null; g.drawOffer = null;
  if (g.rules.minutes) g.runningSince = g.moves.length ? now : 0;
}

/** A bot answers a pending draw offer or takeback request. Returns the action, or null. */
export function botReply(g: GameState, seat: number): Action | null {
  const me = colorOf(seat), opp: Color = me === 'w' ? 'b' : 'w', p = g.players[seat];
  if (g.drawOffer === opp) return botAcceptsDraw(g.pos, me, p.level) ? { t: 'acceptDraw' } : { t: 'declineDraw' };
  if (g.takeback === opp) return { t: 'acceptTakeback' };
  return null;
}

/* ------------------------------------------------------------------ what players see */

export interface GameView {
  rules: TableSettings;
  ladder: LadderId | null;
  players: { name: string; bot: boolean; level: BotLevel; color: Color }[];
  fen: string;
  board: Piece[];
  turn: Color;
  moves: PlayedMove[];
  /** Legal moves for the side to move as [from, to, promo?] (every viewer gets them; the client decides what to show). */
  legal: [number, number, Promo?][];
  check: number;
  /** Milliseconds left, or -1 when there is no clock. */
  clock: Record<Color, number>;
  running: Color | null;
  serverNow: number;
  drawOffer: Color | null;
  takeback: Color | null;
  claim: 'threefold' | 'fifty' | null;
  half: number;
  phase: Phase;
  you: { seat: number; color: Color } | null;
}

export function viewFor(g: GameState, seat: number | null, now = Date.now()): GameView {
  const legal = g.phase.k === 'play' ? legalMoves(g.pos).map(m => (m.promo ? [m.from, m.to, m.promo] : [m.from, m.to]) as [number, number, Promo?]) : [];
  return {
    rules: g.rules, ladder: g.ladder,
    players: g.players.map((p, i) => ({ name: p.name, bot: p.bot, level: p.level, color: colorOf(i) })),
    fen: toFen(g.pos), board: g.pos.board, turn: g.pos.turn, moves: g.moves, legal,
    check: inCheck(g.pos) ? kingSquare(g.pos.board, g.pos.turn) : -1,
    clock: g.rules.minutes ? { w: timeLeft(g, 'w', now), b: timeLeft(g, 'b', now) } : { w: -1, b: -1 },
    running: g.phase.k === 'play' && g.rules.minutes && g.runningSince ? g.pos.turn : null,
    serverNow: now, drawOffer: g.drawOffer, takeback: g.takeback, claim: claimable(g), half: g.pos.half,
    phase: g.phase, you: seat === null ? null : { seat, color: colorOf(seat) },
  };
}
