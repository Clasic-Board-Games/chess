import type { Room } from 'colyseus.js';
import { PIECE_VALUE, PRESETS, clockLabel, type Color, type GameView, type Piece, type PieceType, type Promo } from '@kingfall/rules';
import { Board3D, pieceSvg } from './board3d.js';
import { forget, net, remember, type ChatLine, type TableInfo } from './net.js';
import { app } from './state.js';
import { $, ask, closeModal, esc, initials, toast } from './ui.js';
import { voice } from './voice.js';
import { AvDock } from './av-dock.js';
import { bridge } from './launcher-bridge.js';
import { turnAlerts } from './launcher-turn.js';
import { gameLook, onLooksChange, wantLooks } from './cosmetics.js';
import { rankDelta, rankTag } from './rank-badge.js';

let room: Room | null = null;
let T: TableInfo | null = null;
let receivedAt = 0;
let board: Board3D | null = null;
let chat: ChatLine[] = [];
let ratings: any = null;
let result: any = null;
let resultShown = '';
let voiceTried = '';
let lastBanner = '';
let gameKey = '';

const ui = { sel: -1, userFlip: false };

const V = () => T?.view ?? null;
const myColor = (): Color | null => V()?.you?.color ?? null;
const playing = () => T?.status === 'playing' && V()?.phase.k === 'play';
const myTurn = () => playing() && !!myColor() && V()!.turn === myColor();
function put(sel: string, html: string) { const el = $(sel); if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; } }
const NAME: Record<Color, string> = { w: 'White', b: 'Black' };

export const currentRoom = () => room;
export const inTable = () => !!room;

/* ------------------------------------------------------------------ joining */

export async function enter(r: Room) {
  if (room && room !== r) await leave(false);
  room = r; T = null; chat = []; ratings = null; result = null; resultShown = ''; voiceTried = ''; lastBanner = ''; gameKey = '';
  ui.sel = -1; ui.userFlip = false;
  remember(r);
  r.onMessage('table', (t: TableInfo) => { T = t; receivedAt = Date.now(); render(); });
  r.onMessage('chat', (l: ChatLine) => { chat.push(l); chat = chat.slice(-200); renderChat(); });
  r.onMessage('chatHistory', (ls: ChatLine[]) => { chat = ls; renderChat(); });
  r.onMessage('error', (m: string) => toast(m));
  r.onMessage('notice', (m: string) => toast(m));
  r.onMessage('result', (res: any) => { result = res; setTimeout(showResult, 900); });
  r.onMessage('ratings', (rr: any) => { ratings = rr; if (resultShown) showResult(true); });
  r.onMessage('pong', () => {});
  r.onLeave(code => {
    if (room !== r) return;
    room = null; T = null; forget(); bridge.setTable(null); void voice.leave();
    if (code === 4001) toast('The host removed you from the table.');
    else if (code > 1000) toast('Disconnected from the table.');
    renderEmpty();
  });
  location.hash = 'play';
}

export async function leave(goLobby = true) {
  turnAlerts.report(null);
  const r = room;
  room = null; T = null; forget(); bridge.setTable(null);
  await voice.leave();
  closeModal();
  if (r) await r.leave(true).catch(() => {});
  renderEmpty();
  if (goLobby) location.hash = 'lobby';
}

export async function tryResume() {
  const r = await net.resume();
  if (r) await enter(r);
  return !!r;
}

function renderEmpty() {
  turnAlerts.report(null);
  $('#empty').hidden = false; $('#waiting').hidden = true; $('#game').classList.add('idle');
}

/* ------------------------------------------------------------------ voice */

/** The table's voice key while this player is seated at a game in progress. */
const voiceSeat = () => (T && !T.spectator && T.you !== null && T.status === 'playing' && !T.practice && T.seats.every(s => !s.bot) ? `table:${T.roomId}` : null);
let dock: AvDock | null = null;

async function syncVoice() {
  if (!T || T.spectator || T.you === null || T.practice) { if (voice.key.startsWith('table:')) await voice.leave(); renderMic(); return; }
  const key = `table:${T.roomId}`;
  if (T.status === 'playing' && voice.key !== key && voiceTried !== key && T.seats.every(s => !s.bot)) {
    voiceTried = key;
    await dock?.connect(false); // the MIC and CAM buttons try again
  }
  renderMic();
}

function renderMic() { dock?.render(); }

/* ------------------------------------------------------------------ render */

function render() {
  if (!T) return;
  $('#empty').hidden = true;
  $('#game').classList.remove('idle');
  renderWaiting();
  void syncVoice();
  const v = T.view;
  if (!v) return;
  if (!board) board = new Board3D($('#boardHost'), onTap);
  const key = T.matchId;
  if (key !== gameKey) {
    // New game: point the camera from my side, apply my board settings.
    gameKey = key; ui.sel = -1; ui.userFlip = false; lastBanner = '';
    board.setView({ flat: !app.settings.game.view3d, theme: app.settings.game.theme, coords: app.settings.game.coords });
  }
  board.setView({ flipped: (myColor() === 'b') !== ui.userFlip });
  applyLooks();
  $('#viewBtn').textContent = board.isFlat ? '3D' : '2D';
  $('#game').classList.toggle('spectate', !!T.spectator);
  if (!myTurn()) ui.sel = -1;
  const targets = ui.sel >= 0 && v.rules.hints ? v.legal.filter(m => m[0] === ui.sel).map(m => m[1]) : [];
  board.render({ board: v.board, moves: v.moves, sel: ui.sel, targets, check: v.check });
  renderPlayers(v);
  renderMoves(v);
  renderSide(v);
  renderBanner(v);
  tickClocks();
}

// Chess sets picked in the launcher Locker: each side's pieces in its player's set, the squares in mine.
function applyLooks() {
  if (!T || !board) return;
  wantLooks([...T.seats.filter(s => !s.bot).map(s => s.id), app.me?.id]);
  const set = (id: string | undefined) => gameLook(id)?.a as string[] | undefined;
  const w = set(T.seats[0] && !T.seats[0].bot ? T.seats[0].id : undefined), b = set(T.seats[1] && !T.seats[1].bot ? T.seats[1].id : undefined);
  const mine = set(T.spectator ? T.seats[0]?.id : app.me?.id);
  board.setLook({ white: w?.[0] ?? null, black: b?.[1] ?? null, squares: mine ? [mine[2], mine[3]] : null });
}
onLooksChange(() => applyLooks());

function capturedBy(v: GameView, c: Color): Piece[] {
  return v.moves.filter(m => m.color === c && m.captured).map(m => m.captured!).sort((a, b) => PIECE_VALUE[b[1] as PieceType] - PIECE_VALUE[a[1] as PieceType]);
}
function material(v: GameView, c: Color) {
  return v.board.reduce((n, p) => n + (p && p[1] !== 'K' ? (p[0] === c ? 1 : -1) * PIECE_VALUE[p[1] as PieceType] : 0), 0);
}

function renderPlayers(v: GameView) {
  const bottom: Color = (myColor() === 'b') !== ui.userFlip ? 'b' : 'w', top: Color = bottom === 'w' ? 'b' : 'w';
  for (const [sel, c] of [['#top', top], ['#bottom', bottom]] as const) {
    const i = c === 'w' ? 0 : 1, p = v.players[i], seat = T!.seats[i];
    const caps = capturedBy(v, c), adv = material(v, c);
    const me = T!.you === i;
    const thinking = p.bot && v.turn === c && v.phase.k === 'play';
    put(sel, `<span class="av ${c}">${p.bot ? '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="5" y="8" width="14" height="11" rx="3"/><path d="M12 4v4M9 13h.01M15 13h.01" stroke-linecap="round"/></svg>' : esc(initials(p.name))}</span>
      <span class="who"><b>${rankTag(p.bot ? null : seat?.id)}${esc(me ? `${p.name} (you)` : p.name)}</b><small>${NAME[c]}${p.bot ? ' · bot' : ''}${seat && !seat.connected ? ' · reconnecting…' : ''}${thinking ? ' <i class="dots"><i></i><i></i><i></i></i>' : ''}</small>
      <span class="caps">${caps.map(x => pieceSvg(x, 16)).join('')}${adv > 0 ? `<em>+${adv}</em>` : ''}</span></span>
      <span class="clock" data-c="${c}"></span>`);
  }
}

/** Clocks count down on the screen between server updates. */
function tickClocks() {
  const v = V();
  if (!v) return;
  for (const c of ['w', 'b'] as Color[]) {
    const el = document.querySelector<HTMLElement>(`.clock[data-c="${c}"]`);
    if (!el) continue;
    let ms = v.clock[c];
    if (ms < 0) { el.textContent = '∞'; el.className = 'clock off'; continue; }
    const run = v.running === c;
    if (run) ms = Math.max(0, ms - (Date.now() - receivedAt));
    const s = Math.ceil(ms / 1000);
    el.textContent = ms < 10_000 ? (ms / 1000).toFixed(1) : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    el.className = `clock${run ? ' run' : ''}${run && ms < 20_000 ? ' low' : ''}`;
  }
}

function renderMoves(v: GameView) {
  const rows: string[] = [];
  for (let i = 0; i < v.moves.length; i += 2) {
    const cur = (k: number) => (k === v.moves.length - 1 ? ' class="cur"' : '');
    rows.push(`<span class="mv"><i>${i / 2 + 1}.</i><b${cur(i)}>${esc(v.moves[i].san)}</b>${v.moves[i + 1] ? `<b${cur(i + 1)}>${esc(v.moves[i + 1].san)}</b>` : ''}</span>`);
  }
  put('#moves', rows.length ? rows.join('') : '<span class="note">White moves first. Tap a piece, then tap where it goes.</span>');
  const m = $('#moves');
  m.scrollLeft = m.scrollWidth; m.scrollTop = m.scrollHeight;
}

function statusText(v: GameView) {
  if (v.phase.k === 'over') return v.phase.text;
  const mine = myColor();
  if (!mine) return `${NAME[v.turn]} to move`;
  if (v.turn !== mine) return `Waiting for ${esc(v.players[v.turn === 'w' ? 0 : 1].name)}`;
  return v.check >= 0 ? 'Check! Get your king to safety' : 'Your move';
}

function renderSide(v: GameView) {
  put('#status', statusText(v));
  $('#status').classList.toggle('go', myTurn());
  turnAlerts.report(playing() && v.phase.k !== 'over' ? { key: v.moves.length, isMe: myTurn(), name: v.players[v.turn === 'w' ? 0 : 1]?.name } : null);
  const mine = myColor(), opp: Color | null = mine ? (mine === 'w' ? 'b' : 'w') : null;
  const offers: string[] = [];
  if (playing() && mine) {
    if (v.drawOffer === opp) offers.push(`<div class="offer"><b>${esc(v.players[opp === 'w' ? 0 : 1].name)} offers a draw</b><div class="row"><button class="pri" data-act="acceptDraw">Accept draw</button><button data-act="declineDraw">Decline</button></div></div>`);
    if (v.takeback === opp) offers.push(`<div class="offer"><b>${esc(v.players[opp === 'w' ? 0 : 1].name)} wants to take back a move</b><div class="row"><button class="pri" data-act="acceptTakeback">Allow</button><button data-act="declineTakeback">No</button></div></div>`);
    if (v.drawOffer === mine) offers.push('<div class="offer note">You offered a draw. Waiting for an answer.</div>');
    if (v.takeback === mine) offers.push('<div class="offer note">You asked to take back your move.</div>');
  }
  put('#offers', offers.join(''));
  const host = T!.seats[T!.you ?? -1]?.host;
  const b: string[] = [];
  if (playing() && mine) {
    if (v.claim) b.push(`<button class="gold" data-act="claimDraw">Claim draw (${v.claim === 'threefold' ? 'threefold' : '50 moves'})</button>`);
    if (v.rules.takebacks) b.push(`<button data-act="takeback" ${v.moves.some(m => m.color === mine) ? '' : 'disabled'}>Take back</button>`);
    if (v.rules.drawOffers) b.push(`<button data-act="offerDraw" ${v.drawOffer ? 'disabled' : ''}>Offer draw</button>`);
    b.push('<button data-act="resign">Resign</button>');
  } else if (v.phase.k === 'over') {
    if (host) b.push('<button class="pri" data-act="rematch">Rematch</button>');
    b.push('<button data-act="result">Result</button>');
  }
  b.push('<button data-act="leave">Leave table</button>');
  put('#actions', b.join(''));
}

/** Big animated word over the board for check, checkmate and other endings. */
function renderBanner(v: GameView) {
  let word = '';
  if (v.phase.k === 'over') word = ({ checkmate: 'Checkmate', stalemate: 'Stalemate', timeout: 'Time!', resign: 'Resigned', abandon: 'Game over' } as Record<string, string>)[v.phase.reason] ?? 'Draw';
  else if (v.check >= 0) word = 'Check';
  const key = `${word}:${v.moves.length}`;
  if (!word || key === lastBanner) return;
  lastBanner = key;
  const el = $('#banner');
  el.textContent = word;
  el.className = word === 'Check' ? 'show check' : 'show end';
  setTimeout(() => { if (el.textContent === word) el.className = ''; }, word === 'Check' ? 1300 : 2600);
}

function renderChat() {
  const f = $('#gchat');
  f.innerHTML = chat.map(m => m.sys ? `<div class="sys">${esc(m.text)}</div>` : voice.blocked.has(m.id) ? '<div class="sys">Message from a blocked player hidden.</div>' : `<div><b>${esc(m.name)}${m.spectator ? ' (watching)' : ''}</b> ${esc(m.text)}</div>`).join('');
  f.scrollTop = f.scrollHeight;
}

/** Tell the launcher which table you sit at, so friends you invite land here and show up in the waiting room. */
function reportTable() {
  const t = T;
  if (!t || t.spectator || t.you === null) { bridge.setTable(null); return; }
  const people = t.seats.filter(s => !s.bot).length;
  bridge.setTable({ id: t.roomId, name: t.settings.name, status: t.status === 'waiting' ? 'waiting' : 'playing', openSeats: Math.max(0, t.settings.players - people) });
}

function renderWaiting() {
  const t = T!;
  reportTable();
  const w = $('#waiting');
  w.hidden = t.status !== 'waiting';
  if (w.hidden) return;
  const invited = bridge.invited(t.roomId, t.seats.map(s => s.id)).filter(i => i.status !== 'declined').length;
  const host = t.seats[t.you ?? -1]?.host;
  $('#wTitle').textContent = `${t.settings.name}: waiting for an opponent`;
  put('#wSeats', t.seats.map((s, i) => `<div class="seatrow"><span class="lb-who"><span class="dot ${s.connected ? '' : 'off'}"></span>${s.bot ? '' : bridge.avatarImg(s.id, s.name) + rankTag(s.id)}${esc(s.name)}${s.host ? ' <span class="tag">host</span>' : ''}</span>${host && s.bot ? `<button class="pm" data-rm="${i}">Remove</button>` : ''}</div>`).join('') +
    bridge.invitedHtml(t.roomId, t.seats.map(s => s.id)) +
    (t.seats.length + invited < 2 ? '<div class="seatrow note">Open seat: a family member can join from the lobby</div>' : ''));
  $('#wRules').innerHTML = t.summary.map(x => `<li>${esc(x)}</li>`).join('');
  $('#wHost').hidden = !host;
  put('#wInvite', t.spectator ? '' : bridge.inviteButtonHtml('Invite friends'));
  ($('#wBot') as HTMLButtonElement).disabled = t.seats.length >= 2;
  ($('#wLevel') as HTMLSelectElement).disabled = t.seats.length >= 2;
  ($('#wStart') as HTMLButtonElement).disabled = t.seats.length < 2;
  $('#wNote').textContent = host ? (t.seats.length < 2 ? 'Wait for someone to join, or add a bot and start.' : 'Ready. Start whenever you like.') : t.spectator ? 'You will watch once the host starts.' : 'Waiting for the host to start the game.';
  const lad = t.ladder ? PRESETS[t.ladder as keyof typeof PRESETS]?.label : null;
  $('#wRank').textContent = lad ? `Ranked on the ${lad} ladder (${clockLabel(t.settings)}). Playing a bot here counts as a casual result.` : 'Casual game: ranks do not change.';
}

/* ------------------------------------------------------------------ results */

function showResult(update = false) {
  const v = V();
  if (!result || !T || !v || v.phase.k !== 'over') return;
  if (resultShown === result.matchId && !update) return;
  resultShown = result.matchId;
  const mine = myColor(), w = v.phase.winner;
  const title = T.spectator || !mine ? (w ? `${NAME[w]} wins` : 'Draw') : w === mine ? 'Victory!' : w ? 'Defeat' : 'Draw';
  const r = ratings?.ratings?.find((x: any) => x.playerId === app.me?.id);
  const d = rankDelta(r);
  const humans = result.seats.filter((x: any) => !x.bot).length;
  const note = T.spectator ? 'You watched this game, so your record does not change.'
    : result.ranked && humans >= 2 ? (d === null ? 'Sending the result to your launcher…' : `Your ${PRESETS[result.ladder as keyof typeof PRESETS]?.label ?? ''} rating: ${r.before} → ${r.after} (${d >= 0 ? '+' : ''}${d}).`)
      : humans < 2 ? 'Bot games are saved as a win, loss or draw. Ranks never change.' : 'Casual game: saved to your record, ranks do not change.';
  const host = T.seats[T.you ?? -1]?.host;
  void ask(title, `<p><b>${esc(v.phase.text)}</b></p><p class="note">${v.moves.length ? `${Math.ceil(v.moves.length / 2)} moves.` : ''} ${esc(note)}</p>
    <div class="row">${host ? '<button class="pri" data-v="again">Rematch</button>' : ''}<button data-v="ranks">See rankings</button><button data-v="lobby">Back to lobby</button><button data-v="stay">Look at the board</button></div>`)
    .then(x => { if (x === 'again') room?.send('rematch'); else if (x === 'ranks') location.hash = 'ranks'; else if (x === 'lobby') void leave(); });
}

/* ------------------------------------------------------------------ input */

function act(a: object) { room?.send('act', a); }

async function onTap(sq: number) {
  const v = V();
  if (!v || !myTurn()) return;
  const mine = myColor()!;
  if (ui.sel >= 0) {
    const cands = v.legal.filter(m => m[0] === ui.sel && m[1] === sq);
    if (cands.length) {
      let promo: Promo | undefined;
      if (cands.length > 1) {
        const pick = await ask('Promote your pawn', `<p class="note">Pick any piece. A queen is usual, but a knight can give check on the spot.</p><div class="promo">${(['Q', 'R', 'B', 'N'] as Promo[]).map(t => `<button data-v="${t}">${pieceSvg(mine + t, 44)}<span>${({ Q: 'Queen', R: 'Rook', B: 'Bishop', N: 'Knight' })[t]}</span></button>`).join('')}</div><div class="row"><button data-v="x">Cancel</button></div>`);
        if (!['Q', 'R', 'B', 'N'].includes(pick)) { ui.sel = -1; render(); return; }
        promo = pick as Promo;
      }
      act({ t: 'move', from: ui.sel, to: sq, promo });
      ui.sel = -1;
      return;
    }
  }
  const p = v.board[sq];
  if (p && p[0] === mine) ui.sel = sq === ui.sel ? -1 : sq;
  else {
    if (ui.sel >= 0 && !v.rules.hints) toast('That move is not legal.', 1500);
    ui.sel = -1;
  }
  render();
}

export function initTable() {
  dock = new AvDock({
    game: 'chess', strip: true, toast,
    seat: voiceSeat,
    join: async () => { const k = voiceSeat(); if (k) await voice.join(k, { mic: false, cam: true }); },
    corner: 'tr', foldOnPhone: true, offset: { x: 8, y: 104, px: 8, py: 72, lx: 8, ly: 96 },
  });
  bridge.onChange(() => { if (T && T.status === 'waiting') renderWaiting(); });
  $('#actions').addEventListener('click', async e => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-act]');
    if (!b || b.disabled) return;
    const a = b.dataset.act!;
    if (a === 'resign') {
      if ((await ask('Resign the game?', '<p>Your opponent wins. In a ranked game this counts as a loss.</p><div class="row"><button class="pri" data-v="go">Resign</button><button data-v="x">Keep playing</button></div>')) === 'go') act({ t: 'resign' });
    } else if (a === 'rematch') room?.send('rematch');
    else if (a === 'result') showResult(true);
    else if (a === 'leave') {
      if (playing() && !T?.spectator && (await ask('Leave the game?', '<p>Leaving a game in progress counts as resigning.</p><div class="row"><button class="pri" data-v="go">Leave</button><button data-v="x">Stay</button></div>')) !== 'go') return;
      void leave();
    } else act({ t: a });
  });
  $('#offers').addEventListener('click', e => { const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-act]'); if (b) act({ t: b.dataset.act }); });
  $('#flipBtn').addEventListener('click', () => { ui.userFlip = !ui.userFlip; render(); });
  $('#viewBtn').addEventListener('click', () => { if (!board) return; board.setView({ flat: !board.isFlat }); render(); });
  $('#gsay').addEventListener('submit', e => { e.preventDefault(); const i = $<HTMLInputElement>('#gmsg'); if (i.value.trim()) room?.send('chat', { text: i.value }); i.value = ''; });
  $('#gemo').addEventListener('click', e => { const b = e.target as HTMLElement; if (b.tagName === 'BUTTON') room?.send('chat', { text: b.textContent }); });
  $('#wLeave').addEventListener('click', () => void leave());
  $('#wStart').addEventListener('click', () => room?.send('start'));
  $('#wBot').addEventListener('click', () => room?.send('addBot', { level: +$<HTMLSelectElement>('#wLevel').value }));
  $<HTMLSelectElement>('#wLevel').innerHTML = ['Easy', 'Normal', 'Hard', 'Expert'].map((n, i) => `<option value="${i}" ${i === 1 ? 'selected' : ''}>${n} bot</option>`).join('');
  $('#wSeats').addEventListener('click', e => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-rm]'); if (b) room?.send('removeSeat', { seat: +b.dataset.rm! }); });
  setInterval(tickClocks, 100);
  voice.onChange(renderMic);
  renderEmpty();
}
