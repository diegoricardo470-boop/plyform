// Plyform — Undo / redo, parameters, per-slice adjustments and recalculation.
// Copyright (C) 2026 Diego Navarro. Licensed under the GNU GPL v3 or later (see LICENSE and NOTICE).

import { $, CNC_TOOLS, MATERIALS, MFG_PRESETS, P, PROCESSES, RELIEF_TYPES, S, SHEETS, TECHS, defaultMfg, isCNC, isInterlocking, isLaser, isPrint, isRadial, isRibs, isUnfold, isWaffle, procOf, syncMfgMirrors, toolRadius } from './core.js';
import { NF, tr, trW } from './i18n.js';
import { computeSlices } from './slicer.js';
import { computeUnfold } from './unfold.js';
import { nest } from './nest.js';
import { applyMaterialLook, build3D, buildModPreviews, updateGizmo, updateHint } from './viewer.js';
import { renderDiag, renderInspector, renderList, renderSheets, renderStats, select } from './panels.js';
import { prepareModel, renderStages } from './main.js';
import { evaluateModifiers, makeModifier } from './modifiers.js';

// ---------- History (undo / redo) ----------
const H = {undo:[], redo:[], key:null, t:0};
const snap = () => JSON.stringify({P, ov:S.ov, mods:S.mods||[]});
let modsDirty = false, modEvalSeq = 0;
function markModsDirty(){ modsDirty = true; }
function mutate(label, fn, key){
  const now = performance.now();
  if (key && key===H.key && now-H.t < 1500 && H.undo.length) H.undo[H.undo.length-1].label = label;
  else { H.undo.push({s:snap(), label}); if (H.undo.length>100) H.undo.shift(); }
  H.key = key||null; H.t = now; H.redo.length = 0;
  fn(); schedule(); renderHistory();
}
function restore(s){
  const o = JSON.parse(s), sizeCh = o.P.size!==P.size, axisCh = o.P.axis!==P.axis || o.P.tech!==P.tech;
  const modsCh = JSON.stringify(o.mods||[]) !== JSON.stringify(S.mods||[]);
  Object.assign(P, o.P);
  if (!P.mfg) P.mfg = defaultMfg();
  syncMfgMirrors();
  S.ov = o.ov;
  S.mods = Array.isArray(o.mods) ? o.mods : [];
  if (S.modSel && !S.mods.some(m=>m.id===S.modSel)) S.modSel = null;
  if (sizeCh) prepareModel();
  if (sizeCh || modsCh) modsDirty = true;
  if (sizeCh || axisCh) S.fitCam = true;
  syncInputs(); renderModifiers(); schedule();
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
const labelKey = k => ({sheetW:'sheet_wh', sheetH:'sheet_wh', gapMode:'gm_title', thickPattern:'thick_pat', thickA:'thick_a', thickB:'thick_b', kerf:'kerf', applyKerfOffset:'apply_kerf', toolDiameter:'tool_d', fitClearance:'fit_clearance', reliefType:'relief_type', xyCompensation:'xy_comp', bedWidth:'bed_wh', bedDepth:'bed_wh', wYaw:'w_yaw', wPitch:'w_pitch', wCrossAngle:'w_cross', slottedBase:'slotted_base', baseMargin:'base_margin', spineCount:'spine_count', spineOffX:'spine_off_x', spineOffY:'spine_off_y', spineTilt:'spine_tilt', spineYaw:'spine_yaw', radCount:'rad_count', radAxis:'rad_axis', radOffX:'rad_off_x', radOffY:'rad_off_y', radPitch:'rad_pitch', radYaw:'rad_yaw', radAngles:'rad_angles', radRings:'rad_rings', unfoldFaces:'unfold_faces', tabWidth:'unfold_tab'})[k] || k;
function bindInputs(){
  document.querySelectorAll('[data-p]').forEach(el=>{
    const k = el.dataset.p, isNum = el.type==='number' || el.type==='range';
    el.addEventListener(el.tagName==='SELECT'||el.type==='checkbox'||el.type==='radio' ? 'change' : 'input', ()=>{
      if (el.type==='radio' && !el.checked) return;
      const nullable = k==='thickA' || k==='thickB';
      const v = el.type==='checkbox' ? el.checked : (nullable && el.value.trim()==='') ? null : isNum ? parseFloat(el.value) : el.value;
      if (isNum && v!==null && !isFinite(v)) return;          // partially typed number
      mutate(['h_param',{pk:labelKey(k)}], ()=>{
        P[k]=v;
        if (k==='slotFit'){ P.mfg.fitClearance = Math.max(0, v); }
        if (k==='kerf'){ P.mfg.kerf = Math.max(0, v); }
        if (k==='sheetW' && isPrint()){ P.mfg.bedWidth = v; }
        if (k==='sheetH' && isPrint()){ P.mfg.bedDepth = v; }
        if (k==='size'){ prepareModel(); modsDirty = true; S.fitCam = true; }
      }, 'p:'+k);
      document.querySelectorAll(`[data-p="${k}"]`).forEach(o=>{ if (o!==el && o.type!=='radio' && o.type!=='checkbox') o.value = P[k]==null?'':P[k]; });
      syncShow(); if (k==='sheetW'||k==='sheetH') syncPreset(); if (k==='thick' || k==='thickPattern') renderMaterial();
    });
  });
  document.querySelectorAll('[data-mfg]').forEach(el=>{
    const k = el.dataset.mfg, isNum = el.type==='number' || el.type==='range';
    el.addEventListener(el.tagName==='SELECT'||el.type==='checkbox'||el.type==='radio' ? 'change' : 'input', ()=>{
      if (el.type==='radio' && !el.checked) return;
      const v = el.type==='checkbox' ? el.checked : isNum ? parseFloat(el.value) : el.value;
      if (isNum && !isFinite(v)) return;
      mutate(['h_param',{pk:labelKey(k)}], ()=>{
        P.mfg[k] = v;
        if (k==='bedWidth' && isPrint()) P.sheetW = Math.max(50, v);
        if (k==='bedDepth' && isPrint()) P.sheetH = Math.max(50, v);
        syncMfgMirrors();
      }, 'mfg:'+k);
      document.querySelectorAll(`[data-mfg="${k}"]`).forEach(o=>{ if (o!==el && o.type!=='radio' && o.type!=='checkbox') o.value = P.mfg[k]; });
      if (k==='fitClearance') document.querySelectorAll('[data-p="slotFit"]').forEach(o=>{ if (document.activeElement!==o) o.value = P.slotFit; });
      if (k==='kerf') document.querySelectorAll('[data-p="kerf"]').forEach(o=>{ if (document.activeElement!==o) o.value = P.kerf; });
      if (k==='bedWidth' || k==='bedDepth'){ document.querySelectorAll('[data-p="sheetW"]').forEach(o=>{ if (document.activeElement!==o) o.value = P.sheetW; }); document.querySelectorAll('[data-p="sheetH"]').forEach(o=>{ if (document.activeElement!==o) o.value = P.sheetH; }); syncPreset(); }
      if (k==='toolDiameter') renderMfgUI();
      syncShow();
    });
  });
  document.querySelectorAll('#axisSeg button').forEach(b=> b.onclick = ()=> setAxis(b.dataset.a));
  document.querySelectorAll('#procSeg button').forEach(b=> b.onclick = ()=> setProcess(b.dataset.proc));
  document.querySelectorAll('#reliefSeg button').forEach(b=> b.onclick = ()=> setMfg({reliefType:b.dataset.rel}, ['h_param',{pk:'relief_type'}]));
  $('in_preset').onchange = e=>{
    const v = e.target.value; if (v==='custom') return;
    const [w,h] = v.split('x').map(Number);
    mutate(['h_sheet'], ()=>{ P.sheetW=w; P.sheetH=h; if (isPrint()){ P.mfg.bedWidth=w; P.mfg.bedDepth=h; } }); syncInputs();
  };
}
function applyPreset(mat, proc){
  const mp = (MFG_PRESETS[mat] && MFG_PRESETS[mat][proc]) || {};
  if (mp.thick !== undefined) P.thick = mp.thick;
  if (mp.kerf !== undefined) P.mfg.kerf = mp.kerf;
  if (mp.applyKerfOffset !== undefined) P.mfg.applyKerfOffset = mp.applyKerfOffset;
  if (mp.toolDiameter !== undefined) P.mfg.toolDiameter = mp.toolDiameter;
  if (mp.fitClearance !== undefined) P.mfg.fitClearance = mp.fitClearance;
  if (mp.reliefType !== undefined) P.mfg.reliefType = mp.reliefType;
  if (mp.xyCompensation !== undefined) P.mfg.xyCompensation = mp.xyCompensation;
  if (mp.bedWidth !== undefined) P.mfg.bedWidth = mp.bedWidth;
  if (mp.bedDepth !== undefined) P.mfg.bedDepth = mp.bedDepth;
  syncMfgMirrors();
}
function setProcess(proc){
  if (!PROCESSES.includes(proc) || proc === procOf()) return;
  const wasPrint = isPrint();
  mutate(['h_proc',{p:proc}], ()=>{
    P.mfg.process = proc;
    if (proc === 'print'){
      P.material = 'print';
      applyPreset('print', 'print');
      P.sheetW = P.mfg.bedWidth; P.sheetH = P.mfg.bedDepth; P.guide = false;
    } else {
      if (P.material === 'print' || !MATERIALS[P.material]) P.material = 'mdf';
      applyPreset(P.material, proc);
      if (wasPrint){ const def = proc==='cnc' ? '1220x2440' : '600x400'; const [w,h] = def.split('x').map(Number); P.sheetW=w; P.sheetH=h; P.guide=true; }
      else if (proc==='cnc' && P.sheetW <= 600 && P.sheetH <= 400){ P.sheetW=1220; P.sheetH=2440; }
    }
  });
  syncInputs();
}
function setMfg(obj, label){
  mutate(label, ()=>{
    Object.assign(P.mfg, obj);
    if ('bedWidth' in obj && isPrint()) P.sheetW = P.mfg.bedWidth;
    if ('bedDepth' in obj && isPrint()) P.sheetH = P.mfg.bedDepth;
    syncMfgMirrors();
  });
  syncInputs();
}
function setAxis(a){
  if (a===P.axis) return;
  mutate(['h_dir'], ()=>{ P.axis=a; S.ov={}; S.fitCam=true; }); select(-1); syncInputs();
}
function setMaterial(m){
  if (m===P.material || !MATERIALS[m]) return;
  const M = MATERIALS[m], wasPrint = isPrint();
  mutate(['h_mat',{m}], ()=>{
    P.material = m;
    if (M.print){
      P.mfg.process = 'print';
      applyPreset('print', 'print');
      P.sheetW = P.mfg.bedWidth; P.sheetH = P.mfg.bedDepth; P.guide = false;
    } else {
      const nextProc = wasPrint ? 'laser' : procOf();
      P.mfg.process = nextProc;
      applyPreset(m, nextProc);
      if (wasPrint){ const [w,h] = (nextProc==='cnc'?'1220x2440':'600x400').split('x').map(Number); P.sheetW=w; P.sheetH=h; P.guide=true; }
    }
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
function renderMfgUI(){
  const pr = procOf(), mfg = P.mfg || defaultMfg();
  document.querySelectorAll('#procSeg button').forEach(b=>{
    const on = b.dataset.proc === pr;
    b.classList.toggle('on', on); b.setAttribute('aria-pressed', on);
  });
  document.querySelectorAll('#reliefSeg button').forEach(b=>{
    const on = b.dataset.rel === mfg.reliefType;
    b.classList.toggle('on', on); b.setAttribute('aria-pressed', on);
  });
  const tcBox = $('toolChips');
  if (tcBox) tcBox.innerHTML = CNC_TOOLS.map(d=>`<button class="chip ${Math.abs((+mfg.toolDiameter||0)-d)<1e-3?'on':''}" data-tool="${d}">${d===3.175?'3.175 (⅛")':NF(d,2)+' mm'}</button>`).join('');
  const ro = $('toolRadiusRo');
  if (ro) ro.textContent = tr('tool_r_ro',{r:NF(toolRadius(),3)});
}
function renderMaterial(){
  const M = MATERIALS[P.material] || MATERIALS.mdf, mfg = P.mfg || defaultMfg(), pr = procOf();
  $('mats').innerHTML = Object.entries(MATERIALS).map(([k,m])=>`<button class="mat ${k===P.material?'on':''}" data-mat="${k}" aria-pressed="${k===P.material}"><i style="background:#${m.color.toString(16).padStart(6,'0')}${m.opacity?';opacity:.7':''}"></i>${tr('mat_'+k)}</button>`).join('');
  $('thickChips').innerHTML = M.thick.map(t=>`<button class="chip ${+P.thick===t?'on':''}" data-thick="${t}">${NF(t,1)} mm</button>`).join('');
  const pcBox = $('thickPatChips');
  if (pcBox){
    const cur = (P.thickPattern||'').trim();
    const pats = [['', tr('thick_auto')], ['6, 3', '6, 3'], ['3, 6, 3', '3, 6, 3']];
    pcBox.innerHTML = pats.map(([v,l])=>`<button class="chip ${cur===v?'on':''}" data-tpat="${v}">${l}</button>`).join('');
  }
  $('matHelp').textContent = pr==='print' ? tr('mat_help_print')
    : pr==='cnc' ? tr('mat_help_cnc',{n:tr('mat_'+P.material), d:NF(+mfg.toolDiameter||0,3), f:NF(+mfg.fitClearance||0,2)})
    : tr('mat_help_laser',{n:tr('mat_'+P.material), k:NF(+mfg.kerf||0,2)});
  renderMfgUI();
}
document.addEventListener('click', e=>{
  const tq = e.target.closest('[data-tech]'); if (tq){ setTech(tq.dataset.tech); return; }
  const m = e.target.closest('[data-mat]'); if (m){ setMaterial(m.dataset.mat); return; }
  const t = e.target.closest('[data-thick]'); if (t){ setP({thick:+t.dataset.thick}, ['h_param',{pk:'thick'}]); return; }
  const tp = e.target.closest('[data-tpat]'); if (tp){ setP({thickPattern:tp.dataset.tpat}, ['h_param',{pk:'thick_pat'}]); return; }
  const tl = e.target.closest('[data-tool]'); if (tl){ setMfg({toolDiameter:+tl.dataset.tool}, ['h_param',{pk:'tool_d'}]); return; }
});
let lastFamily = null;
function renderSheetsStage(){
  const fam = procOf(), pr = isPrint();
  if (fam!==lastFamily){ lastFamily = fam; $('in_preset').innerHTML = SHEETS[fam].map(([v,l])=>`<option value="${v}">${l}</option>`).join('') + `<option value="custom"></option>`; }
  $('in_preset').querySelector('option[value=custom]').textContent = tr('custom');
  $('lblPreset').textContent = tr(pr?'lbl_plate':'lbl_sheet');
  $('leadSheets').textContent = tr(pr?'lead_print':'lead_laser');
  $('exportBtns').innerHTML = pr ? `<button class="btn primary" data-act="stlPlates">${tr('ex_zip_stl')}</button><button class="btn" data-act="stlSlices">${tr('ex_zip_slices')}</button>`
                                 : `<button class="btn primary" data-act="svgAll">${tr('ex_zip_svg')}</button><button class="btn" data-act="dxfAll">${tr('ex_zip_dxf')}</button>`;
  $('exportHelp').textContent = tr(isUnfold()?'help_export_unfold':pr?'help_export_print':fam==='cnc'?'help_export_cnc':'help_export_laser');
  $('paneExport').innerHTML = pr ? `<button class="btn" data-act="stlPlates">STL .zip</button>` : `<button class="btn" data-act="svgAll">SVG .zip</button><button class="btn" data-act="dxfAll">DXF .zip</button>`;
  syncPreset();
}
function setP(obj, label){ mutate(label, ()=>{ Object.assign(P,obj); if ('slotFit' in obj) P.mfg.fitClearance = Math.max(0, +obj.slotFit||0); if ('kerf' in obj) P.mfg.kerf = Math.max(0, +obj.kerf||0); if ('size' in obj){ prepareModel(); modsDirty = true; S.fitCam=true; } }); syncInputs(); }
function syncInputs(){
  if (!P.mfg) P.mfg = defaultMfg();
  syncMfgMirrors();
  document.querySelectorAll('[data-p]').forEach(el=>{ const k=el.dataset.p;
    if (el.type==='checkbox') el.checked=!!P[k]; else if (el.type==='radio') el.checked = el.value===P[k]; else if (document.activeElement!==el) el.value = P[k]==null?'':P[k]; });
  document.querySelectorAll('[data-mfg]').forEach(el=>{ const k=el.dataset.mfg;
    if (el.type==='checkbox') el.checked=!!P.mfg[k]; else if (el.type==='radio') el.checked = el.value===P.mfg[k]; else if (document.activeElement!==el) el.value=P.mfg[k]; });
  document.querySelectorAll('#axisSeg button').forEach(b=>{ b.classList.toggle('on', b.dataset.a===P.axis); b.setAttribute('aria-pressed', b.dataset.a===P.axis); });
  syncShow(); renderTechs(); renderMaterial(); applyMaterialLook(); renderSheetsStage();
}
function syncShow(){
  const on = {hollow:!!P.hollow, rods:P.rods!=='0', tilt:P.axis==='tilt', laser:isLaser(), cnc:isCNC(), sheet:!isPrint(), print:isPrint(),
              layers:!isInterlocking() && !isUnfold(), twist:P.tech==='twist', waffle:isWaffle(), ribs:isRibs(), radial:isRadial(),
              unfold:isUnfold(), notUnfold:!isUnfold(),
              interlock:isInterlocking(), waffleOrRibs:isWaffle()||isRibs(), slottedBase:!!P.slottedBase && !isUnfold()};
  document.querySelectorAll('[data-show]').forEach(el=>el.style.display = on[el.dataset.show] ? '' : 'none');
}
function syncPreset(){ const v = `${P.sheetW}x${P.sheetH}`, sel=$('in_preset'); sel.value = [...sel.options].some(o=>o.value===v) ? v : 'custom'; }

// ---------- Per-slice adjustments ----------
function setOv(field, val, ids=[...S.selSet], gk){
  if (!ids.length) return;
  const wk = {move:'mv_axis', dx:'mv_x', dy:'mv_y', rot:'mv_rot', hollow:'sel_hollow', removed:'sel_remove', thickness:'sel_thick'}[field];
  const label = ids.length===1 ? ['h_ov',{wk, i:ids[0]+1}] : ['h_ovm',{wk, n:ids.length}];
  mutate(label, ()=>{
    for (const i of ids){ const cur = S.ov[i] || (S.ov[i]={}); if (val===''||val===null||val===undefined||val===0||val===false) delete cur[field]; else cur[field]=val; if (!Object.keys(cur).length) delete S.ov[i]; }
  }, gk);
}
function resetThickOverrides(){
  if (!Object.values(S.ov).some(o=>o && o.thickness!=null)) return;
  mutate(['h_thick_reset'], ()=>{
    for (const i of Object.keys(S.ov)){ if (S.ov[i]){ delete S.ov[i].thickness; if (!Object.keys(S.ov[i]).length) delete S.ov[i]; } }
  });
}
function clearOv(ids=[...S.selSet]){
  if (!ids.some(i=>S.ov[i])) return;
  mutate(['h_clear'], ()=>{ for (const i of ids) delete S.ov[i]; });
}
function toggleRemove(){
  const ids=[...S.selSet]; if (!ids.length) return;
  setOv('removed', !ids.every(i=>(S.ov[i]||{}).removed), ids);
}

// ---------- Non-destructive 3D modifiers ----------
const modLabel = m => `${tr(m.op==='union'?'mod_op_add':'mod_op_sub')} · ${tr('mod_shape_'+m.shape)}`;
function addModifier(kind){
  if (!S.basePos) return;
  const m = makeModifier(kind);
  mutate(['h_mod_add',{n:tr('mod_shape_'+m.shape)}], ()=>{
    S.mods.push(m); S.modSel = m.id; modsDirty = true;
    S.selSet.clear(); S.sel = -1; document.body.classList.remove('hasSel');
  });
  renderModifiers(); buildModPreviews(); updateGizmo();
}
function selectModifier(id){
  S.modSel = (id && S.mods.some(m=>m.id===id)) ? id : null;
  if (S.modSel){ S.selSet.clear(); S.sel = -1; document.body.classList.remove('hasSel'); }
  renderModifiers(); buildModPreviews(); updateGizmo();
}
function toggleModifier(id){
  const m = S.mods.find(x=>x.id===id); if (!m) return;
  mutate(['h_mod_tog'], ()=>{ m.enabled = !m.enabled; modsDirty = true; });
  renderModifiers(); buildModPreviews(); updateGizmo();
}
function moveModifier(id, dir){
  const idx = S.mods.findIndex(x=>x.id===id), to = idx + dir;
  if (idx < 0 || to < 0 || to >= S.mods.length) return;
  mutate(['h_mod_ord'], ()=>{ const [m] = S.mods.splice(idx, 1); S.mods.splice(to, 0, m); modsDirty = true; });
  renderModifiers(); buildModPreviews();
}
function deleteModifier(id){
  const idx = S.mods.findIndex(x=>x.id===id); if (idx < 0) return;
  mutate(['h_mod_del'], ()=>{ S.mods.splice(idx, 1); if (S.modSel===id) S.modSel = null; modsDirty = true; });
  renderModifiers(); buildModPreviews(); updateGizmo();
}
function disableAllModifiers(){
  if (!S.mods.some(m=>m.enabled)) return;
  mutate(['h_mod_tog'], ()=>{ S.mods.forEach(m=>m.enabled=false); modsDirty = true; });
  renderModifiers(); buildModPreviews(); updateGizmo();
}
function clearModifiers(){
  if (!S.mods.length) return;
  mutate(['h_mod_clear'], ()=>{ S.mods = []; S.modSel = null; modsDirty = true; });
  renderModifiers(); buildModPreviews(); updateGizmo();
}
function updateModifierTransform(id, pos, rot, size){
  const m = S.mods.find(x=>x.id===id); if (!m) return;
  const r1 = x => Math.round(x*10)/10;
  mutate(['h_mod_edit'], ()=>{
    if (pos) m.pos = pos.map(r1);
    if (rot) m.rot = rot.map(r1);
    if (size) m.size = size.map(v=>Math.max(1, r1(v)));
    modsDirty = true;
  }, 'mod:'+id);
  renderModifiers(); buildModPreviews();
}
function renderModifiers(){
  const list = $('modsList'), ed = $('modEdit'); if (!list || !ed) return;
  if (!S.mods.length){ list.innerHTML = `<div class="hint">${tr('mod_empty')}</div>`; ed.innerHTML = ''; return; }
  list.innerHTML = S.mods.map((m, idx)=>`<div class="mod-row ${m.id===S.modSel?'on':''} ${m.enabled?'':'off'}" data-mid="${m.id}">
    <button class="btn ghost icon sm" data-mact="eye" title="${tr('mod_eye')}" aria-label="${tr('mod_eye')}">${m.enabled?'👁':'○'}</button>
    <span class="mod-name"><b class="mod-op ${m.op}">${m.op==='union'?'+':'−'}</b> ${modLabel(m)}</span>
    <button class="btn ghost icon sm" data-mact="up" ${idx===0?'disabled':''} title="${tr('mod_up')}">↑</button>
    <button class="btn ghost icon sm" data-mact="dn" ${idx===S.mods.length-1?'disabled':''} title="${tr('mod_down')}">↓</button>
    <button class="btn ghost icon sm" data-mact="del" title="${tr('mod_del')}">✕</button>
  </div>`).join('');
  const cur = S.mods.find(m=>m.id===S.modSel);
  if (!cur){ ed.innerHTML = ''; return; }
  const trip = (key, label, arr, step, min) => `<div class="mod-trip-lbl">${label}</div><div class="mod-trip">${['X','Y','Z'].map((ax,i)=>`<label><span>${ax}</span><input type="number" step="${step}" ${min!=null?`min="${min}"`:''} data-mf="${key}" data-mi="${i}" value="${arr[i]}"></label>`).join('')}</div>`;
  ed.innerHTML = `<div class="mod-ed-head"><b>${modLabel(cur)}</b><button class="btn sm" id="modDone">${tr('mod_desel')}</button></div>`
    + trip('pos', tr('mod_pos'), cur.pos, 1)
    + trip('rot', tr('mod_rot'), cur.rot, 1)
    + trip('size', tr('mod_size'), cur.size, 1, 1);
  $('modDone').onclick = () => selectModifier(null);
  ed.querySelectorAll('[data-mf]').forEach(inp=>{
    inp.oninput = () => {
      const f = inp.dataset.mf, i = +inp.dataset.mi, v = parseFloat(inp.value);
      if (!isFinite(v)) return;
      const copy = { pos:cur.pos.slice(), rot:cur.rot.slice(), size:cur.size.slice() };
      copy[f][i] = f==='size' ? Math.max(1, v) : v;
      mutate(['h_mod_edit'], ()=>{ cur[f][i] = copy[f][i]; modsDirty = true; }, 'mod:'+cur.id+':'+f+i);
      buildModPreviews(); updateGizmo();
    };
  });
}

// ---------- Computation ----------
let timer=null, pillTimer=null;
function schedule(){
  $('busy').classList.add('on'); clearTimeout(timer); timer=setTimeout(run, 120);
  clearTimeout(pillTimer); pillTimer=setTimeout(()=>{ if ($('busy').classList.contains('on')) $('pill3d').style.display='block'; }, 400);
}
async function run(){
  if (!S.basePos && !S.pos) return;
  const t0 = performance.now();
  const seq = ++modEvalSeq;
  try {
    if (modsDirty){
      await evaluateModifiers();
      if (seq !== modEvalSeq) return; // superseded by newer change
      modsDirty = false;
    }
    if (!S.pos) return;
    if (isUnfold()){
      computeUnfold(S.pos);
      if (S.modWarn && S.modWarn.length) S.warn = [...S.modWarn, ...S.warn];
      const us = $('unfoldStats');
      if (us && S.unfold) us.textContent = tr('unfold_stats',{f:S.unfold.faces, i:S.unfold.islands.length, p:S.unfold.pairs});
    } else {
      computeSlices();
      if (S.modWarn && S.modWarn.length) S.warn = [...S.modWarn, ...S.warn];
      nest();
    }
    for (const i of [...S.selSet]) if (i>=S.slices.length) S.selSet.delete(i);
    if (!S.selSet.has(S.sel)) S.sel = S.selSet.size ? Math.max(...S.selSet) : -1;
    document.body.classList.toggle('hasSel', S.selSet.size>0);
    build3D(); buildModPreviews(); renderSheets(); renderList();
    const ae = document.activeElement;
    if (!($('insp').contains(ae) && ae.tagName==='INPUT')) renderInspector();
    renderStats(); renderDiag(); renderStages(); updateGizmo();
  } finally {
    if (seq === modEvalSeq){ $('busy').classList.remove('on'); $('pill3d').style.display='none'; }
  }
  console.log(`regenerado en ${Math.round(performance.now()-t0)} ms`);
}

export { H, addModifier, applyPreset, bindInputs, clearModifiers, clearOv, deleteModifier, disableAllModifiers, labelKey, lastFamily, markModsDirty, moveModifier, mutate, pillTimer, redo, renderHistory, renderMaterial, renderMfgUI, renderModifiers, renderSheetsStage, renderTechs, resetThickOverrides, restore, run, schedule, selectModifier, setAxis, setMaterial, setMfg, setOv, setP, setProcess, setTech, snap, syncInputs, syncPreset, syncShow, timer, toggleModifier, toggleRemove, undo, updateModifierTransform };
