// Plyform — Stages, theme, command palette, keyboard, model loading and start-up.
// Copyright (C) 2026 Diego Navarro. Licensed under the GNU GPL v3 or later (see LICENSE and NOTICE).

import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import * as THREE from 'three';
import { VERSION, REPO_URL, $, CL, MATERIALS, P, PROCESSES, RELIEF_TYPES, S, TECHS, defaultMfg, isCNC, isInterlocking, isLaser, isPrint, isWaffle, procOf } from './core.js';
import { LANG, NF, applyStatic, setLANG, tr } from './i18n.js';
import { sheetDXF, sheetSVG } from './export.js';
import { applyTheme3D, nudge, resize as resize3D, setTool, tc, updateGhost, updateGizmo, updateHint, view } from './viewer.js';
import { H, addModifier, bindInputs, clearModifiers, clearOv, deleteModifier, labelKey, markModsDirty, moveModifier, redo, renderHistory, renderMaterial, renderModifiers, renderSheetsStage, renderTechs, resetThickOverrides, schedule, selectModifier, setAxis, setMaterial, setMfg, setOv, setP, setProcess, setTech, syncInputs, toggleModifier, toggleRemove, undo } from './actions.js';
import { exportAll, plateSTL, renderDiag, renderInspector, renderList, renderSheets, renderStats, select, zip } from './panels.js';

// ---------- Stages, panels and theme ----------
const STAGES = ['model','slicing','assembly','sheets'];
function setStage(st){
  if (!S.pos && st!=='model') return;
  S.stage = st;
  document.querySelectorAll('.stage').forEach(s=>s.classList.toggle('on', s.dataset.stage===st));
  renderStages();
  $('panel').scrollTop = 0;
}
function renderStages(){
  const cur = STAGES.indexOf(S.stage);
  document.querySelectorAll('#stages button').forEach((b,i)=>{
    b.classList.toggle('on', i===cur); b.setAttribute('aria-selected', i===cur);
    b.classList.toggle('done', !!S.pos && i<cur);
    b.disabled = !S.pos && i>0;
  });
  document.querySelectorAll('[data-go]').forEach(b=> b.disabled = !S.pos);
  $('btnDiag').style.display = S.pos ? '' : 'none';
}
document.querySelectorAll('#stages button').forEach(b=> b.onclick = ()=> setStage(b.dataset.stage));
document.querySelectorAll('[data-go]').forEach(b=> b.onclick = ()=> setStage(b.dataset.go));

const work = $('work');
const MIN_PANE = 200;
const DEFAULT_SPLIT = 56;
let viewMode = 'split';
let splitPct = DEFAULT_SPLIT;
let panelOff = false;

function syncViewSeg(){
  document.querySelectorAll('#viewSeg button').forEach(b=>{
    const on = b.dataset.view === viewMode;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', on);
  });
}
function applySplit(px, save){
  const sp = $('splitter');
  const avail = work.getBoundingClientRect().width - sp.getBoundingClientRect().width;
  if (avail <= 0) return;
  const minP = Math.min(MIN_PANE, Math.floor(avail / 2));
  const clamped = Math.max(minP, Math.min(avail - minP, px));
  splitPct = (clamped / avail) * 100;
  work.style.setProperty('--split', Math.round(clamped) + 'px');
  if (save) try { localStorage.setItem('plyform.split', splitPct.toFixed(1) + '%'); } catch(e){}
  resize3D();
}
function applySplitFromPct(){
  const sp = $('splitter');
  const avail = work.getBoundingClientRect().width - sp.getBoundingClientRect().width;
  if (avail <= 0 || viewMode !== 'split') return;
  applySplit(avail * splitPct / 100, false);
}
function setViewMode(mode, save = true){
  const m = (mode === '3d' || mode === 'sheets') ? mode : 'split';
  viewMode = m;
  work.classList.toggle('max3d', m === '3d');
  work.classList.toggle('maxSheets', m === 'sheets');
  syncViewSeg();
  if (save) try { localStorage.setItem('plyform.view', m); } catch(e){}
  requestAnimationFrame(()=>{
    if (m === 'split') applySplitFromPct();
    resize3D();
  });
}
function maximize(which){
  if (!which) return setViewMode('split');
  setViewMode(viewMode === which ? 'split' : which);
}
document.querySelectorAll('#viewSeg button').forEach(b=> b.onclick = ()=> setViewMode(b.dataset.view));

function renderPanelBtn(){
  const tip = tr(panelOff ? 't_panel_show' : 't_panel_hide');
  const b = $('btnPanel'), tab = $('panelTab');
  b.setAttribute('aria-expanded', !panelOff);
  b.classList.toggle('on', !panelOff);
  b.title = tip; b.setAttribute('aria-label', tip);
  if (tab){ tab.setAttribute('aria-expanded', !panelOff); tab.title = tr('t_panel_show'); tab.setAttribute('aria-label', tr('t_panel_show')); }
}
function setPanelOff(off, save = true){
  panelOff = !!off;
  document.documentElement.classList.remove('panelOffInit');
  document.body.classList.toggle('panelOff', panelOff);
  renderPanelBtn();
  if (save) try { localStorage.setItem('plyform.panelOff', panelOff ? '1' : '0'); } catch(e){}
  requestAnimationFrame(()=>{ if (viewMode === 'split') applySplitFromPct(); resize3D(); });
  setTimeout(()=>{ if (viewMode === 'split') applySplitFromPct(); resize3D(); }, 180);
}
function togglePanel(){ setPanelOff(!panelOff); }
$('btnPanel').onclick = togglePanel;
$('panelTab').onclick = () => setPanelOff(false);

let overPane = null;
$('pane3d').addEventListener('pointerenter', ()=>overPane='3d'); $('paneSheets').addEventListener('pointerenter', ()=>overPane='sheets');
(()=>{ // draggable splitter with 200 px minimum on both panes
  const sp = $('splitter'); let on = false;
  try {
    const raw = localStorage.getItem('plyform.split');
    const v = raw ? parseFloat(raw) : NaN;
    if (isFinite(v) && v > 0 && v < 100) splitPct = v;
  } catch(e){}
  try {
    const savedView = localStorage.getItem('plyform.view');
    if (savedView === '3d' || savedView === 'split' || savedView === 'sheets') viewMode = savedView;
  } catch(e){}
  try {
    panelOff = localStorage.getItem('plyform.panelOff') === '1';
  } catch(e){}
  sp.addEventListener('pointerdown', e=>{
    if (viewMode !== 'split') return;
    on = true; sp.classList.add('drag'); document.body.classList.add('splitting');
    sp.setPointerCapture(e.pointerId);
  });
  sp.addEventListener('pointermove', e=>{
    if (!on) return;
    const r = work.getBoundingClientRect(), sw = sp.getBoundingClientRect().width;
    applySplit(e.clientX - r.left - sw / 2, true);
  });
  const endDrag = () => {
    if (!on) return;
    on = false; sp.classList.remove('drag'); document.body.classList.remove('splitting');
    resize3D();
  };
  sp.addEventListener('pointerup', endDrag);
  sp.addEventListener('pointercancel', endDrag);
  sp.addEventListener('dblclick', ()=>{ splitPct = DEFAULT_SPLIT; applySplitFromPct(); try{ localStorage.setItem('plyform.split', splitPct.toFixed(1)+'%'); }catch(e){} });
  sp.addEventListener('keydown', e=>{
    if (viewMode !== 'split') return;
    const step = e.shiftKey ? 64 : 24;
    const cur = $('pane3d').getBoundingClientRect().width;
    if (e.key === 'ArrowLeft'){ e.preventDefault(); applySplit(cur - step, true); }
    if (e.key === 'ArrowRight'){ e.preventDefault(); applySplit(cur + step, true); }
  });
  new ResizeObserver(()=> applySplitFromPct()).observe(work);
})();

function themePref(){ return document.documentElement.dataset.themePref || 'system'; }
function applyTheme(pref){
  const dark = pref==='dark' || (pref==='system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'; document.documentElement.dataset.themePref = pref;
  try { localStorage.setItem('plyform.theme', pref); } catch(e){}
  applyTheme3D(); renderThemeBtn();
}
function renderThemeBtn(){ const p=themePref(), b=$('btnTheme'); b.textContent = {system:'◐', light:'☀', dark:'☾'}[p]; b.title = tr('theme_'+p); b.setAttribute('aria-label', b.title); }
const cycleTheme = () => applyTheme({system:'light', light:'dark', dark:'system'}[themePref()]);
$('btnTheme').onclick = cycleTheme;
$('btnAbout').onclick = () => {
  $('aboutVer').textContent = 'v' + VERSION;
  const a = $('aboutSrc'); a.href = REPO_URL; a.textContent = REPO_URL.replace('https://', '');
  $('about').showModal();
};
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', ()=>{ if (themePref()==='system') applyTheme('system'); });

// Buttons with data-act
const ACT = {
  open: ()=>$('file').click(), svgAll: ()=>exportAll('svg'), dxfAll: ()=>exportAll('dxf'),
  fit: ()=>view('fit'), iso: ()=>view('iso'), front: ()=>view('front'), top: ()=>view('top'),
  max3d: ()=>maximize('3d'), maxSheets: ()=>maximize('sheets'),
  stlPlates: ()=>exportAll('stl'), stlSlices: ()=>exportAll('stlSlices'),
  modeMove: ()=>setTool('translate'), modeRot: ()=>setTool('rotate'), modeScale: ()=>setTool('scale'),
};
document.addEventListener('click', e=>{ const b=e.target.closest('[data-act]'); if (b && ACT[b.dataset.act]) ACT[b.dataset.act](); });
$('ghost').onchange = updateGhost;

// ---------- Command palette (Ctrl+K / F3) ----------
const norm = s => s.normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();
function commands(q){
  const C = [], add = (g, l, fn, k='') => C.push({g:tr(g), l, fn, k});
  const m = q.match(/\d+/);
  if (m && S.slices.length){ const n=+m[0]; if (n>=1 && n<=S.slices.length) add('g_sel', tr('c_goto',{n}), ()=>select(n-1)); }
  add('g_file', tr('c_open'), ACT.open, 'Ctrl O');
  for (const k of Object.keys(EXAMPLES)) add('g_file', tr('c_ex',{n:tr('ex_'+k)}), ()=>loadExample(k));
  if (S.sheets.length){ if (isPrint()){ add('g_file', tr('ex_zip_stl'), ACT.stlPlates, 'Ctrl E'); add('g_file', tr('ex_zip_slices'), ACT.stlSlices); }
    else { add('g_file', tr('c_svg'), ACT.svgAll, 'Ctrl E'); add('g_file', tr('c_dxf'), ACT.dxfAll, 'Ctrl Shift E'); } }
  add('g_view', tr('c_move'), ACT.modeMove, 'W'); add('g_view', tr('c_rot'), ACT.modeRot, 'E');
  add('g_edit', tr('c_undo'), undo, 'Ctrl Z'); add('g_edit', tr('c_redo'), redo, 'Ctrl Shift Z');
  if (S.selSet.size){ add('g_sel', tr('c_remove'), toggleRemove, 'Del'); add('g_sel', tr('c_clearsel'), ()=>clearOv()); add('g_sel', tr('c_desel'), ()=>select(-1), 'Esc'); }
  STAGES.forEach((st,i)=> add('g_stage', tr('c_stage',{n:tr('stg_'+st)}), ()=>setStage(st), 'Alt '+(i+1)));
  add('g_view', tr('c_fit'), ACT.fit, 'F'); add('g_view', tr('c_iso'), ACT.iso, '1'); add('g_view', tr('c_front'), ACT.front, '2'); add('g_view', tr('c_top'), ACT.top, '3');
  add('g_view', tr('c_ghost'), ()=>{ $('ghost').checked=!$('ghost').checked; updateGhost(); }, 'G');
  add('g_view', tr('c_max3d'), ()=>setViewMode('3d'), 'Shift 1'); add('g_view', tr('c_split'), ()=>setViewMode('split'), 'Shift 2'); add('g_view', tr('c_maxs'), ()=>setViewMode('sheets'), 'Shift 3');
  add('g_view', tr(panelOff ? 'c_panel_show' : 'c_panel_hide'), togglePanel, 'B');
  if (S.pos){
    for (const [k,ok] of TECHS) if (ok && k!==P.tech) add('g_set', tr('c_tech',{n:tr('t_'+k)}), ()=>setTech(k));
    for (const pr of PROCESSES) if (pr!==procOf()) add('g_set', tr('c_proc',{n:tr('proc_'+pr)}), ()=>setProcess(pr));
    if (isCNC()) for (const r of RELIEF_TYPES) if (r!==P.mfg.reliefType) add('g_set', tr('c_relief',{r}), ()=>setMfg({reliefType:r}, ['h_param',{pk:'relief_type'}]));
    if (isLaser()) add('g_set', tr('c_kerf_tog'), ()=>setMfg({applyKerfOffset:!P.mfg.applyKerfOffset}, ['h_param',{pk:'apply_kerf'}]));
    if (!isInterlocking()){
      if ((P.thickPattern||'').trim()) add('g_set', tr('c_pat_clear'), ()=>setP({thickPattern:''}, ['h_param',{pk:'thick_pat'}]));
      else add('g_set', tr('c_pat_abab'), ()=>setP({thickPattern:'6, 3'}, ['h_param',{pk:'thick_pat'}]));
    }
    add('g_set', tr('slotted_base'), ()=>setP({slottedBase:!P.slottedBase}, ['h_param',{pk:'slotted_base'}]));
    add('g_edit', tr('mod_sub_box'), ()=>{ setStage('model'); addModifier('sub_box'); });
    add('g_edit', tr('mod_sub_plane'), ()=>{ setStage('model'); addModifier('sub_plane'); });
    add('g_edit', tr('mod_add_box'), ()=>{ setStage('model'); addModifier('add_box'); });
    add('g_edit', tr('mod_add_cyl'), ()=>{ setStage('model'); addModifier('add_cyl'); });
    if (S.mods && S.mods.length) add('g_edit', tr('c_mod_clear'), clearModifiers);
    if (Object.values(S.ov).some(o=>o && o.thickness!=null)) add('g_edit', tr('c_thick_reset'), resetThickOverrides);
    for (const a of ['z','x','y','tilt']) if (a!==P.axis) add('g_set', a==='tilt' ? tr('c_tilt') : tr('c_axis',{a:a.toUpperCase()}), ()=>setAxis(a));
    for (const m of Object.keys(MATERIALS)) if (m!==P.material) add('g_set', tr('c_mat',{n:tr('mat_'+m)}), ()=>setMaterial(m));
    add('g_set', tr('c_hollow'), ()=>setP({hollow:!P.hollow}, ['h_param',{pk:'hollow'}]));
    const seen = new Set();
    document.querySelectorAll('[data-p],[data-mfg]').forEach(el=>{ const k=el.dataset.p||el.dataset.mfg; const lk=labelKey(k); if (seen.has(lk) || el.type==='checkbox' || el.type==='radio' || hiddenByShow(el)) return; seen.add(lk);
      add('g_set', tr('c_set',{n:tr(lk)}), ()=>focusSetting(el)); });
    add('g_view', tr('c_diag'), ()=>$('diagPop').classList.add('on'));
  }
  add('g_pref', tr('c_theme'), cycleTheme); add('g_pref', tr('c_lang'), ()=>setLang(LANG==='en'?'es':'en'));
  const words = norm(q).split(/\s+/).filter(Boolean).filter(w=>!/^\d+$/.test(w));
  return C.filter(c => { const hay = norm(c.g+' '+c.l); return words.every(w=>hay.includes(w)); });
}
function hiddenByShow(el){ for (let x=el.closest('[data-show]'); x; x=x.parentElement && x.parentElement.closest('[data-show]')) if (x.style.display==='none') return true; return false; }
function focusSetting(el){
  setStage(el.closest('.stage').dataset.stage);
  const d = el.closest('details'); if (d) d.open = true;
  setTimeout(()=>{ el.focus(); if (el.select) el.select(); }, 0);
}
let palItems = [], palIdx = 0, palReturn = null;
function openPalette(){
  palReturn = document.activeElement;
  $('palette').classList.add('on'); $('scrim').classList.add('on');
  $('palIn').value = ''; renderPalette(); $('palIn').focus();
}
function closePalette(){ $('palette').classList.remove('on'); $('scrim').classList.remove('on'); if (palReturn && palReturn.focus) palReturn.focus(); }
function renderPalette(){
  palItems = commands($('palIn').value).slice(0, 60); palIdx = 0;
  $('palList').innerHTML = palItems.length ? palItems.map((c,i)=>`<li role="option" data-i="${i}" class="${i===0?'on':''}"><span class="g">${c.g}</span><span class="l">${c.l}</span>${c.k?c.k.split(' ').map(x=>`<kbd>${x}</kbd>`).join(' '):''}</li>`).join('')
    : `<div class="none">${tr('pal_none')}</div>`;
}
function palMove(d){
  if (!palItems.length) return;
  palIdx = (palIdx + d + palItems.length) % palItems.length;
  $('palList').querySelectorAll('li').forEach((li,i)=>li.classList.toggle('on', i===palIdx));
  $('palList').querySelector('li.on').scrollIntoView({block:'nearest'});
}
function palRun(i){ const c = palItems[i]; closePalette(); if (c) c.fn(); }
$('palIn').addEventListener('input', renderPalette);
$('palIn').addEventListener('keydown', e=>{
  if (e.key==='ArrowDown'){ e.preventDefault(); palMove(1); }
  else if (e.key==='ArrowUp'){ e.preventDefault(); palMove(-1); }
  else if (e.key==='Enter'){ e.preventDefault(); palRun(palIdx); }
  else if (e.key==='Escape'){ e.preventDefault(); closePalette(); }
});
$('palList').addEventListener('click', e=>{ const li=e.target.closest('li'); if (li) palRun(+li.dataset.i); });
$('palList').addEventListener('mousemove', e=>{ const li=e.target.closest('li'); if (li && +li.dataset.i!==palIdx){ palIdx=+li.dataset.i; palMove(0); } });
$('scrim').onclick = closePalette;
$('btnPalette').onclick = openPalette;

// ---------- Keyboard ----------
document.addEventListener('keydown', e=>{
  const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
  if ((mod && k==='k') || e.key==='F3'){ e.preventDefault(); $('palette').classList.contains('on') ? closePalette() : openPalette(); return; }
  if ($('palette').classList.contains('on')) return;
  const ae = document.activeElement, tag = ae.tagName;
  const textEntry = tag==='INPUT' && ['text','search'].includes(ae.type);
  const fieldFocus = (tag==='INPUT' && ae.type!=='checkbox') || tag==='SELECT' || tag==='TEXTAREA';
  if (e.key==='Escape'){
    if ($('diagPop').classList.contains('on')) $('diagPop').classList.remove('on');
    else if (fieldFocus) ae.blur();
    else select(-1);
    return;
  }
  if (mod && k==='z' && !textEntry){ e.preventDefault(); if (fieldFocus) ae.blur(); e.shiftKey ? redo() : undo(); return; }
  if (mod && k==='y' && !textEntry){ e.preventDefault(); redo(); return; }
  if (mod && k==='o'){ e.preventDefault(); ACT.open(); return; }
  if (mod && k==='e'){ e.preventDefault(); exportAll(isPrint() ? 'stl' : e.shiftKey ? 'dxf' : 'svg'); return; }
  if (mod && k==='b' && !textEntry){ e.preventDefault(); togglePanel(); return; }
  if (fieldFocus || mod) return;
  if (e.shiftKey && !e.altKey){
    if (e.code==='Digit1'){ e.preventDefault(); setViewMode('3d'); return; }
    if (e.code==='Digit2'){ e.preventDefault(); setViewMode('split'); return; }
    if (e.code==='Digit3'){ e.preventDefault(); setViewMode('sheets'); return; }
  }
  if (e.altKey){
    const i='1234'.indexOf(e.key); if (i>=0){ e.preventDefault(); setStage(STAGES[i]); return; }
    const st = e.shiftKey ? 10 : 1, m = {ArrowUp:['move',st], ArrowDown:['move',-st], ArrowRight:['dx',st], ArrowLeft:['dx',-st]}[e.key];
    if (m){ e.preventDefault(); nudge(...m); }
    return;
  }
  const n = S.slices.length;
  switch (e.key){
    case 'ArrowDown': case 'ArrowUp': {
      if (!n) return; e.preventDefault();
      const nx = Math.max(0, Math.min(n-1, (S.sel<0?0:S.sel) + (e.key==='ArrowDown'?1:-1)));
      select(nx, {range:e.shiftKey}); break; }
    case 'Delete': case 'Backspace': e.preventDefault(); toggleRemove(); break;
    case 'f': case 'F': view('fit'); break;
    case '1': view('iso'); break;
    case '2': view('front'); break;
    case '3': view('top'); break;
    case 'g': case 'G': $('ghost').checked = !$('ghost').checked; updateGhost(); break;
    case 'm': case 'M': maximize(overPane || '3d'); break;
    case 'b': case 'B': togglePanel(); break;
    case 'w': case 'W': setTool('translate'); break;
    case 'e': case 'E': setTool('rotate'); break;
    case 'r': case 'R': if (S.modSel) setTool('scale'); break;
    case '?': openPalette(); break;
  }
});

// ---------- Model and example loading ----------
const DEFAULTS = {...P, mfg:defaultMfg()};
function setRaw(positions, name, size, demoKey=null){
  S.raw = Float64Array.from(positions); S.name = name; S.demoKey = demoKey; S.ov = {}; S.mods = []; S.modSel = null; S.modWarn = []; S.fitCam = true;
  const mn=[Infinity,Infinity,Infinity], mx=[-Infinity,-Infinity,-Infinity];
  for (let i=0;i<S.raw.length;i++){ const a=i%3, v=S.raw[i]; if(v<mn[a])mn[a]=v; if(v>mx[a])mx[a]=v; }
  S.rawMin = mn; S.rawDims = mx.map((v,i)=>v-mn[i]);
  P.size = size || Math.round(Math.max(...S.rawDims)*10)/10;
  H.undo.length = 0; H.redo.length = 0; H.key = null; renderHistory();
  const first = !S.pos;
  document.body.classList.remove('noModel');
  prepareModel(); select(-1); syncInputs(); renderModifiers(); schedule();
  if (first || S.stage==='model') setStage('slicing'); else renderStages();
}
function prepareModel(){
  if (!S.raw) return;
  const s = (+P.size||1)/Math.max(...S.rawDims), r=S.raw, mn=S.rawMin;
  S.basePos = new Float64Array(r.length);
  for (let i=0;i<r.length;i++) S.basePos[i] = (r[i]-mn[i%3])*s;
  S.baseDims = S.rawDims.map(d=>d*s);
  S.pos = S.basePos;
  S.dims = S.baseDims.slice();
  if (S.mods && S.mods.some(m=>m.enabled)) markModsDirty();
  renderModelInfo();
}
document.addEventListener('click', e=>{
  const ma = e.target.closest('[data-modadd]'); if (ma){ addModifier(ma.dataset.modadd); return; }
  const row = e.target.closest('.mod-row');
  if (row){
    const act = e.target.closest('[data-mact]');
    const id = row.dataset.mid;
    if (act){
      const k = act.dataset.mact;
      if (k==='eye') toggleModifier(id);
      else if (k==='up') moveModifier(id, -1);
      else if (k==='dn') moveModifier(id, 1);
      else if (k==='del') deleteModifier(id);
    } else selectModifier(id);
  }
});
function renderModelInfo(){
  if (!S.raw){ $('modelInfo').textContent = tr('no_model'); return; }
  $('modelInfo').innerHTML = tr('model_info',{name:S.demoKey ? tr('ex_'+S.demoKey) : S.name, tris:NF(S.raw.length/9),
    fin:S.dims.map(d=>NF(d)).join(' × ')});
}
function geometryPositions(geo){ const g = geo.index ? geo.toNonIndexed() : geo; return g.getAttribute('position').array; }
async function loadFile(f){
  if (!f) return;
  const buf = await f.arrayBuffer();
  try{
    if (/\.stl$/i.test(f.name)) setRaw(geometryPositions(new STLLoader().parse(buf)), f.name);
    else if (/\.obj$/i.test(f.name)){
      const obj = new OBJLoader().parse(new TextDecoder().decode(buf)); obj.updateMatrixWorld(true);
      // Copy with set(), never push(...array): spreading a big mesh overflows the call stack.
      const parts=[]; obj.traverse(c=>{ if(c.isMesh){ const g=(c.geometry.index?c.geometry.toNonIndexed():c.geometry.clone()); g.applyMatrix4(c.matrixWorld); parts.push(g.getAttribute('position').array); } });
      const all=new Float32Array(parts.reduce((n,a)=>n+a.length,0)); let at=0; for (const a of parts){ all.set(a,at); at+=a.length; }
      if (!all.length) throw new Error(tr('err_obj'));
      setRaw(all, f.name);
    } else throw new Error('STL / OBJ');
  }catch(err){ alert(tr('err_read')+err.message); }
}
$('file').onchange = async e=>{ await loadFile(e.target.files[0]); e.target.value=''; };
// Drag and drop anywhere in the window
let dragDepth = 0;
addEventListener('dragenter', e=>{ if ([...e.dataTransfer.types].includes('Files')){ dragDepth++; document.body.classList.add('dragging'); } });
addEventListener('dragleave', ()=>{ if (--dragDepth<=0){ dragDepth=0; document.body.classList.remove('dragging'); } });
addEventListener('dragover', e=>e.preventDefault());
addEventListener('drop', e=>{ e.preventDefault(); dragDepth=0; document.body.classList.remove('dragging'); loadFile(e.dataTransfer.files[0]); });

const EXAMPLES = {
  stone: { size:220, preset:{}, build(){
    const g = new THREE.SphereGeometry(1, 120, 80), p = g.getAttribute('position'), v = new THREE.Vector3();
    for (let i=0;i<p.count;i++){
      v.fromBufferAttribute(p,i);
      const r = 1 + 0.16*Math.sin(3*v.x+0.8)*Math.cos(2.2*v.z) + 0.08*Math.sin(5*v.y+1.3) + 0.05*Math.cos(7*v.x*v.z);
      p.setXYZ(i, v.x*r*1.45, v.z*r*1.0, (v.y*r+0.12*v.x*v.x)*0.85);
    }
    return g; },
    icon:'<path d="M10 34c-3-10 4-21 15-23 9-2 19 2 24 9 5 8 3 18-4 23-8 6-21 7-28 3-4-2-6-6-7-12z" fill="currentColor" opacity=".18" stroke="currentColor" stroke-width="2.5"/>' },
  vase: { size:220, preset:{hollow:true, wall:8, caps:1}, build(){
    const pts = [[0,0],[34,0],[44,10],[52,36],[50,62],[40,90],[29,110],[25,124],[30,136],[0,136]].map(([x,y])=>new THREE.Vector2(x,y));
    const g = new THREE.LatheGeometry(pts, 72); g.rotateX(Math.PI/2); return g; },
    icon:'<path d="M24 6h16v4c-1 4 1 8 5 13 6 8 7 20 1 29-2 3-4 4-6 4H24c-2 0-4-1-6-4-6-9-5-21 1-29 4-5 6-9 5-13z" fill="currentColor" opacity=".18" stroke="currentColor" stroke-width="2.5"/>' },
  knot: { size:200, preset:{}, build(){ return new THREE.TorusKnotGeometry(50, 16, 240, 28, 2, 3); },
    icon:'<path d="M32 8c10 0 16 10 10 20s-22 14-26 6 10-14 20-6 8 20-4 22-20-4-16-14 8-28 16-28z" fill="none" stroke="currentColor" stroke-width="4" stroke-linejoin="round"/>' },
};
function loadExample(k){
  const ex = EXAMPLES[k], keep = {material:P.material, thick:P.thick, thickPattern:P.thickPattern, thickA:P.thickA, thickB:P.thickB, kerf:P.kerf, sheetW:P.sheetW, sheetH:P.sheetH, guide:P.guide, tech:P.tech, twist:P.twist, pitch:P.pitch, slotFit:P.slotFit, mfg:{...(P.mfg||defaultMfg())}};
  Object.assign(P, DEFAULTS, keep, ex.preset);
  setRaw(geometryPositions(ex.build()), null, ex.size, k);
}
function renderExamples(){
  document.querySelectorAll('[data-examples]').forEach(box=>{
    box.innerHTML = Object.entries(EXAMPLES).map(([k,ex])=>`<button class="ex" data-ex="${k}"><svg viewBox="0 0 64 64" aria-hidden="true">${ex.icon}</svg>${tr('ex_'+k)}</button>`).join('');
  });
}
document.addEventListener('click', e=>{ const b=e.target.closest('[data-ex]'); if (b) loadExample(b.dataset.ex); });

// ---------- Start-up ----------
if (!CL || !CL.JS || !CL.JS.PolyTreeToExPolygons){ alert(tr('err_clipper')); }
function setLang(l){
  setLANG(l); try { localStorage.setItem('plyform.lang', l); } catch(e){}
  applyStatic(); renderModelInfo(); renderExamples(); renderHistory(); renderThemeBtn(); renderPanelBtn();
  renderTechs(); renderMaterial(); renderSheetsStage(); renderModifiers(); updateHint();
  if (S.pos){ renderStats(); renderList(); renderInspector(); renderSheets(); renderDiag(); updateGizmo(); }
  else $('sheetsHead').textContent = tr('sheets_none');
}
document.querySelectorAll('#langSeg button').forEach(b => b.onclick = () => setLang(b.dataset.lang));
applyTheme3D(); bindInputs(); syncInputs(); setLang(LANG); setStage('model'); setPanelOff(panelOff, false); setViewMode(viewMode, false);
window.__plyform = {S, P, H, setMaterial, setProcess, setMfg, setAxis, exportAll, zip, plateSTL, nudge, setTool, tc, sheetSVG, sheetDXF, setLang, loadExample, select, setOv, resetThickOverrides, addModifier, selectModifier, clearModifiers, undo, redo, view, applyTheme, openPalette, setViewMode, togglePanel, setPanelOff};   // console access for testing
// Direct links: ?lang=es&tech=waffle&example=stone&process=cnc
{
  const Q = new URLSearchParams(location.search);
  if (Q.get('lang')==='en' || Q.get('lang')==='es') setLang(Q.get('lang'));
  if (TECHS.some(([k,ok])=>ok && k===Q.get('tech'))) P.tech = Q.get('tech');
  const pr = Q.get('process');
  if (pr && PROCESSES.includes(pr)) setProcess(pr);
  if (EXAMPLES[Q.get('example')]) loadExample(Q.get('example'));
}

export { ACT, DEFAULTS, EXAMPLES, STAGES, applyTheme, closePalette, commands, cycleTheme, dragDepth, focusSetting, geometryPositions, hiddenByShow, loadExample, loadFile, maximize, norm, openPalette, overPane, palIdx, palItems, palMove, palReturn, palRun, prepareModel, renderExamples, renderModelInfo, renderPalette, renderStages, renderThemeBtn, setLang, setPanelOff, setRaw, setStage, setViewMode, themePref, togglePanel, work };
