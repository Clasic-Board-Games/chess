import { LADDERS, PRESETS, titleFor } from '@kingfall/rules';
import { DEV, KIND_LABEL } from './device.js';
import { av } from './launcher-av.js';
import { loadStats } from './launcher.js';
import { app, layout, setSetting } from './state.js';
import type { Theme } from './launcher.js';

const THEMES: [Theme, string, string, string][] = [['walnut', 'Walnut', '#ecd9b6', '#9a6a45'], ['marble', 'Marble', '#ebe8e2', '#8b95a1'], ['night', 'Night', '#4a5263', '#20252e']];
import { $, esc, initials } from './ui.js';

export function fillProfile() {
  const g = app.settings.game;
  $('#pName').textContent = app.me?.name ?? '';
  $('#pAv').textContent = initials(app.me?.name ?? '?');
  $('#pAv').style.background = '#ff5a36';
  $('#themeSeg').innerHTML = THEMES.map(([k, n, a, b]) => `<button class="theme ${k === g.theme ? 'on' : ''}" data-theme="${k}" aria-pressed="${k === g.theme}"><i style="background:conic-gradient(${b} 0 25%, ${a} 0 50%, ${b} 0 75%, ${a} 0)"></i>${n}</button>`).join('');
  $<HTMLInputElement>('#opt3d').checked = g.view3d;
  $<HTMLInputElement>('#optCoords').checked = g.coords;
  $<HTMLSelectElement>('#selLay').value = g.layout;
  $('#devInfo').innerHTML = `<span>This device: <b>${KIND_LABEL[DEV.kind]}</b>, ${DEV.input}</span><span>Layout in use: <b>${KIND_LABEL[layout() as keyof typeof KIND_LABEL] ?? layout()}</b></span>`;
}

export async function enterProfile() {
  fillProfile();
  try {
    const st = await loadStats();
    const cell = (l: string, x?: { rating: number; wins: number; losses: number } | null) => `<div><span>${l}</span><b>${x ? x.rating : 1200}</b><span>${titleFor(x?.rating ?? 1200)} · ${x ? `${x.wins} W · ${x.losses} L` : 'no games yet'}</span></div>`;
    $('#pStats').innerHTML = LADDERS.map(k => cell(PRESETS[k].label, st.ladders[k])).join('') + cell('Family overall', st.overall);
  } catch { $('#pStats').innerHTML = '<p class="note" style="margin:0">Stats load from your launcher.</p>'; }
}

export function leaveProfile() { /* nothing running */ }

export function initProfile(onDisplay: () => void) {
  av.showSummary($('#avSum'));
  $('#avOpen').addEventListener('click', () => av.open());
  $('#themeSeg').addEventListener('click', e => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-theme]'); if (b) { setSetting('game', 'theme', b.dataset.theme); fillProfile(); } });
  $('#opt3d').addEventListener('change', e => setSetting('game', 'view3d', (e.target as HTMLInputElement).checked));
  $('#optCoords').addEventListener('change', e => setSetting('game', 'coords', (e.target as HTMLInputElement).checked));
  $('#selLay').addEventListener('change', e => { setSetting('game', 'layout', (e.target as HTMLSelectElement).value); onDisplay(); fillProfile(); });
  document.addEventListener('settings-saved', e => { $('#saveState').textContent = (e as CustomEvent).detail ? 'Saved to your launcher account.' : 'Could not save to the launcher. Changes apply on this device for now.'; });
}
