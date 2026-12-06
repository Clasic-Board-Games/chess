import { LADDERS, PRESETS, ladderFor, rulesSummary, sanitizeTable, type TableSettings } from '@kingfall/rules';
import { joinRoom } from './lobby.js';
import { net } from './net.js';
import { $, esc } from './ui.js';

let S: TableSettings = sanitizeTable({ ...PRESETS.rapid.rules, name: '' });
let wantRanked = true;
const CLOCKS: [number, number, string][] = [[3, 2, 'Blitz 3 + 2'], [10, 5, 'Rapid 10 + 5'], [30, 20, 'Classical 30 + 20'], [1, 0, 'Bullet 1 + 0'], [5, 0, '5 + 0'], [15, 10, '15 + 10'], [0, 0, 'No clock']];

function set(patch: Partial<TableSettings>) { S = sanitizeTable({ ...S, ...patch }); render(); }

function render() {
  const f: string[] = [];
  const cur = `${S.minutes}/${S.increment}`;
  const known = CLOCKS.some(c => `${c[0]}/${c[1]}` === cur);
  f.push(`<div class="field"><span>Clock</span><div class="seg wrap" id="clockSeg">${CLOCKS.map(c => `<button type="button" data-clock="${c[0]}/${c[1]}" class="${`${c[0]}/${c[1]}` === cur ? 'on' : ''}">${c[2]}</button>`).join('')}<button type="button" data-clock="custom" class="${known ? '' : 'on'}">Custom</button></div></div>`);
  if (!known || S.minutes === 7) f.push(`<div class="row"><label class="field"><span>Minutes each</span><input type="number" data-k="minutes" min="0" max="90" value="${S.minutes}"></label><label class="field"><span>Seconds added per move</span><input type="number" data-k="increment" min="0" max="60" value="${S.increment}"></label></div>`);
  f.push(`<label class="field"><span>You play</span><select data-k="hostColor"><option value="r" ${S.hostColor === 'r' ? 'selected' : ''}>Random</option><option value="w" ${S.hostColor === 'w' ? 'selected' : ''}>White</option><option value="b" ${S.hostColor === 'b' ? 'selected' : ''}>Black</option></select></label>`);
  f.push(`<label class="chk"><input type="checkbox" data-k="drawOffers" ${S.drawOffers ? 'checked' : ''}> Allow draw offers</label>`);
  f.push(`<label class="chk"><input type="checkbox" data-k="takebacks" ${S.takebacks ? 'checked' : ''}> Allow takebacks (the other player must agree)</label>`);
  f.push(`<label class="chk"><input type="checkbox" data-k="hints" ${S.hints ? 'checked' : ''}> Show legal moves (good for learning)</label>`);
  f.push(`<label class="field"><span>Table name</span><input data-k="name" maxlength="40" value="${esc(S.name)}" placeholder="Chess table"></label>`);
  f.push(`<label class="chk"><input type="checkbox" id="setRanked" ${wantRanked ? 'checked' : ''}> Ranked (only with a standard clock: ${LADDERS.map(l => `${PRESETS[l].label} ${PRESETS[l].rules.minutes}+${PRESETS[l].rules.increment}`).join(', ')}, and no takebacks or hints)</label>`);
  $('#form').innerHTML = f.join('');
  const lad = ladderFor(S), ranked = wantRanked && !!lad;
  $('#sumStatus').innerHTML = ranked ? `<span class="tag rk">Ranked · ${esc(PRESETS[lad!].label)} ladder</span>` : `<span class="tag">Casual</span> <span class="note">${wantRanked && !lad ? 'These settings play casual. ' : ''}Wins count, ratings don't move.</span>`;
  $('#sumList').innerHTML = rulesSummary(S).map(x => `<li>${esc(x)}</li>`).join('');
}

export function renderPresets() { render(); }

export function initSetup() {
  $('#form').addEventListener('click', e => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-clock]');
    if (!b) return;
    if (b.dataset.clock === 'custom') return set({ minutes: 7, increment: 3 });
    const [minutes, increment] = b.dataset.clock!.split('/').map(Number);
    set({ minutes, increment });
  });
  $('#form').addEventListener('change', e => {
    const t = e.target as HTMLInputElement;
    if (t.id === 'setRanked') { wantRanked = t.checked; return render(); }
    const k = t.dataset.k as keyof TableSettings | undefined;
    if (!k) return;
    if (t.type === 'checkbox') return set({ [k]: t.checked } as any);
    if (k === 'name' || k === 'hostColor') return set({ [k]: t.value } as any);
    set({ [k]: +t.value } as any);
  });
  $('#create').addEventListener('click', () => {
    const settings = { ...S, name: S.name || 'Chess table', ranked: wantRanked && !!ladderFor(S) };
    void joinRoom(net.createTable(settings, 1));
  });
  render();
}
