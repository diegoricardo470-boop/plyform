// Plyform — Undo / redo, parameters, per-slice adjustments and recalculation.
// Copyright (C) 2026 Diego Navarro. Licensed under the GNU GPL v3 or later (see LICENSE and NOTICE).

import { $, MATERIALS, P, S, SHEETS, TECHS, isPrint, isWaffle } from './core.js';
import { NF, tr, trW } from './i18n.js';
import { computeSlices } from './slicer.js';
import { nest } from './nest.js';
import { applyMaterialLook, build3D, updateGizmo, updateHint } from './viewer.js';
import { renderDiag, renderInspector, renderList, renderSheets, renderStats, select } from './panels.js';
import { prepareModel, renderStages } from './main.js';

// ---------- History (undo / redo) ----------
const H = {undo:[], redo:[], key:null, t:0};
const snap = () => JSON.stringify({P, ov:S.ov});
function mutate(label, fn, key){
  const now = performance.now();
  if (key && key===H.key && now-H.t < 1500 && H.undo.length) H.undo[H.undo.length-1].label = label;
  else { H.undo.push({s:snap(), label}); if (H.undo.length>100) H.undo.shift(); }
  H.key = key||null; H.t = now; H.redo.length = 0;
  fn(); schedule(); renderHistory();
}
function restore(s){
  const o = JSON.parse(s), sizeCh = o.P.size!==P.size, axisCh = o.P.axis!==P.axis || o.P.tech!==P.tech;
  Object.assign(P, o.P); S.ov = o.ov;
  if (sizeCh) prepareModel();
  if (sizeCh || axisCh) S.fitCam = true;
  syncInputs(); schedule();
}
function undo(){ const e=H.undo.pop(); if (!e) return; H.redo.push({s:snap(), label:e.label}); H.key=null; restore(e.s); renderHistory(); }
function redo(){ const e=H.redo.pop(); if (!e) return; H.undo.push({s:snap(), label:e.label}); H.key=null; restore(e.s); renderHistory(); }
function renderHistory(){
  const u=H.undo[H.undo.length-1], r=H.redo[H.redo.length-1];
  $('btnUndo').disabled = !u; $('btnRedo').disabled = !r;
  $('btnUndo').title = (u ? tr('undo_what',{w:trW(u.label)}) : tr('undo')+' — '+tr('nothing')) + '  (Ctrl+Z)';
  $('btnRedo').title = (r ? tr('redo_what',{w:trW(r.label)}) : tr('redo')+' — '+tr('nothing_r')) + '  (Ctrl+Shift+Z)';
  $('btnUndo').setAttribute('aria-label', $('btnUndo').title); $('btnRedo').setAttribute('aria-label', $('btnRedo').title);
}
$('btnUndo').onclick = undo; $('btnRedo').onclick = redo;

// ---------- Global parameters ----------
const labelKey = k => ({sheetW:'sheet_wh', sheetH:'sheet_wh', gapMode:'gm_title'})[k] || k;
function bindInputs(){
  document.querySelectorAll('[data-p]').forEach(el=>{
    const k = el.dataset.p, isNum = el.type==='number' || el.type==='range';
    el.addEventListener(el.tagName==='SELECT'||el.type==='checkbox'||el.type==='radio' ? 'change' : 'input', ()=>{
      if (el.type==='radio' && !el.checked) return;
      const v = el.type==='checkbox' ? el.checked : isNum ? parseFloat(el.value) : el.value;
      if (isNum && !isFinite(v)) return;          // partially typed number
      mutate(['h_param',{pk:labelKey(k)}], ()=>{ P[k]=v; if (k==='size'){ prepareModel(); S.fitCam = true; } }, 'p:'+k);
      document.querySelectorAll(`[data-p="${k}"]`).forEach(o=>{ if (o!==el && o.type!=='radio' && o.type!=='checkbox') o.value = P[k]; });
      syncShow(); if (k==='sheetW'||k==='sheetH') syncPreset(); if (k==='thick') renderMaterial();
    });
  });
  document.querySelectorAll('#axisSeg button').forEach(b=> b.onclick = ()=> setAxis(b.dataset.a));
  $('in_preset').onchange = e=>{
    const v = e.target.value; if (v==='custom') return;
    const [w,h] = v.split('x').map(Number);
    mutate(['h_sheet'], ()=>{ P.sheetW=w; P.sheetH=h; }); syncInputs();
  };
}
function setAxis(a){
  if (a===P.axis) return;
  mutate(['h_dir'], ()=>{ P.axis=a; S.ov={}; S.fitCam=true; }); select(-1); syncInputs();
}
function setMaterial(m){
  if (m===P.material || !MATERIALS[m]) return;
  const M = MATERIALS[m], was = MATERIALS[P.material] || MATERIALS.mdf;
  mutate(['h_mat',{m}], ()=>{
    P.material = m; if (!M.thick.includes(+P.thick)) P.thick = M.thick[0]; P.kerf = M.kerf;
    if (!!M.print !== !!was.print){ const [w,h] = (M.print?'256x256':'600x400').split('x').map(Number); P.sheetW=w; P.sheetH=h; P.guide = !M.print; }
  });
  syncInputs();
}
function setTech(t){
  if (t===P.tech || !TECHS.some(([k,ok])=>k===t && ok)) return;
  mutate(['h_tech',{t}], ()=>{ P.tech=t; S.ov={}; S.fitCam=true; }); select(-1); syncInputs();
}
function renderTechs(){
  $('techs').innerHTML = TECHS.map(([k,ok])=> ok
    ? `<button class="tech ${k===P.tech?'on':''}" data-tech="${k}" aria-pressed="${k===P.tech}"><b>${tr('t_'+k)}</b><small>${tr('t_'+k+'_h')}</small></button>`
    : `<button class="tech soon" disabled aria-disabled="true"><b>${tr('t_'+k)}</b><small>${tr('soon')}</small></button>`).join('');
  $('techHelp').textContent = tr('t_'+P.tech+'_help');
  updateHint();
}
function renderMaterial(){
  const M = MATERIALS[P.material] || MATERIALS.mdf;
  $('mats').innerHTML = Object.entries(MATERIALS).map(([k,m])=>`<button class="mat ${k===P.material?'on':''}" data-mat="${k}" aria-pressed="${k===P.material}"><i style="background:#${m.color.toString(16).padStart(6,'0')}${m.opacity?';opacity:.7':''}"></i>${tr('mat_'+k)}</button>`).join('');
  $('thickChips').innerHTML = M.thick.map(t=>`<button class="chip ${+P.thick===t?'on':''}" data-thick="${t}">${NF(t,1)} mm</button>`).join('');
  $('matHelp').textContent = M.print ? tr('mat_help_print') : tr('mat_help_laser',{n:tr('mat_'+P.material), k:NF(M.kerf,2)});
}
document.addEventListener('click', e=>{
  const tq = e.target.closest('[data-tech]'); if (tq){ setTech(tq.dataset.tech); return; }
  const m = e.target.closest('[data-mat]'); if (m){ setMaterial(m.dataset.mat); return; }
  const t = e.target.closest('[data-thick]'); if (t) setP({thick:+t.dataset.thick}, ['h_param',{pk:'thick'}]);
});
let lastFamily = null;
function renderSheetsStage(){
  const pr = isPrint(), fam = pr ? 'print' : 'laser';
  if (fam!==lastFamily){ lastFamily = fam; $('in_preset').innerHTML = SHEETS[fam].map(([v,l])=>`<option value="${v}">${l}</option>`).join('') + `<option value="custom"></option>`; }
  $('in_preset').querySelector('option[value=custom]').textContent = tr('custom');
  $('lblPreset').textContent = tr(pr?'lbl_plate':'lbl_sheet');
  $('leadSheets').textContent = tr(pr?'lead_print':'lead_laser');
  $('exportBtns').innerHTML = pr ? `<button class="btn primary" data-act="stlPlates">${tr('ex_zip_stl')}</button><button class="btn" data-act="stlSlices">${tr('ex_zip_slices')}</button>`
                                 : `<button class="btn primary" data-act="svgAll">${tr('ex_zip_svg')}</button><button class="btn" data-act="dxfAll">${tr('ex_zip_dxf')}</button>`;
  $('exportHelp').textContent = tr(pr?'help_export_print':'help_export_laser');
  $('paneExport').innerHTML = pr ? `<button class="btn" data-act="stlPlates">STL .zip</button>` : `<button class="btn" data-act="svgAll">SVG .zip</button><button class="btn" data-act="dxfAll">DXF .zip</button>`;
  syncPreset();
}
function setP(obj, label){ mutate(label, ()=>{ Object.assign(P,obj); if ('size' in obj){ prepareModel(); S.fitCam=true; } }); syncInputs(); }
function syncInputs(){
  document.querySelectorAll('[data-p]').forEach(el=>{ const k=el.dataset.p;
    if (el.type==='checkbox') el.checked=!!P[k]; else if (el.type==='radio') el.checked = el.value===P[k]; else if (document.activeElement!==el) el.value=P[k]; });
  document.querySelectorAll('#axisSeg button').forEach(b=>{ b.classList.toggle('on', b.dataset.a===P.axis); b.setAttribute('aria-pressed', b.dataset.a===P.axis); });
  syncShow(); renderTechs(); renderMaterial(); applyMaterialLook(); renderSheetsStage();
}
function syncShow(){
  const on = {hollow:!!P.hollow, rods:P.rods!=='0', tilt:P.axis==='tilt', laser:!isPrint(), print:isPrint(),
              layers:!isWaffle(), twist:P.tech==='twist', waffle:isWaffle()};
  document.querySelectorAll('[data-show]').forEach(el=>el.style.display = on[el.dataset.show] ? '' : 'none');
}
function syncPreset(){ const v = `${P.sheetW}x${P.sheetH}`, sel=$('in_preset'); sel.value = [...sel.options].some(o=>o.value===v) ? v : 'custom'; }

// ---------- Per-slice adjustments ----------
function setOv(field, val, ids=[...S.selSet], gk){
  if (!ids.length) return;
  const wk = {move:'mv_axis', dx:'mv_x', dy:'mv_y', rot:'mv_rot', hollow:'sel_hollow', removed:'sel_remove'}[field];
  const label = ids.length===1 ? ['h_ov',{wk, i:ids[0]+1}] : ['h_ovm',{wk, n:ids.length}];
  mutate(label, ()=>{
    for (const i of ids){ const cur = S.ov[i] || (S.ov[i]={}); if (val===''||val===0||val===false) delete cur[field]; else cur[field]=val; if (!Object.keys(cur).length) delete S.ov[i]; }
  }, gk);
}
function clearOv(ids=[...S.selSet]){
  if (!ids.some(i=>S.ov[i])) return;
  mutate(['h_clear'], ()=>{ for (const i of ids) delete S.ov[i]; });
}
function toggleRemove(){
  const ids=[...S.selSet]; if (!ids.length) return;
  setOv('removed', !ids.every(i=>(S.ov[i]||{}).removed), ids);
}

// ---------- Computation ----------
let timer=null, pillTimer=null;
function schedule(){
  $('busy').classList.add('on'); clearTimeout(timer); timer=setTimeout(run, 120);
  clearTimeout(pillTimer); pillTimer=setTimeout(()=>{ if ($('busy').classList.contains('on')) $('pill3d').style.display='block'; }, 400);
}
function run(){
  if (!S.pos) return;
  const t0 = performance.now();
  try {
    computeSlices(); nest();
    for (const i of [...S.selSet]) if (i>=S.slices.length) S.selSet.delete(i);
    if (!S.selSet.has(S.sel)) S.sel = S.selSet.size ? Math.max(...S.selSet) : -1;
    document.body.classList.toggle('hasSel', S.selSet.size>0);
    build3D(); renderSheets(); renderList();
    const ae = document.activeElement;
    if (!($('insp').contains(ae) && ae.tagName==='INPUT')) renderInspector();
    renderStats(); renderDiag(); renderStages(); updateGizmo();
  } finally {
    $('busy').classList.remove('on'); $('pill3d').style.display='none';
  }
  console.log(`regenerado en ${Math.round(performance.now()-t0)} ms`);
}

export { H, bindInputs, clearOv, labelKey, lastFamily, mutate, pillTimer, redo, renderHistory, renderMaterial, renderSheetsStage, renderTechs, restore, run, schedule, setAxis, setMaterial, setOv, setP, setTech, snap, syncInputs, syncPreset, syncShow, timer, toggleRemove, undo };
