import { LADDERS, PRESETS, TITLES, titleFor } from '@kingfall/rules';
import { loadBoard, loadStats } from './launcher.js';
import { app } from './state.js';
import { $, esc } from './ui.js';

let LAD = 'rapid';
const label = (l: string) => (l === 'overall' ? 'Family overall' : PRESETS[l as keyof typeof PRESETS]?.label ?? l);

export async function renderRanks() {
  $('#ladTabs').innerHTML = [...LADDERS, 'overall'].map(l => `<button data-l="${l}" class="${l === LAD ? 'on' : ''}">${esc(label(l))}</button>`).join('');
  $('#lb').innerHTML = '<tr><td class="note">Loading…</td></tr>';
  try {
    const [rows, st] = await Promise.all([loadBoard(LAD), loadStats()]);
    const mine = LAD === 'overall' ? st.overall : st.ladders[LAD];
    const rating = mine?.rating ?? 1200, rank = rows.findIndex(r => r.playerId === app.me?.id) + 1;
    const ti = TITLES.findIndex(t => t.name === titleFor(rating)), next = TITLES[ti + 1];
    const pct = Math.max(4, Math.min(100, Math.round(((rating - 900) / (1900 - 900)) * 100)));
    $('#profile').innerHTML = `<h3>${esc(app.me?.name ?? '')}</h3><div class="row" style="gap:20px"><div class="big">${rating}</div><div class="note">${esc(label(LAD))} rating${rank ? ` · #${rank} in the family` : ''}<br>${mine ? `${mine.wins} wins, ${mine.losses} losses` : 'No ranked games yet'}</div></div>
      <div class="titles">${TITLES.map((t, i) => `<span class="${i === ti ? 'on' : ''}">${t.name}</span>`).join('')}</div><div class="bar"><i style="width:${pct}%"></i></div>
      <p class="note" style="margin:0">${esc(titleFor(rating))} rank. ${next ? `${next.min - rating} points to ${next.name}.` : 'Top rank.'}</p>
      <div class="stats"><div><span>Casual record</span><b>${st.casual.wins}–${st.casual.losses}</b></div><div><span>Ranked games</span><b>${mine?.games ?? 0}</b></div></div>`;
    $('#lb').innerHTML = '<tr><th>#</th><th>Player</th><th>Rank</th><th class="num">Rating</th><th class="num">W</th><th class="num">L</th></tr>' + (rows.length ? rows.map((r, i) =>
      `<tr class="${r.playerId === app.me?.id ? 'me' : ''}"><td>${i + 1}</td><td>${esc(r.displayName)}</td><td>${titleFor(r.rating)}</td><td class="num">${r.rating}</td><td class="num">${r.wins}</td><td class="num">${r.losses}</td></tr>`).join('') : '<tr><td colspan="6" class="note">No ranked games on this ladder yet. Ratings need two people at a ranked table.</td></tr>');
    $('#recent').innerHTML = '<tr><th>When</th><th>Ladder</th><th>Result</th><th class="num">Rating</th></tr>' + (st.recent.length ? st.recent.map(g =>
      `<tr><td>${esc(new Date(g.at).toLocaleDateString())}</td><td>${g.ladder ? esc(label(g.ladder)) : 'Casual'}</td><td>${g.cash === 1 ? 'Win' : g.cash === 0.5 ? 'Draw' : 'Loss'}</td><td class="num ${g.delta === null ? '' : g.delta >= 0 ? 'pos' : 'neg'}">${g.delta === null ? '–' : (g.delta >= 0 ? '+' : '') + g.delta}</td></tr>`).join('') : '<tr><td colspan="4" class="note">No games yet.</td></tr>');
    $('#lbNote').textContent = 'Each clock speed has its own ladder: Pawn, Knight, Bishop, Rook, Queen, King. Ratings are kept by your game launcher; new players start at 1200.';
  } catch {
    $('#profile').innerHTML = `<h3>${esc(app.me?.name ?? '')}</h3><p class="note">Could not load rankings from the launcher.</p>`;
    $('#lb').innerHTML = '';
    $('#recent').innerHTML = '';
  }
}

export function initRanks() {
  $('#ladTabs').addEventListener('click', e => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-l]'); if (b) { LAD = b.dataset.l!; void renderRanks(); } });
}
