import type { Room } from 'colyseus.js';
import { BOT_ELO, BOT_LEVELS, LADDERS, PRESETS, type BotLevel, type LadderId } from '@kingfall/rules';
import { loadStats, type Stats } from './launcher.js';
import { net, type ChatLine, type RoomListing } from './net.js';
import { enter, inTable } from './table.js';
import { app } from './state.js';
import { $, ask, esc, initials, toast } from './ui.js';
import { voice } from './voice.js';
import { bridge } from './launcher-bridge.js';
import { rankTag } from './rank-badge.js';

let lobby: Room | null = null;
let rooms: RoomListing[] = [];
let chat: ChatLine[] = [];
let retry = 0;
let QM: LadderId = 'rapid';
let LV: BotLevel = 1;
let stats: Stats | null = null;

const BOT_TEXT: Record<BotLevel, string> = { 0: 'Plays loose, grabs pieces', 1: 'Sees one move ahead', 2: 'Looks two moves deep', 3: 'Calculates every capture' };
export const ladderLabel = (l: string | null) => (l && l in PRESETS ? PRESETS[l as LadderId].label : null);

export async function connectLobby() {
  if (lobby) return;
  try {
    lobby = await net.joinLobby();
    retry = 0;
    $('#lobbyState').textContent = 'Everyone signed in through the launcher shows up here.';
  } catch (e: any) {
    $('#lobbyState').textContent = `Can't reach the game server (${e.message ?? e}). Retrying…`;
    setTimeout(connectLobby, Math.min(30000, 2000 * 2 ** retry++));
    return;
  }
  lobby.onMessage('rooms', (rs: RoomListing[]) => { rooms = rs; renderRooms(); });
  lobby.onMessage('+', ([id, r]: [string, RoomListing]) => { const i = rooms.findIndex(x => x.roomId === id); if (i >= 0) rooms[i] = r; else rooms.push(r); renderRooms(); });
  lobby.onMessage('-', (id: string) => { rooms = rooms.filter(r => r.roomId !== id); renderRooms(); });
  lobby.onMessage('chat', (l: ChatLine) => { chat.push(l); chat = chat.slice(-200); renderChat(); });
  lobby.onMessage('chatHistory', (ls: ChatLine[]) => { chat = ls; renderChat(); });
  lobby.onMessage('online', (ps: { id: string; name: string }[]) => { $('#online').textContent = `${ps.length} online: ${ps.map(p => p.name).join(', ')}`; });
  lobby.onMessage('me', () => {});
  // Opened from a friend's invite: go straight to their table.
  const invitedTo = bridge.takeJoin();
  if (invitedTo) void joinRoom(net.joinTable(invitedTo));
  lobby.onLeave(() => { lobby = null; $('#lobbyState').textContent = 'Lost connection to the lobby. Reconnecting…'; setTimeout(connectLobby, 2000); });
}

function renderRooms() {
  const open = rooms.filter(r => r.metadata?.status === 'waiting' && !r.metadata.practice);
  const live = rooms.filter(r => r.metadata?.status === 'playing');
  const tag = (m: any) => (m.ranked ? `<span class="tag rk">Ranked · ${esc(ladderLabel(m.ladder))}</span>` : m.practice ? '<span class="tag">Practice</span>' : '<span class="tag">Casual</span>');
  $('#openTables').innerHTML = open.length ? open.map(r => {
    const m = r.metadata, people = m.seated.filter((s: any) => !s.bot).length;
    return `<div class="tbl"><div><b>${esc(m.name)}</b>${tag(m)}<small>${esc(m.clock)} · host ${esc(m.host)} · ${people} of 2 seated</small></div><div class="row"><button data-rules="${r.roomId}">Rules</button><button class="pri" data-join="${r.roomId}" ${m.seated.length >= 2 ? 'disabled' : ''}>Join</button></div></div>`;
  }).join('') : '<p class="note" style="margin:0">No open tables right now. Find a ranked match or create a table.</p>';
  $('#liveTables').innerHTML = live.length ? live.map(r => {
    const m = r.metadata;
    return `<div class="tbl"><div><span class="live"></span><b>${m.seated.map((s: any) => esc(s.name)).join(' vs ')}</b>${tag(m)}<small>${esc(m.clock)} · move ${m.moves}</small></div><button data-watch="${r.roomId}">Watch</button></div>`;
  }).join('') : '<p class="note" style="margin:0">No games in progress.</p>';
}

function renderChat() {
  const f = $('#lchat');
  f.innerHTML = chat.map(m => voice.blocked.has(m.id) ? '<div class="sys">Message from a blocked player hidden.</div>' : `<div><b>${esc(m.name)}</b> ${esc(m.text)}</div>`).join('');
  f.scrollTop = f.scrollHeight;
}

function renderVoice() {
  const inLobby = voice.key === 'lobby';
  $('#vjoin').textContent = inLobby ? 'Leave voice' : 'Join voice';
  $('#lptt').hidden = !inLobby;
  $('#vc').innerHTML = inLobby ? voice.people.map(p => {
    const talking = voice.isTalking(p.id, p.id === app.me?.id);
    return `<div class="av"><i class="${talking ? 'talk' : ''}">${esc(initials(p.name))}</i>${esc(p.name)}</div>`;
  }).join('') : '<p class="note" style="margin:0">Not in voice.</p>';
}

export async function joinRoom(p: Promise<Room>) {
  if (inTable()) {
    const ok = await ask('Leave your current table?', '<p>You are already at a table. Joining another one leaves it (a game in progress counts as resigned).</p><div class="row"><button class="pri" data-v="go">Leave and join</button><button data-v="x">Stay</button></div>');
    if (ok !== 'go') return;
  }
  try {
    if (voice.key === 'lobby') await voice.leave();
    await enter(await p);
  } catch (e: any) { toast(e.message ?? 'Could not join that table'); }
}

function renderLadders() {
  $('#qmLadders').innerHTML = LADDERS.map(l => `<button type="button" role="radio" aria-checked="${l === QM}" class="${l === QM ? 'on' : ''}" data-qm="${l}"><b>${PRESETS[l].label}</b><small>${PRESETS[l].rules.minutes} + ${PRESETS[l].rules.increment}</small></button>`).join('');
  const r = stats?.ladders[QM];
  const rating = r?.rating ?? 1200;
  $('#rkMe').innerHTML = `${rankTag(app.me?.id, '2.4em') || '<span class="rook" aria-hidden="true"></span>'}<span><b>${stats ? `Your ${PRESETS[QM].label} rating: ${rating}` : `${PRESETS[QM].label}: ${PRESETS[QM].blurb}`}</b><small>${stats ? `${r ? `${r.wins} W · ${r.losses} L` : 'no ranked games yet'}` : 'Ratings load from your launcher.'}</small></span>`;
  $('#quick').textContent = `Find a ${PRESETS[QM].label} opponent`;
}

function renderLevels() {
  $('#botLevels').innerHTML = ([0, 1, 2, 3] as BotLevel[]).map(l => `<button type="button" role="radio" aria-checked="${l === LV}" class="${l === LV ? 'on' : ''}" data-lv="${l}"><b>${BOT_LEVELS[l]} <small>~${BOT_ELO[l]}</small></b><small>${BOT_TEXT[l]}</small></button>`).join('');
  $('#practice').textContent = `Play the ${BOT_LEVELS[LV]} bot`;
}

/** Ratings on each ladder, from the launcher. */
export async function renderRatings() {
  try { stats = await loadStats(); } catch { stats = null; }
  renderLadders();
}

export function initLobby() {
  renderLadders();
  renderLevels();
  $('#qmLadders').addEventListener('click', e => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-qm]'); if (b) { QM = b.dataset.qm as LadderId; renderLadders(); } });
  $('#botLevels').addEventListener('click', e => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-lv]'); if (b) { LV = +b.dataset.lv! as BotLevel; renderLevels(); } });
  $('#quick').addEventListener('click', () => void joinRoom(net.quickMatch(QM, rooms)));
  $('#practice').addEventListener('click', () => {
    const [minutes, increment] = $<HTMLSelectElement>('#pClock').value.split('/').map(Number);
    const learn = $<HTMLInputElement>('#pLearn').checked;
    const hostColor = $<HTMLSelectElement>('#pColor').value as 'w' | 'b' | 'r';
    void joinRoom(net.practice({ name: `Practice vs ${BOT_LEVELS[LV]} bot`, minutes, increment, hostColor, takebacks: learn, hints: learn, drawOffers: true, ranked: false }, LV));
  });
  void renderRatings();
  $('#lobby').addEventListener('click', e => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-join],[data-watch],[data-rules]');
    if (!b) return;
    if (b.dataset.join) void joinRoom(net.joinTable(b.dataset.join));
    else if (b.dataset.watch) void joinRoom(net.joinTable(b.dataset.watch, true));
    else {
      const r = rooms.find(x => x.roomId === b.dataset.rules);
      if (r) void ask(`Rules for ${esc(r.metadata.name)}`, `<ul>${r.metadata.summary.map((x: string) => `<li>${esc(x)}</li>`).join('')}</ul><div class="row"><button class="pri" data-v="join">Join</button><button data-v="x">Close</button></div>`)
        .then(v => { if (v === 'join') void joinRoom(net.joinTable(r.roomId)); });
    }
  });
  $('#lsay').addEventListener('submit', e => { e.preventDefault(); const i = $<HTMLInputElement>('#lmsg'); if (i.value.trim()) lobby?.send('chat', { text: i.value }); i.value = ''; });
  $('#vjoin').addEventListener('click', async () => {
    try {
      if (voice.key === 'lobby') await voice.leave();
      else if (inTable()) toast('You are at a table. Table voice starts with the game.');
      else await voice.join('lobby', { mic: false });
    } catch (e: any) { $('#vnote').textContent = e.message; }
    renderVoice();
  });
  const ptt = (on: boolean) => { if (voice.key !== 'lobby') return; $('#lptt').classList.toggle('hold', on); void voice.setMic(on); };
  (['pointerdown', 'pointerup', 'pointerleave'] as const).forEach(ev => $('#lptt').addEventListener(ev, () => ptt(ev === 'pointerdown')));
  voice.onChange(renderVoice);
  renderVoice();
  renderRooms();
}
