import { describe, expect, it } from 'vitest';
import {
  apply, botMove, canEverMate, checkFlag, createGame, fromFen, isDeadPosition, ladderFor, legalMoves, parseSquare, perft, PRESETS,
  sanitizeTable, startPosition, toFen, toSan, viewFor, type GameState, type TableSettings,
} from '../src/index.js';

const sq = parseSquare;
const human = (id: string) => ({ id, name: id, bot: false, level: 0 as const });
function game(rules: Partial<TableSettings> = {}, now = 0): GameState {
  return createGame({ rules: sanitizeTable({ minutes: 10, increment: 5, ...rules }), ladder: null, players: [human('w'), human('b')], now });
}
function play(g: GameState, moves: string[], t0 = 1000) {
  let t = t0;
  for (const mv of moves) {
    const seat = g.pos.turn === 'w' ? 0 : 1;
    const r = apply(g, seat, { t: 'move', from: sq(mv.slice(0, 2)), to: sq(mv.slice(2, 4)), promo: (mv[4] as any) || undefined }, (t += 1000));
    if (!r.ok) throw new Error(`${mv}: ${r.error}`);
  }
  return t;
}

describe('move generation (perft, standard reference counts)', () => {
  it('start position', () => {
    const p = startPosition();
    expect([1, 2, 3, 4].map(d => perft(p, d))).toEqual([20, 400, 8902, 197281]);
  });
  it('Kiwipete: castling, en passant, promotions, pins', () => {
    expect(perft(fromFen('r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1'), 3)).toBe(97862);
  });
  it('position 3: en passant discovered checks', () => {
    expect(perft(fromFen('8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1'), 4)).toBe(43238);
  });
  it('position 4: promotions and checks', () => {
    expect(perft(fromFen('r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1'), 3)).toBe(9467);
  });
  it('position 5', () => {
    expect(perft(fromFen('rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8'), 3)).toBe(62379);
  });
  it('FEN round trip', () => {
    const f = 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1';
    expect(toFen(fromFen(f))).toBe(f);
  });
});

describe('special moves', () => {
  it('castling both ways moves the rook too, and is refused through check', () => {
    const g = game();
    play(g, ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'g8f6', 'e1g1']);
    expect(g.pos.board[sq('g1')]).toBe('wK');
    expect(g.pos.board[sq('f1')]).toBe('wR');
    expect(g.moves.at(-1)!.san).toBe('O-O');
    const p = fromFen('r3k2r/8/8/8/8/8/5r2/R3K2R w KQkq - 0 1'); // f2 rook attacks f1: no kingside castling
    const ks = legalMoves(p).filter(m => m.castle);
    expect(ks.map(m => m.castle)).toEqual(['Q']);
  });
  it('en passant only on the very next move', () => {
    const g = game();
    play(g, ['e2e4', 'a7a6', 'e4e5', 'd7d5']);
    expect(legalMoves(g.pos).some(m => m.ep)).toBe(true);
    play(g, ['e5d6'], 20000);
    expect(g.pos.board[sq('d5')]).toBe('');
    expect(g.moves.at(-1)!.san).toBe('exd6');
    const h = game();
    play(h, ['e2e4', 'a7a6', 'e4e5', 'd7d5', 'h2h3', 'h7h6']);
    expect(legalMoves(h.pos).some(m => m.ep)).toBe(false);
  });
  it('promotion to any piece, underpromotion included', () => {
    const p = fromFen('8/P6k/8/8/8/8/8/K7 w - - 0 1');
    const promos = legalMoves(p).filter(m => m.from === sq('a7')).map(m => m.promo).sort();
    expect(promos).toEqual(['B', 'N', 'Q', 'R']);
    const g = createGame({ rules: sanitizeTable({}), ladder: null, players: [human('w'), human('b')] });
    g.pos = p;
    expect(apply(g, 0, { t: 'move', from: sq('a7'), to: sq('a8'), promo: 'N' }, 1).ok).toBe(true);
    expect(g.pos.board[sq('a8')]).toBe('wN');
    expect(g.moves[0].san).toBe('a8=N');
  });
  it('SAN disambiguation and check marks', () => {
    const p = fromFen('k7/8/8/8/8/8/8/KN3N2 w - - 0 1');
    const m = legalMoves(p).find(x => x.from === sq('b1') && x.to === sq('d2'))!;
    expect(toSan(p, m)).toBe('Nbd2');
  });
});

describe('game endings', () => {
  it("fool's mate is checkmate", () => {
    const g = game();
    play(g, ['f2f3', 'e7e5', 'g2g4', 'd8h4']);
    expect(g.phase).toMatchObject({ k: 'over', reason: 'checkmate', winner: 'b' });
    expect(g.moves.at(-1)!.san).toBe('Qh4#');
  });
  it('stalemate is a draw', () => {
    const g = game();
    g.pos = fromFen('7k/8/6Q1/8/8/8/8/K7 w - - 0 1');
    play(g, ['g6f7']);
    expect(g.phase).toMatchObject({ k: 'over', reason: 'stalemate', winner: null });
  });
  it('dead positions end at once', () => {
    expect(isDeadPosition(fromFen('8/8/8/4k3/8/8/2B5/4K3 w - - 0 1').board)).toBe(true);
    expect(isDeadPosition(fromFen('8/8/8/4k3/8/4b3/2B5/4K3 w - - 0 1').board)).toBe(false);
    const g = game();
    g.pos = fromFen('8/8/8/4k3/8/3n4/2B5/4K3 w - - 0 1');
    play(g, ['c2d3']);
    expect(g.phase).toMatchObject({ reason: 'dead' });
  });
  it('threefold can be claimed, fivefold ends automatically', () => {
    const g = game();
    const shuffle = ['g1f3', 'g8f6', 'f3g1', 'f6g8'];
    play(g, shuffle);
    expect(apply(g, 0, { t: 'claimDraw' }, 9000).ok).toBe(false);
    play(g, shuffle, 10000);
    expect(apply(g, 0, { t: 'claimDraw' }, 20000)).toEqual({ ok: true });
    expect(g.phase).toMatchObject({ reason: 'threefold' });
    const h = game();
    play(h, [...shuffle, ...shuffle, ...shuffle, ...shuffle]);
    expect(h.phase).toMatchObject({ reason: 'fivefold', winner: null });
  });
  it('50 moves can be claimed, 75 is automatic', () => {
    const g = game();
    g.pos = fromFen('k7/8/8/8/8/8/8/K6R w - - 99 80');
    play(g, ['h1h2']);
    expect(viewFor(g, 0).claim).toBe('fifty');
    const h = game();
    h.pos = fromFen('k7/8/8/8/8/8/8/K6R w - - 149 100');
    play(h, ['h1h2']);
    expect(h.phase).toMatchObject({ reason: 'seventyfive' });
  });
  it('resign and draw by agreement', () => {
    const g = game();
    expect(apply(g, 1, { t: 'offerDraw' }, 1).ok).toBe(true);
    expect(apply(g, 0, { t: 'acceptDraw' }, 2).ok).toBe(true);
    expect(g.phase).toMatchObject({ reason: 'agreement', winner: null });
    const h = game();
    apply(h, 0, { t: 'resign' }, 1);
    expect(h.phase).toMatchObject({ reason: 'resign', winner: 'b' });
  });
});

describe('clocks', () => {
  it('runs after the first move, adds the increment, and flags', () => {
    const g = game({ minutes: 1, increment: 2 }, 0);
    apply(g, 0, { t: 'move', from: sq('e2'), to: sq('e4') }, 5000); // White's first move is free
    expect(g.clock.w).toBe(60000);
    apply(g, 1, { t: 'move', from: sq('e7'), to: sq('e5') }, 15000); // Black used 10 s, gets +2
    expect(g.clock.b).toBe(52000);
    expect(checkFlag(g, 15000 + 59000)).toBe(false);
    expect(checkFlag(g, 15000 + 61000)).toBe(true);
    expect(g.phase).toMatchObject({ reason: 'timeout', winner: 'b' });
  });
  it('flag fall against a lone king is a draw', () => {
    const g = game({ minutes: 1, increment: 0 }, 0);
    g.pos = fromFen('k7/8/8/8/8/8/8/K6Q b - - 0 1');
    g.runningSince = 1;
    expect(canEverMate(g.pos.board, 'b')).toBe(false);
    checkFlag(g, 100000);
    expect(g.phase).toMatchObject({ reason: 'timeout', winner: 'w' });
    const h = game({ minutes: 1, increment: 0 }, 0);
    h.pos = fromFen('k7/8/8/8/8/8/8/K6Q w - - 0 1');
    h.runningSince = 1;
    checkFlag(h, 100000);
    expect(h.phase).toMatchObject({ reason: 'timeout-draw', winner: null });
  });
});

describe('tables and ladders', () => {
  it('only the exact presets are ranked', () => {
    expect(ladderFor(PRESETS.rapid.rules)).toBe('rapid');
    expect(ladderFor(sanitizeTable({ minutes: 10, increment: 5, takebacks: true }))).toBe(null);
    expect(ladderFor(sanitizeTable({ minutes: 7, increment: 0 }))).toBe(null);
  });
  it('takebacks need the other player to agree', () => {
    const g = game({ takebacks: true });
    play(g, ['e2e4', 'e7e5']);
    expect(apply(g, 0, { t: 'takeback' }, 9000).ok).toBe(true);
    expect(apply(g, 0, { t: 'acceptTakeback' }, 9001).ok).toBe(false);
    expect(apply(g, 1, { t: 'acceptTakeback' }, 9002).ok).toBe(true);
    expect(g.moves.length).toBe(0);
    expect(toFen(g.pos)).toBe(toFen(startPosition()));
  });
});

describe('bots', () => {
  it('every level finds a legal move fast and takes a free queen', () => {
    const p = fromFen('rnb1kbnr/pppp1ppp/8/4p1q1/3P4/2N5/PPP1PPPP/R1BQKBNR w KQkq - 0 1'); // Bxg5 wins the queen
    for (const level of [1, 2, 3] as const) {
      const t = Date.now();
      const m = botMove(p, level, () => 0)!;
      expect(Date.now() - t).toBeLessThan(5000);
      expect([m.from, m.to]).toEqual([sq('c1'), sq('g5')]);
    }
    expect(legalMoves(startPosition())).toContainEqual(botMove(startPosition(), 0)!);
  });
  it('mate in one is found by Hard and Expert', () => {
    const p = fromFen('6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1');
    for (const level of [2, 3] as const) expect(toSan(p, botMove(p, level, () => 0)!)).toBe('Ra8#');
  });
});
