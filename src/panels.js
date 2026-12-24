// Plyform — Status bar, diagnostics, slice list, inspector, sheets and file output.
// Copyright (C) 2026 Diego Navarro. Licensed under the GNU GPL v3 or later (see LICENSE and NOTICE).

import { STLExporter } from 'three/addons/exporters/STLExporter.js';
import * as THREE from 'three';
import { $, MATERIALS, MAT_FILE_TAG, P, S, isCNC, isInterlocking, isPrint, isUnfold, isWaffle } from './core.js';
import { NF, tr, trW } from './i18n.js';
import { bboxOf, exArea, exPaths, toMM } from './geometry.js';
import { sliceAx, sliceName } from './slicer.js';
import { baseName, download, sheetDXF, sheetSVG } from './export.js';
import { highlight, reduced, setHover, sgn, updateGizmo } from './viewer.js';
import { clearOv, disableAllModifiers, setMfg, setOv, setP } from './actions.js';

// ---------- Status bar and diagnostics ----------
function renderStats(){
  if (isUnfold() && S.unfold){
    $('stats').innerHTML = `<span>${tr('st_islands')} <b>${NF(S.unfold.islands.length)}</b></span>`+
      `<span>${tr('st_tris')} <b>${NF(S.unfold.faces)}</b></span>`+
      `<span>${tr('st_tabs')} <b>${NF(S.unfold.pairs)}</b></span>`+
      `<span>${tr('st_sheets')} <b>${NF(S.sheets.length)}</b></span>`+
      `<span>${tr('st_use')} <b>${NF(S.usage*100)} %</b></span>`+
      `<span>${tr('st_size')} <b>${NF(S.dims[0])} × ${NF(S.dims[1])} × ${NF(S.dims[2])} mm</b></span>`;
    return;
  }
  const act = S.slices.filter(s=>!s.removed && s.ex.length);
  const last = act[act.length-1], len = act.length ? (last.phys + (last.t || +P.thick) - act[0].phys) : 0;
  let st = `<span>${tr('st_slices')} <b>${NF(act.length)}</b></span><span>${tr('st_parts')} <b>${NF(S.pieces.length)}</b></span><span>${tr('st_sheets')} <b>${NF(S.sheets.length)}</b></span>`+
    `<span>${tr('st_use')} <b>${NF(S.usage*100)} %</b>${S.inHoles?` (${tr('st_inholes',{n:S.inHoles})})`:''}</span>`+
    `<span>${tr('st_size')} <b>${NF(isInterlocking() ? S.dims[0] : S.fdims[0])} × ${NF(isInterlocking() ? S.dims[1] : S.fdims[1])} × ${NF(isInterlocking() ? S.dims[2] : len)} mm</b></span>`;
  if (isInterlocking()) st += `<span>${tr('st_slots')} <b>${NF(S.slots)}</b></span>`;
  if (S.rodPts.length) st += `<span>${tr('st_rods')} <b>${S.rodPts.length} × Ø${NF(P.rodD,1)} × ${NF(S.rodLen)} mm</b> (${tr('st_rods_run',{a:S.rodRun[0].i+1,b:S.rodRun[1].i+1})})</span>`;
  $('stats').innerHTML = st;
}
const WSTAGE = {w_noslots:'slicing', w_limit:'slicing', w_open:'model', w_rod_gap:'assembly', w_rod_none:'assembly', w_rod_partial:'assembly', w_rod_short:'assembly', w_tiny:'slicing', w_over:'sheets', w_cnc_slot:'slicing', w_cnc_rod:'assembly', w_cnc_pocket:'slicing', w_tilt_angle:'slicing', w_csg_empty:'model', w_csg_open:'model', w_csg_err:'model', w_unfold_dense:'slicing'};
let FIX = [];
function fixesFor(w){
  const [k, v={}] = Array.isArray(w) ? w : [w];
  const f = [], add = (lab, fn) => f.push({lab, fn});
  if (k==='w_limit'){ const n=+(P.thick*2).toFixed(1); add(['fx_thick2',{n}], ()=>setP({thick:n}, ['h_fix',{w:['fx_thick2',{n}]}])); }
  if (k==='w_rod_gap' || k==='w_rod_none'){
    if (P.rodD>3){ const n=Math.max(3, P.rodD-2); add(['fx_rodD',{n}], ()=>setP({rodD:n}, ['h_fix',{w:['fx_rodD',{n}]}])); }
    if (P.hollow){ const n=Math.ceil(+P.rodD+10); if (n>P.wall) add(['fx_wall',{n}], ()=>setP({wall:n}, ['h_fix',{w:['fx_wall',{n}]}])); }
  }
  if (k==='w_rod_partial'){ const n=v.a; add(['fx_rods',{n}], ()=>setP({rods:String(n)}, ['h_fix',{w:['fx_rods',{n}]}])); }
  if (k==='w_noslots'){ const n=Math.max(5, Math.round(P.pitch/2)); add(['fx_pitch',{n}], ()=>setP({pitch:n}, ['h_fix',{w:['fx_pitch',{n}]}])); }
  if (k==='w_tiny' && v.at>=0) add(['fx_show'], ()=>select(v.at));
  if (k==='w_over'){
    if (v.fit && v.fit<1){ const n=Math.floor(P.size*v.fit*0.97); add(['fx_scale',{n}], ()=>setP({size:n}, ['h_fix',{w:['fx_scale',{n}]}])); }
    if (v.at>=0) add(['fx_show'], ()=>select(v.at));
  }
  if (k==='w_cnc_slot'){
    if (v.suggestD && v.suggestD < v.d){ const d=v.suggestD; add(['fx_cnc_tool',{d}], ()=>setMfg({toolDiameter:d}, ['h_fix',{w:['fx_cnc_tool',{d}]}])); }
    if (v.d - v.t <= 0.6 && v.d > v.t){ const fit=+(v.d - v.t).toFixed(2); add(['fx_cnc_fit',{f:fit}], ()=>setMfg({fitClearance:fit}, ['h_fix',{w:['fx_cnc_fit',{f:fit}]}])); }
  }
  if (k==='w_cnc_rod'){
    if (v.suggestD && v.suggestD < v.toolD){ const d=v.suggestD; add(['fx_cnc_tool',{d}], ()=>setMfg({toolDiameter:d}, ['h_fix',{w:['fx_cnc_tool',{d}]}])); }
    const n=Math.ceil(v.toolD); if (n > +P.rodD) add(['fx_rodD',{n}], ()=>setP({rodD:n}, ['h_fix',{w:['fx_rodD',{n}]}]));
  }
  if (k==='w_cnc_pocket'){
    if (v.suggestD && v.suggestD < v.d){ const d=v.suggestD; add(['fx_cnc_tool',{d}], ()=>setMfg({toolDiameter:d}, ['h_fix',{w:['fx_cnc_tool',{d}]}])); }
    if (P.hollow && +P.wall > 3){ const n=Math.max(2, Math.round(+P.wall - Math.max(1, v.d/2))); if (n < +P.wall) add(['fx_wall',{n}], ()=>setP({wall:n}, ['h_fix',{w:['fx_wall',{n}]}])); }
    if (v.at>=0) add(['fx_show'], ()=>select(v.at));
  }
  if (k==='w_tilt_angle'){
    if (P.tech==='waffle') add(['fx_tilt_45'], ()=>setP({wCrossAngle:45}, ['h_fix',{w:['fx_tilt_45']}]));
    else if (P.tech==='ribs') add(['fx_tilt_45'], ()=>setP({spineTilt:45}, ['h_fix',{w:['fx_tilt_45']}]));
  }
  if (k==='w_csg_empty' || k==='w_csg_err'){
    add(['fx_csg_disable'], disableAllModifiers);
  }
  if (k==='w_unfold_dense'){
    add(['fx_unfold_120'], ()=>setP({unfoldFaces:120}, ['h_fix',{w:['fx_unfold_120']}]));
  }
  return f;
}
function calloutHTML(w){
  const fx = fixesFor(w);
  return `<div class="callout" role="status">${trW(w)}${fx.length ? `<div class="fixes">${fx.map(x=>{ FIX.push(x.fn); return `<button class="btn" data-fix="${FIX.length-1}">${trW(x.lab)}</button>`; }).join('')}</div>` : ''}</div>`;
}
function renderDiag(){
  FIX = [];
  document.querySelectorAll('[data-warns]').forEach(box=>{
    box.innerHTML = S.warn.filter(w=>WSTAGE[Array.isArray(w)?w[0]:w]===box.dataset.warns).map(calloutHTML).join('');
  });
  const n = S.warn.length, b = $('btnDiag');
  b.className = 'btn diag ' + (n ? 'bad' : 'ok');
  b.innerHTML = n ? `⚠ ${tr('diag_n',{n})}` : `✓ ${tr('diag_ok')}`;
  b.style.display = S.pos ? '' : 'none';
  $('diagPop').innerHTML = `<h3>${tr('diag_title')}</h3>` + (n ? S.warn.map(calloutHTML).join('') : `<div class="hint">${tr('diag_ok')}</div>`);
  if (!n) $('diagPop').classList.remove('on');
}
document.addEventListener('click', e=>{
  const b = e.target.closest('[data-fix]'); if (b){ const fn = FIX[+b.dataset.fix]; if (fn) fn(); return; }
  if (!e.target.closest('#diagPop') && !e.target.closest('#btnDiag')) $('diagPop').classList.remove('on');
});
$('btnDiag').onclick = ()=> $('diagPop').classList.toggle('on');

// ---------- List and inspector ----------
function ovText(s){
  const o=s.ov, a=[];
  if (o.removed) a.push(tr('ov_removed'));
  if (o.thickness != null) a.push(tr('ov_thick',{t:NF(o.thickness,2)})+'*');
  else if (S.groups && S.groups.length > 1 && s.t) a.push(tr('ov_thick',{t:NF(s.t,2)}));
  if (+o.move) a.push(tr('ov_move',{n:sgn(+o.move)}));
  if (+o.dx) a.push(tr('ov_dx',{n:sgn(+o.dx)})); if (+o.dy) a.push(tr('ov_dy',{n:sgn(+o.dy)})); if (+o.rot) a.push(tr('ov_rot',{n:sgn(+o.rot)}));
  if (o.hollow==='yes') a.push(tr('ov_hollow')); if (o.hollow==='no') a.push(tr('ov_solid'));
  return a.join(', ');
}
function renderList(){
  $('listCount').textContent = `(${S.slices.length})`;
  if (isUnfold()){
    $('listBody').innerHTML = S.slices.map(s=>
      `<tr data-i="${s.i}" class="${S.selSet.has(s.i)?'on':''}"><td class="num">I${s.i+1}</td><td class="num">${s.facesCount}Δ</td><td class="num">${s.tabsCount}</td><td class="mod">${NF(s.area)} mm²</td></tr>`).join('');
    return;
  }
  $('listBody').innerHTML = S.slices.map(s=>
    `<tr data-i="${s.i}" class="${S.selSet.has(s.i)?'on':''}"><td class="num ${s.removed?'gone':''}">${sliceName(s)}</td><td class="num">${sliceAx(s)} ${NF(s.h,1)}</td><td class="num">${s.removed?'—':s.ex.length}</td><td class="mod">${ovText(s)}</td></tr>`).join('');
}
$('listBody').addEventListener('click', e=>{ const r=e.target.closest('tr'); if (r) select(+r.dataset.i, {range:e.shiftKey, add:e.ctrlKey||e.metaKey, from:'list'}); });
$('listBody').addEventListener('mouseover', e=>{ const r=e.target.closest('tr'); if (r) setHover(+r.dataset.i); });
$('listBody').addEventListener('mouseleave', ()=>setHover(-1));
function syncList(){
  $('listBody').querySelectorAll('tr').forEach(r=>r.classList.toggle('on', S.selSet.has(+r.dataset.i)));
  const r = $('listBody').querySelector(`tr[data-i="${S.sel}"]`); if (r) r.scrollIntoView({block:'nearest'});
}
function renderInspector(){
  const box = $('insp'), ids = [...S.selSet].sort((a,b)=>a-b);
  if (!ids.length || !S.slices.length){ box.innerHTML=''; return; }
  const one = ids.length===1, s = S.slices[ids[0]], ovs = ids.map(i=>S.ov[i]||{});
  if (isUnfold()){
    box.innerHTML = `<header><h2>${one?tr('sel_island',{i:s.i+1}):tr('sel_multi',{n:ids.length})}</h2><button class="btn ghost icon" id="iClose" title="${tr('close')}" aria-label="${tr('close')}">✕</button></header>
      ${one?`<div class="hint num">${tr('sel_island_info',{f:s.facesCount, t:s.tabsCount, a:NF(s.area)})}</div>`:''}
      <div class="navrow"><button class="btn" id="iPrev">${tr('prev')}</button><button class="btn" id="iNext">${tr('next')}</button></div>`;
    $('iClose').onclick = () => select(-1);
    $('iPrev').onclick = () => select(Math.max(0, (one?s.i:ids[0])-1));
    $('iNext').onclick = () => select(Math.min(S.slices.length-1, (one?s.i:ids[ids.length-1])+1));
    return;
  }
  const same = f => ovs.every(o=>f(o)===f(ovs[0])) ? f(ovs[0]) : undefined;
  const hol = same(o=>o.hollow||''), rem = same(o=>!!o.removed), dx = same(o=>+o.dx||0), dy = same(o=>+o.dy||0), rt = same(o=>+o.rot||0), mv = +(S.ov[ids[0]]||{}).move||0;
  const thOv = same(o=>o.thickness!=null ? +o.thickness : null);
  const thEff = same(o=>o.thickness!=null ? +o.thickness : (S.slices[ids[0]].t||+P.thick));
  const matThicks = (MATERIALS[P.material]||MATERIALS.mdf).thick;
  const contiguous = ids[ids.length-1]-ids[0] === ids.length-1, base = ids[0]===0;
  const title = one ? `${tr(s.fam?'sel_rib':'sel_title',{i:sliceName(s)})} <span class="hint" style="font-weight:400">${tr('sel_of',{n:S.slices.length})}</span>`
                    : `${tr('sel_multi',{n:ids.length})}${contiguous?` <span class="hint" style="font-weight:400">${tr('sel_range',{a:ids[0]+1,b:ids[ids.length-1]+1})}</span>`:''}`;
  const area = one ? s.ex.reduce((a,e)=>a+exArea(e),0) : 0;
  const st = (id, val, unit, dis) => `<span class="stepper"><button class="btn" data-stp="${id}" data-d="-1" aria-label="−1" ${dis?'disabled':''}>−</button><input id="${id}" type="number" step="0.5" ${val===undefined?`class="mixed" placeholder="${tr('mixed')}" value=""`:`value="${val}"`} ${dis?'disabled':''}><button class="btn" data-stp="${id}" data-d="1" aria-label="+1" ${dis?'disabled':''}>+</button><span class="unit">${unit}</span></span>`;
  box.innerHTML = `<header><h2>${title}</h2><button class="btn ghost icon" id="iClose" title="${tr('close')}" aria-label="${tr('close')}">✕</button></header>
    ${one ? `<div class="hint num">${tr('sel_info_t',{ax:sliceAx(s),h:NF(s.h,1),t:NF(s.t||+P.thick,2),n:s.ex.length,a:NF(area)})}</div>` : ''}
    ${isInterlocking() ? (s.fam==='BASE' ? '' : `<div class="grp"><h3>${tr('mv_title')}</h3>
      <div class="help">${tr('w_insp')}</div>
      <div class="row"><label for="iMove">↕ ${tr('mv_axis')}</label>${st('iMove', mv, 'mm', false)}</div>
    </div>`) : `<div class="grp"><h3>${tr('mv_title')}</h3>
      <div class="help">${tr('mv_help')}</div>
      <div class="row"><label for="iMove">↕ ${tr('mv_axis')}</label>${st('iMove', mv, 'mm', base)}</div>
      <div class="help">${base ? tr('mv_first') : tr('mv_axis_h')}</div>
      <div class="row"><label for="iDx">${tr('mv_x')}</label>${st('iDx', dx, 'mm')}</div>
      <div class="row"><label for="iDy">${tr('mv_y')}</label>${st('iDy', dy, 'mm')}</div>
      <div class="row"><label for="iRot">⟳ ${tr('mv_rot')}</label>${st('iRot', rt, '°')}</div>
    </div>`}
    <div class="grp"><h3>${tr('sh_title')}</h3>
      <div class="row"><label for="iThick">${tr('sel_thick')}</label><span><input id="iThick" type="number" min="0.3" step="0.1" style="width:72px" ${thOv===undefined?`class="mixed" placeholder="${tr('mixed')}" value=""`:`value="${thOv===null?'':thOv}" placeholder="${one?NF(s.t||+P.thick,2):tr('sel_thick_auto')}"`}><span class="unit">mm</span></span></div>
      <div class="chips" id="iThickChips"><button class="chip ${thOv===null?'on':''}" data-ithick="">${tr('sel_thick_auto')}</button>${matThicks.map(v=>`<button class="chip ${thOv===v?'on':''}" data-ithick="${v}">${NF(v,1)} mm</button>`).join('')}</div>
      ${isInterlocking() ? '' : `<div class="row"><label>${tr('sel_hollow')}</label><div class="seg" id="iHol" role="group" aria-label="${tr('sel_hollow')}">
        ${[['','sel_h_auto'],['yes','sel_h_yes'],['no','sel_h_no']].map(([v,k])=>`<button data-v="${v}" class="${hol===v?'on':''}" aria-pressed="${hol===v}">${tr(k)}</button>`).join('')}</div></div>`}
      <label class="check"><input type="checkbox" id="iRem" ${rem?'checked':''}> ${tr('sel_remove')}</label>
    </div>
    <div class="navrow"><button class="btn" id="iPrev">${tr('prev')}</button><button class="btn" id="iNext">${tr('next')}</button></div>
    <div class="navrow"><button class="btn" id="iClear" ${ids.some(i=>S.ov[i])?'':'disabled'}>${tr('clear')}</button></div>`;
  if (rem===undefined) $('iRem').indeterminate = true;
  const bindNum = (id, field, tgt) => { const el=$(id); if (!el || el.disabled) return;
    el.oninput = () => { const v=parseFloat(el.value); if (isFinite(v)) setOv(field, Math.round(v*10)/10, tgt, 'ov:'+field+':'+tgt.join(',')); };
    el.onchange = () => renderInspector(); };
  bindNum('iMove','move',[ids[0]]); bindNum('iDx','dx',ids); bindNum('iDy','dy',ids); bindNum('iRot','rot',ids);
  const it = $('iThick');
  if (it){
    it.oninput = () => {
      if (it.value.trim()===''){ setOv('thickness', null, ids, 'ov:thickness:'+ids.join(',')); return; }
      const v = parseFloat(it.value); if (isFinite(v) && v>=0.3) setOv('thickness', Math.round(v*1000)/1000, ids, 'ov:thickness:'+ids.join(','));
    };
    it.onchange = () => renderInspector();
  }
  box.querySelectorAll('[data-ithick]').forEach(b=> b.onclick = ()=>{
    const v = b.dataset.ithick === '' ? null : +b.dataset.ithick;
    setOv('thickness', v, ids);
  });
  box.querySelectorAll('[data-stp]').forEach(b=> b.onclick = e => { const el=$(b.dataset.stp); el.value = Math.round(((parseFloat(el.value)||0) + (+b.dataset.d)*(e.shiftKey?10:1))*10)/10; el.dispatchEvent(new Event('input')); });
  if ($('iHol')) $('iHol').querySelectorAll('button').forEach(b=> b.onclick = ()=> setOv('hollow', b.dataset.v, ids));
  $('iRem').onchange = e => setOv('removed', e.target.checked, ids);
  $('iClear').onclick = () => clearOv(ids);
  $('iClose').onclick = () => select(-1);
  $('iPrev').onclick = () => select(Math.max(0, (one?s.i:ids[0])-1));
  $('iNext').onclick = () => select(Math.min(S.slices.length-1, (one?s.i:ids[ids.length-1])+1));
}
function select(i, o={}){
  const n = S.slices.length;
  if (i<0 || i>=n){ S.selSet.clear(); S.sel=-1; S.anchor=-1; }
  else if (o.range && S.anchor>=0){ S.selSet = new Set(); const [a,b]=[Math.min(S.anchor,i), Math.max(S.anchor,i)]; for (let j=a;j<=b;j++) S.selSet.add(j); S.sel=i; }
  else if (o.add){ if (S.selSet.has(i)) S.selSet.delete(i); else S.selSet.add(i); S.sel = S.selSet.has(i) ? i : (S.selSet.size ? Math.max(...S.selSet) : -1); S.anchor=i; }
  else { S.selSet = new Set([i]); S.sel=i; S.anchor=i; }
  document.body.classList.toggle('hasSel', S.selSet.size>0);
  highlight(); renderInspector(); syncList(); updateGizmo();
  if (S.sel>=0 && o.from!=='sheets'){ const p = document.querySelector(`#vsheets path.pc[data-slice="${S.sel}"]`); if (p) p.scrollIntoView({block:'nearest', inline:'nearest', behavior: reduced?'auto':'smooth'}); }
}

// ---------- Sheets ----------
function renderSheets(){
  const pr = isPrint();
  $('sheetsHead').textContent = S.sheets.length ? tr(pr?'plates_head':'sheets_head',{n:S.sheets.length,w:NF(P.sheetW),h:NF(P.sheetH)}) : tr('sheets_none');
  let h = isUnfold() ? `<div class="legend"><span><span class="sw" style="border-color:#e00"></span>${tr('leg_cut')}</span><span><span class="sw" style="border-color:#009e73;border-top-style:dashed"></span>${tr('leg_mountain')}</span><span><span class="sw" style="border-color:#0055ff;border-top-style:dotted"></span>${tr('leg_valley')}</span><span><span class="sw" style="border-color:var(--ink)"></span>${tr('leg_unfold_txt')}</span></div>`
    : pr ? '' : `<div class="legend"><span><span class="sw" style="border-color:#e00"></span>${tr('leg_cut_outer')}</span><span><span class="sw" style="border-color:#c026d3"></span>${tr('leg_cut_inner')}</span><span><span class="sw" style="border-color:#33f"></span>${tr('leg_score')}</span><span><span class="sw" style="border-color:var(--ink)"></span>${tr('leg_engrave')}</span></div>`;
  if (!isUnfold() && S.groups && S.groups.length){
    h += `<div class="groups-bar">` + S.groups.map(g=>`<span class="grp-chip">${tr('group_chip',{m:tr('mat_'+g.materialId), t:NF(g.thickness,2), s:g.sheets, u:NF(g.usage*100,0)})}</span>`).join('') + `</div>`;
  }
  S.sheets.forEach((sh,i)=>{
    const mName = tr('mat_' + (sh.materialId || P.material));
    const tLabel = NF(sh.thickness || +P.thick, 2);
    const title = isUnfold() ? `${tr('sheet_n',{i:i+1})} · Papercraft` : tr(pr?'plate_n_grp':'sheet_n_grp',{i:i+1, m:mName, t:tLabel});
    const usePct = sh.usage != null ? ` · ${NF(sh.usage*100,0)} %` : '';
    h += `<div class="sheet" data-sheet="${i}"><header><b>${title}</b><span class="hint">${tr('parts_n',{n:sh.pieces.length})}${usePct}</span>
      ${pr ? `<button class="btn" data-stl="${i}">STL</button>` : `<button class="btn" data-svg="${i}">SVG</button><button class="btn" data-dxf="${i}">DXF</button>`}</header>${sheetSVG(sh,true)}</div>`;
  });
  $('vsheets').innerHTML = h;
  highlight();
}
const pad = (i,n=2) => String(i+1).padStart(n,'0');
const matTag = id => MAT_FILE_TAG[id] || String(id||'MAT').replace(/[^\w]+/g,'');
const thickTag = t => String(Math.round((+t||0)*1000)/1000).replace('.', 'p');
const sheetFile = i => {
  const sh = S.sheets[i];
  const suffix = sh ? `_${matTag(sh.materialId)}-${thickTag(sh.thickness)}mm` : '';
  return `${tr('file_sheet')}-${pad(i)}${suffix}`;
};
const plateFile = i => {
  const sh = S.sheets[i];
  const suffix = sh ? `_${matTag(sh.materialId)}-${thickTag(sh.thickness)}mm` : '';
  return `${tr('file_plate')}-${pad(i)}${suffix}`;
};
// Uncompressed ZIP (a single file instead of many downloads)
const CRC = (()=>{ const t=new Uint32Array(256); for (let n=0;n<256;n++){ let c=n; for (let k=0;k<8;k++) c = c&1 ? 0xEDB88320^(c>>>1) : c>>>1; t[n]=c>>>0; } return t; })();
function crc32(u8){ let c=0xFFFFFFFF; for (let i=0;i<u8.length;i++) c = CRC[(c^u8[i])&255]^(c>>>8); return (c^0xFFFFFFFF)>>>0; }
function zip(files){
  const enc = new TextEncoder(), parts = [], central = []; let off = 0;
  for (const f of files){
    const name = enc.encode(f.name);
    const data = typeof f.data==='string' ? enc.encode(f.data) : f.data instanceof DataView ? new Uint8Array(f.data.buffer, f.data.byteOffset, f.data.byteLength) : f.data;
    const crc = crc32(data), h = new DataView(new ArrayBuffer(30)), c = new DataView(new ArrayBuffer(46));
    h.setUint32(0,0x04034b50,true); h.setUint16(4,20,true); h.setUint16(6,0x0800,true); h.setUint16(12,0x21,true);
    h.setUint32(14,crc,true); h.setUint32(18,data.length,true); h.setUint32(22,data.length,true); h.setUint16(26,name.length,true);
    c.setUint32(0,0x02014b50,true); c.setUint16(4,20,true); c.setUint16(6,20,true); c.setUint16(8,0x0800,true); c.setUint16(14,0x21,true);
    c.setUint32(16,crc,true); c.setUint32(20,data.length,true); c.setUint32(24,data.length,true); c.setUint16(28,name.length,true); c.setUint32(42,off,true);
    parts.push(new Uint8Array(h.buffer), name, data); central.push(new Uint8Array(c.buffer), name);
    off += 30 + name.length + data.length;
  }
  const size = central.reduce((a,b)=>a+b.length,0), e = new DataView(new ArrayBuffer(22));
  e.setUint32(0,0x06054b50,true); e.setUint16(8,files.length,true); e.setUint16(10,files.length,true); e.setUint32(12,size,true); e.setUint32(16,off,true);
  return new Blob([...parts, ...central, new Uint8Array(e.buffer)], {type:'application/zip'});
}
function downloadBlob(name, blob){
  const a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download=name; a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href), 4000);
}
// STL: each part is extruded to the material thickness
function ringsShape(rings){
  const V = r => r.map(([x,y])=>new THREE.Vector2(x,y)), sh = new THREE.Shape(V(rings[0]));
  for (const r of rings.slice(1)) sh.holes.push(new THREE.Path(V(r)));
  return sh;
}
function stlOf(items, fallbackThick){
  const g = new THREE.Group();
  for (const it of items){
    const shape = it.shape || it;
    const depth = it.thick != null ? +it.thick : (+fallbackThick || +P.thick);
    g.add(new THREE.Mesh(new THREE.ExtrudeGeometry(shape, {depth, bevelEnabled:false, curveSegments:1})));
  }
  g.updateMatrixWorld(true);
  const dv = new STLExporter().parse(g, {binary:true});
  g.traverse(c=>{ if (c.geometry) c.geometry.dispose(); });
  return dv;
}
const plateSTL = sh => stlOf(sh.pieces.map(p=>({shape:ringsShape(p.rings), thick:p.thick || sh.thickness || +P.thick})));
function sliceSTL(s){
  const all = s.ex.map(e=>exPaths([e]).map(toMM)), [x0,y0] = bboxOf(all.flatMap(r=>r[0]));
  return stlOf(all.map(rs=>({shape:ringsShape(rs.map(r=>r.map(([x,y])=>[x-x0,y-y0]))), thick:s.t || +P.thick})));
}
function exportAll(kind){
  if (!S.sheets.length) return;
  const b = baseName();
  if (kind==='stl') return downloadBlob(`${b}_${tr('file_plate')}_stl.zip`, zip(S.sheets.map((sh,i)=>({name:plateFile(i)+'.stl', data:plateSTL(sh)}))));
  if (kind==='stlSlices') return downloadBlob(`${b}_${tr('file_slice')}_stl.zip`, zip(S.slices.filter(s=>!s.removed && s.ex.length).map(s=>({name:`${b}_${tr('file_slice')}${pad(s.i,3)}.stl`, data:sliceSTL(s)}))));
  downloadBlob(`${b}_${kind}.zip`, zip(S.sheets.map((sh,i)=>({name:sheetFile(i)+'.'+kind, data: kind==='dxf' ? sheetDXF(sh) : sheetSVG(sh,false)}))));
}
const VS = $('vsheets');
VS.addEventListener('click', e=>{
  const sv = e.target.closest('[data-svg]'), dx = e.target.closest('[data-dxf]');
  if (sv){ const i=+sv.dataset.svg; download(sheetFile(i)+'.svg', sheetSVG(S.sheets[i],false), 'image/svg+xml'); return; }
  if (dx){ const i=+dx.dataset.dxf; download(sheetFile(i)+'.dxf', sheetDXF(S.sheets[i]), 'application/dxf'); return; }
  const sl = e.target.closest('[data-stl]'); if (sl){ const i=+sl.dataset.stl; downloadBlob(plateFile(i)+'.stl', new Blob([plateSTL(S.sheets[i])], {type:'model/stl'})); return; }
  const p = e.target.closest('path.pc'); if (p) select(+p.dataset.slice, {range:e.shiftKey, add:e.ctrlKey||e.metaKey, from:'sheets'});
});
VS.addEventListener('mouseover', e=>{
  const p = e.target.closest('path.pc'), hi = $('hoverInfo');
  if (!p){ setHover(-1); hi.style.display='none'; return; }
  setHover(+p.dataset.slice);
  const sh = S.sheets[+p.closest('[data-sheet]').dataset.sheet], pc = sh && sh.pieces[+p.dataset.k];
  if (pc){
    hi.textContent = isUnfold() ? `${pc.label} · ${NF(pc.area)} mm²` : tr('hover_part',{l:pc.label, s:pc.slice+1, a:NF(pc.area)});
    hi.style.display='block';
  }
});
VS.addEventListener('mouseleave', ()=>{ setHover(-1); $('hoverInfo').style.display='none'; });

export { CRC, FIX, VS, WSTAGE, calloutHTML, crc32, downloadBlob, exportAll, fixesFor, ovText, pad, plateFile, plateSTL, renderDiag, renderInspector, renderList, renderSheets, renderStats, ringsShape, select, sheetFile, sliceSTL, stlOf, syncList, zip };
