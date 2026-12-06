import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client, type Room } from 'colyseus.js';
import { createServer } from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { config } from '../src/config.js';

let port = 0;
let shutdown: () => Promise<void>;
let launcherHits: any[] = [];

beforeAll(async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'kingfall-'));
  // A fake launcher that records results.
  const fake = createServer((req, res) => {
    let body = '';
    req.on('data', c => (body += c));
    req.on('end', () => {
      launcherHits.push({ url: req.url, headers: req.headers, body: JSON.parse(body || '{}') });
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ratings: [] }));
    });
  });
  await new Promise<void>(r => fake.listen(0, r));
  Object.assign(config, { devAuth: true, dataDir: dir, botDelayMs: 0 });
  Object.assign(config.launcher, { apiUrl: `http://127.0.0.1:${(fake.address() as any).port}`, resultSecret: 'test-secret' });
  const { Outbox } = await import('../src/outbox.js');
  const ob = await import('../src/outbox.js');
  // rebind the shared outbox to the test settings
  Object.assign((ob.outbox as any).opts, { dataDir: dir, apiUrl: config.launcher.apiUrl, secret: 'test-secret' });
  (ob.outbox as any).dir = path.join(dir, 'outbox');
  await ob.outbox.start(200);
  void Outbox;
  const { createApp } = await import('../src/app.js');
  const { gameServer } = createApp();
  port = 30000 + Math.floor(Math.random() * 20000);
  await gameServer.listen(port);
  shutdown = async () => { ob.outbox.stop(); await gameServer.gracefullyShutdown(false); fake.close(); };
});

afterAll(async () => { await shutdown?.(); });

function client(name: string) {
  const c = new Client(`ws://127.0.0.1:${port}`);
  c.auth.token = `dev:${name}`;
  return c;
}

const sq = (n: string) => 'abcdefgh'.indexOf(n[0]) + (Number(n[1]) - 1) * 8;
function quiet(r: Room) { for (const t of ['chat', 'chatHistory', 'ratings', 'result', 'notice', 'pong']) r.onMessage(t, () => {}); }
function latest(r: Room) { const box: { t: any } = { t: null }; r.onMessage('table', (t: any) => (box.t = t)); return box; }
const until = async (f: () => boolean, ms = 5000) => { for (let i = 0; i < ms / 20 && !f(); i++) await new Promise(r => setTimeout(r, 20)); expect(f()).toBe(true); };

describe('table room', () => {
  it('rejects players without a token', async () => {
    const c = new Client(`ws://127.0.0.1:${port}`);
    await expect(c.create('table', {})).rejects.toBeTruthy();
  });

  it('plays a ranked game between two people to checkmate and reports the result', async () => {
    const a = await client('Ana').create('table', { quickLadder: 'blitz' });
    const A = latest(a); quiet(a);
    const b = await client('Ben').joinById(a.roomId);
    const B = latest(b); quiet(b);
    const spec = await client('Cy').joinById(a.roomId, { spectate: true });
    const S = latest(spec); quiet(spec);
    const errors: string[] = [];
    [a, b].forEach(r => r.onMessage('error', (e: string) => errors.push(e)));
    const done = new Promise<any>(res => a.onMessage('result', res));
    await until(() => A.t?.seats?.length === 2);
    expect(A.t.hostId).toBe('dev-ana');
    b.send('start'); // not the host: refused
    await until(() => errors.includes('Only the host can do that'));
    a.send('start');
    await until(() => A.t?.status === 'playing' && B.t?.status === 'playing');
    const white = A.t.you === 0 ? a : b, black = white === a ? b : a;
    const moves: [Room, string, string][] = [[white, 'f2', 'f3'], [black, 'e7', 'e5'], [white, 'g2', 'g4'], [black, 'd8', 'h4']];
    for (const [r, f, t] of moves) {
      const n = A.t.view.moves.length;
      r.send('act', { t: 'move', from: sq(f), to: sq(t) });
      await until(() => A.t.view.moves.length === n + 1);
    }
    const result = await done;
    expect(result.ranked).toBe(true);
    expect(result.ladder).toBe('blitz');
    expect(result.moves).toEqual(['f3', 'e5', 'g4', 'Qh4#']);
    const winner = result.seats.find((x: any) => x.place === 1);
    expect(winner.seat).toBe(1);
    expect(winner.stats.checkmates).toBe(1);
    expect(result.seats.every((x: any) => !x.bot && x.playerId)).toBe(true);
    expect(S.t.spectator).toBe(true);
    expect(S.t.view.you).toBeNull();
    for (let i = 0; i < 50 && !launcherHits.length; i++) await new Promise(r => setTimeout(r, 100));
    const hit = launcherHits.find(h => h.url === '/v1/matches');
    expect(hit.body.matchId).toBe(result.matchId);
    expect(hit.headers['idempotency-key']).toBe(result.matchId);
    expect(hit.headers['x-game-signature']).toMatch(/^t=\d+,v1=[0-9a-f]{64}$/);
    await Promise.all([a.leave(), b.leave(), spec.leave()]);
  }, 30000);

  it('a practice table starts against a bot that answers moves and draw offers', async () => {
    const a = await client('Dee').create('table', { practice: true, botLevel: 2, settings: { minutes: 5, increment: 0, hostColor: 'w' } });
    const A = latest(a); quiet(a);
    a.onMessage('error', () => {});
    await until(() => A.t?.status === 'playing');
    expect(A.t.you).toBe(0);
    expect(A.t.ladder).toBeNull();
    a.send('act', { t: 'move', from: sq('e2'), to: sq('e4') });
    await until(() => A.t.view.moves.length === 2); // the bot replied
    a.send('act', { t: 'offerDraw' });
    await until(() => A.t.view.drawOffer === null && A.t.view.phase.k === 'play');
    const done = new Promise<any>(res => a.onMessage('result', res));
    a.send('act', { t: 'resign' });
    const result = await done;
    expect(result.ranked).toBe(false);
    expect(result.seats.find((x: any) => x.bot).place).toBe(1);
    await a.leave();
  }, 30000);

  it('voice tokens are refused to non-seated players', async () => {
    const res = await fetch(`http://127.0.0.1:${port}/api/voice-token`, { method: 'POST', headers: { authorization: 'Bearer dev:Zed', 'content-type': 'application/json' }, body: JSON.stringify({ room: 'table:nope' }) });
    expect([403, 503]).toContain(res.status);
  });
});
