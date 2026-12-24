// Plyform — 3D view, selection and the move / rotate tools.
// Copyright (C) 2026 Diego Navarro. Licensed under the GNU GPL v3 or later (see LICENSE and NOTICE).

import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import * as THREE from 'three';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { $, MATERIALS, P, S, isInterlocking, isUnfold, isWaffle } from './core.js';
import { NF, tr } from './i18n.js';
import { bboxOf, frameMatrix, toMM } from './geometry.js';
import { mutate, updateModifierTransform } from './actions.js';
import { modifierMatrix, modifierPrimitiveGeo } from './modifiers.js';
import { select } from './panels.js';

// ---------- 3D scene ----------
const host = $('v3d');
const renderer = new THREE.WebGLRenderer({antialias:true});
renderer.setPixelRatio(Math.min(devicePixelRatio,2));
host.appendChild(renderer.domElement);
renderer.domElement.tabIndex = -1;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(40, 1, 1, 1e5);
const controls = new OrbitControls(camera, renderer.domElement); controls.enableDamping = true;
scene.add(new THREE.HemisphereLight(0xffffff, 0x8a7a66, 1.6));
const sun = new THREE.DirectionalLight(0xffffff, 1.8); sun.position.set(1,2,1.5); scene.add(sun);
const root = new THREE.Group(); root.rotation.x = -Math.PI/2; scene.add(root);   // Z-up model
let grid = null, gridScale = 0.2;
const matBase = new THREE.MeshStandardMaterial({color:0xc79b6b, roughness:.85});
const matSel  = new THREE.MeshStandardMaterial({color:0x3767d1, roughness:.6});
const matHov  = new THREE.MeshStandardMaterial({color:0x9db7ec, roughness:.8});
const matEdge = new THREE.LineBasicMaterial({color:0x6b5137});
const matRod  = new THREE.MeshStandardMaterial({color:0x8f8a84, metalness:.4, roughness:.5});
let sliceObjs = [], sliceById = new Map(), ghost = null, rodObjs = [], modObjs = [], unfoldObj = null;
const PAL_ISLANDS = [0xd4b483, 0xb6c8d8, 0xc9b4cf, 0xbad1b0, 0xdfb9a0, 0xc7c3a8, 0xa8c8c5, 0xd8b5be];
const matModSub = new THREE.MeshBasicMaterial({color:0xdc2626, transparent:true, opacity:0.16, depthWrite:false, side:THREE.DoubleSide});
const matModSubSel = new THREE.MeshBasicMaterial({color:0xdc2626, transparent:true, opacity:0.28, depthWrite:false, side:THREE.DoubleSide});
const matModAdd = new THREE.MeshBasicMaterial({color:0x059669, transparent:true, opacity:0.18, depthWrite:false, side:THREE.DoubleSide});
const matModAddSel = new THREE.MeshBasicMaterial({color:0x059669, transparent:true, opacity:0.32, depthWrite:false, side:THREE.DoubleSide});
const matModWireSub = new THREE.LineBasicMaterial({color:0xef4444});
const matModWireAdd = new THREE.LineBasicMaterial({color:0x10b981});
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

function applyTheme3D(){
  const dark = document.documentElement.dataset.theme==='dark';
  scene.background = new THREE.Color(dark ? '#1f1d1a' : '#ece7df');
  if (grid){ scene.remove(grid); grid.geometry.dispose(); }
  grid = new THREE.GridHelper(1000, 40, dark?0x4d463f:0xc9c0b2, dark?0x2e2b27:0xdcd5ca); grid.scale.setScalar(gridScale); scene.add(grid);
  matEdge.color.set(dark ? 0x3b2c1f : 0x6b5137);
}
function applyMaterialLook(){
  const M = MATERIALS[P.material] || MATERIALS.mdf;
  matBase.color.set(M.color); matBase.transparent = !!M.opacity; matBase.opacity = M.opacity || 1; matBase.needsUpdate = true;
  const vs = $('vsheets'); vs.style.setProperty('--paper', M.paper); vs.style.setProperty('--piece', M.piece);
}
function build3D(){
  for (const o of [...sliceObjs, ...rodObjs]){ o.traverse(c=>{ if(c.geometry) c.geometry.dispose(); }); root.remove(o); }
  sliceObjs=[]; rodObjs=[]; sliceById.clear();
  if (unfoldObj){ unfoldObj.traverse(c=>{ if(c.geometry) c.geometry.dispose(); if(c.isMesh && c.material && c.material.dispose) c.material.dispose(); }); root.remove(unfoldObj); unfoldObj = null; }
  if (isUnfold() && S.unfold){
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(S.unfold.previewPos.slice(), 3));
    geo.computeVertexNormals();
    const colors = new Float32Array(S.unfold.faces * 9);
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const mat = new THREE.MeshStandardMaterial({vertexColors:true, roughness:0.78, flatShading:true, side:THREE.DoubleSide});
    const mesh = new THREE.Mesh(geo, mat);
    mesh.userData.unfold = true;
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 1), matEdge);
    const g = new THREE.Group();
    g.add(mesh); g.add(edges);
    root.add(g); unfoldObj = g; sliceObjs.push(g);
    updateGhost(); highlight();
    root.position.set(0,0,0); root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(g);
    if (!box.isEmpty()){
      const c = box.getCenter(new THREE.Vector3());
      root.position.set(-c.x, -box.min.y, -c.z); root.updateMatrixWorld(true);
      const size = box.getSize(new THREE.Vector3()).length();
      gridScale = Math.max(size*1.6, 200)/1000; grid.scale.setScalar(gridScale);
      if (S.fitCam){ view('iso', true); S.fitCam=false; }
    }
    return;
  }
  const B=frameMatrix();
  for (const s of S.slices){
    if (s.removed || !s.ex.length) continue;
    const ti = s.t || +P.thick;
    const g = new THREE.Group(); g.userData.slice = s.i;
    for (const e of s.ex){
      const toV = path => toMM(path).map(([x,y])=>new THREE.Vector2(x,y));
      const shape = new THREE.Shape(toV(e.outer));
      for (const h of e.holes) shape.holes.push(new THREE.Path(toV(h)));
      const geo = new THREE.ExtrudeGeometry(shape, {depth:ti, bevelEnabled:false, curveSegments:1});
      geo.applyMatrix4(new THREE.Matrix4().makeTranslation(0,0,s.phys)); geo.applyMatrix4(s.fr ? frameMatrix(s.fr) : B);
      const mesh = new THREE.Mesh(geo, matBase); mesh.userData.slice = s.i;
      g.add(mesh);
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 30), matEdge); edges.userData.slice = s.i; g.add(edges);
    }
    root.add(g); sliceObjs.push(g); sliceById.set(s.i, g);
  }
  if (S.rodPts.length){
    const z0 = S.rodRun[0].phys, last = S.rodRun[1], z1 = last.phys + (last.t || +P.thick);
    for (const [x,y] of S.rodPts){
      const geo = new THREE.CylinderGeometry(P.rodD/2*0.96, P.rodD/2*0.96, z1-z0, 20);
      geo.rotateX(Math.PI/2); geo.translate(x, y, (z0+z1)/2); geo.applyMatrix4(B);
      const m = new THREE.Mesh(geo, matRod); root.add(m); rodObjs.push(m);
    }
  }
  updateGhost(); highlight();
  // Center the assembly on the grid
  root.position.set(0,0,0); root.updateMatrixWorld(true);
  const box = new THREE.Box3(); sliceObjs.forEach(o=>box.expandByObject(o));
  if (!box.isEmpty()){
    const c = box.getCenter(new THREE.Vector3());
    root.position.set(-c.x, -box.min.y, -c.z); root.updateMatrixWorld(true);
    const size = box.getSize(new THREE.Vector3()).length();
    gridScale = Math.max(size*1.6, 200)/1000; grid.scale.setScalar(gridScale);
    if (S.fitCam){ view('iso', true); S.fitCam=false; }
  }
}
function buildModPreviews(){
  for (const o of modObjs){ o.traverse(c=>{ if (c.geometry) c.geometry.dispose(); }); root.remove(o); }
  modObjs = [];
  if (!S.mods || !S.mods.length) return;
  for (const mod of S.mods){
    if (!mod.enabled) continue;
    const isSel = mod.id === S.modSel;
    const isAdd = mod.op === 'union';
    const geo = modifierPrimitiveGeo(mod);
    const g = new THREE.Group();
    g.userData.modId = mod.id;
    g.applyMatrix4(modifierMatrix(mod));
    const mesh = new THREE.Mesh(geo, isAdd ? (isSel?matModAddSel:matModAdd) : (isSel?matModSubSel:matModSub));
    g.add(mesh);
    const wire = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 25), isAdd ? matModWireAdd : matModWireSub);
    g.add(wire);
    root.add(g); modObjs.push(g);
  }
}
function updateGhost(){
  if (ghost){ ghost.geometry.dispose(); root.remove(ghost); ghost=null; }
  if (!$('ghost').checked || !(S.basePos || S.pos)) return;
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(S.basePos || S.pos),3));
  ghost = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({color:0x2a6fdb, wireframe:true, transparent:true, opacity:.18}));
  root.add(ghost);
}
function highlight(){
  if (isUnfold() && unfoldObj && S.unfold){
    const mesh = unfoldObj.children[0];
    const colAttr = mesh.geometry.getAttribute('color');
    const c = new THREE.Color();
    const f2i = S.unfold.faceToIsland;
    for (let fi = 0; fi < S.unfold.faces; fi++){
      const isl = f2i[fi];
      const hex = S.selSet.has(isl) ? 0x3767d1 : isl === S.hov ? 0x9db7ec : PAL_ISLANDS[isl % PAL_ISLANDS.length];
      c.setHex(hex);
      const o = fi * 3;
      colAttr.setXYZ(o, c.r, c.g, c.b);
      colAttr.setXYZ(o+1, c.r, c.g, c.b);
      colAttr.setXYZ(o+2, c.r, c.g, c.b);
    }
    colAttr.needsUpdate = true;
  } else {
    for (const g of sliceObjs){
      const i = g.userData.slice, m = S.selSet.has(i) ? matSel : i===S.hov ? matHov : matBase;
      g.children.forEach(c=>{ if (c.isMesh) c.material = m; });
    }
  }
  document.querySelectorAll('#vsheets path.pc').forEach(p=>{
    const i = +p.dataset.slice; p.classList.toggle('sel', S.selSet.has(i)); p.classList.toggle('hov', i===S.hov && !S.selSet.has(i));
  });
}

// Camera: framing and views (with short transition)
let tween = null;
function view(kind, instant){
  const box = new THREE.Box3(); sliceObjs.forEach(o=>box.expandByObject(o)); if (box.isEmpty()) return;
  const c = box.getCenter(new THREE.Vector3()), r = box.getSize(new THREE.Vector3()).length()/2;
  const dirs = {iso:[0.9,0.7,1.0], front:[0,0.12,1], top:[0,1,0.002]};
  const d = kind==='fit' ? camera.position.clone().sub(controls.target).normalize() : new THREE.Vector3(...dirs[kind]).normalize();
  const vf = camera.fov*Math.PI/180, hf = 2*Math.atan(Math.tan(vf/2)*camera.aspect);
  const dist = r/Math.sin(Math.min(vf,hf)/2)*1.02;
  camera.near = Math.max(0.1, r/200); camera.far = r*200; camera.updateProjectionMatrix();
  const pos = c.clone().add(d.multiplyScalar(dist));
  if (instant || reduced){ tween=null; camera.position.copy(pos); controls.target.copy(c); controls.update(); }
  else tween = {p0:camera.position.clone(), q0:controls.target.clone(), p1:pos, q1:c, s:performance.now()};
}
function resize(){
  const r = host.getBoundingClientRect();
  const w = Math.floor(r.width), h = Math.floor(r.height);
  if (w <= 0 || h <= 0) return;
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.render(scene, camera);
}
new ResizeObserver(resize).observe(host);
const v3 = new THREE.Vector3();
function toScreen(localPt){
  v3.copy(localPt).applyMatrix4(root.matrixWorld).project(camera);
  const r = renderer.domElement.getBoundingClientRect();
  return [(v3.x+1)/2*r.width, (1-v3.y)/2*r.height];
}
(function loop(now){
  requestAnimationFrame(loop);
  if (tween){ const k=Math.min(1,(performance.now()-tween.s)/280), e=1-(1-k)**3;
    camera.position.lerpVectors(tween.p0,tween.p1,e); controls.target.lerpVectors(tween.q0,tween.q1,e); if (k>=1) tween=null; }
  controls.update(); renderer.render(scene,camera);
  if (S.readout){ const [x,y]=toScreen(pivot.position); const d=$('dim'); d.style.left=x+'px'; d.style.top=y+'px'; }
})();

// ---------- Move and rotate slices (by dragging the piece, with the tool, or with numbers) ----------
const pivot = new THREE.Object3D(); root.add(pivot);
const tc = new TransformControls(camera, renderer.domElement);
const tcHelper = tc.getHelper ? tc.getHelper() : tc; scene.add(tcHelper);
tc.setSpace('local'); tc.setSize(0.85); tc.setTranslationSnap(0.5); tc.setRotationSnap(THREE.MathUtils.degToRad(1));
let gz = null, pdrag = null;
const sgn = x => (x>0?'+':x<0?'−':'') + NF(Math.abs(x),1);
const r1 = x => Math.round(x*10)/10;
function selIds(){ return [...S.selSet].filter(i=>S.slices[i] && !S.slices[i].removed && S.slices[i].ex.length).sort((a,b)=>a-b); }
const labOv = (wk, ids) => ids.length===1 ? ['h_ov',{wk, i:ids[0]+1}] : ['h_ovm',{wk, n:ids.length}];
function updateHint(){ $('hint3d').textContent = tr(isUnfold() ? 'hint3d_u' : isInterlocking() ? 'hint3d_w' : 'hint3d'); }
function activeFrameOf(ids){
  const f = ids.length ? S.slices[ids[0]] : null;
  return (f && f.fr) ? f.fr : S.frame;
}
function updateGizmo(){
  $('bMove').classList.toggle('on', S.tmode==='translate'); $('bRot').classList.toggle('on', S.tmode==='rotate');
  const bs = $('bScale');
  if (bs){ bs.style.display = S.modSel ? '' : 'none'; bs.classList.toggle('on', S.tmode==='scale'); }
  updateHint();
  if (gz || pdrag) return;
  // Modifier gizmo (W move, E rotate, R scale)
  if (S.modSel){
    const mod = (S.mods||[]).find(m=>m.id===S.modSel && m.enabled);
    if (!mod){ tc.detach(); tcHelper.visible = false; return; }
    pivot.position.set(+mod.pos[0]||0, +mod.pos[1]||0, +mod.pos[2]||0);
    pivot.rotation.set(THREE.MathUtils.degToRad(+mod.rot[0]||0), THREE.MathUtils.degToRad(+mod.rot[1]||0), THREE.MathUtils.degToRad(+mod.rot[2]||0), 'XYZ');
    pivot.scale.set(1, 1, 1);
    tc.setMode(S.tmode);
    tc.showX = tc.showY = tc.showZ = true;
    tc.attach(pivot); tcHelper.visible = true;
    return;
  }
  if (isUnfold()){ tc.detach(); tcHelper.visible = false; return; }
  const ids = selIds().filter(i => S.slices[i].fam !== 'BASE');
  const fr = activeFrameOf(ids);
  if (!ids.length || !fr){ tc.detach(); tcHelper.visible = false; return; }
  const f = S.slices[ids[0]], l = S.slices[ids[ids.length-1]], o = S.ov[ids[0]]||{}, tl = l.t || +P.thick, {u,v,n} = fr;
  const inter = isInterlocking();
  if (inter && f.ex.length){
    const [x0,y0,x1,y1] = bboxOf(toMM(f.ex[0].outer));
    pivot.position.set((x0+x1)/2, (y0+y1)/2, f.phys + (f.t||+P.thick)/2).applyMatrix4(frameMatrix(fr));
  } else {
    pivot.position.set(S.fdims[0]/2 + (+o.dx||0), S.fdims[1]/2 + (+o.dy||0), (f.phys + l.phys + tl)/2).applyMatrix4(frameMatrix(fr));
  }
  pivot.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(u,v,n));
  pivot.scale.set(1, 1, 1);
  const mode = inter ? 'translate' : (S.tmode==='scale' ? 'translate' : S.tmode);
  tc.setMode(mode);
  tc.showX = tc.showY = !inter && mode!=='rotate';
  tc.showZ = true;
  tc.attach(pivot); tcHelper.visible = true;
}
function setTool(m){ S.tmode = m; updateGizmo(); }
// Preview without recomputing: move the already-built meshes
function previewMove(ids, du, dv, dn, ang, c){
  const fr = activeFrameOf(ids), {u,v,n} = fr, first = ids[0], set = new Set(ids), inter = isInterlocking();
  const q = new THREE.Quaternion().setFromAxisAngle(n, ang);
  for (const g of sliceObjs){
    const i = g.userData.slice; g.position.set(0,0,0); g.quaternion.identity();
    if (!inter && dn && i >= first) g.position.addScaledVector(n, dn);
    if (set.has(i)){
      if (inter) g.position.addScaledVector(n, dn);
      else {
        g.position.addScaledVector(u, du).addScaledVector(v, dv);
        if (ang){ g.quaternion.copy(q); g.position.add(c.clone().sub(c.clone().applyQuaternion(q))); }
      }
    }
  }
  rodObjs.forEach(o=>o.visible = !(du||dv||dn||ang));
  showReadout(inter?0:du, inter?0:dv, dn, inter?0:ang);
}
function showReadout(du, dv, dn, ang){
  const parts = [];
  if (dn) parts.push(`↕ ${sgn(dn)} mm`);
  if (du || dv) parts.push(`X ${sgn(du)} · Y ${sgn(dv)} mm`);
  if (ang) parts.push(`⟳ ${sgn(ang*180/Math.PI)}°`);
  S.readout = parts.length > 0;
  $('dim').innerHTML = parts.length ? `<span class="ro">${parts.join(' · ')}</span>` : '';
  $('dim').style.display = parts.length ? 'block' : 'none';
}
const gapBefore = i => i>0 ? S.slices[i].phys - (S.slices[i-1].phys + (S.slices[i-1].t || +P.thick)) : 0;
function commitMove(ids, d, gk){
  showReadout(0,0,0,0);
  const inter = isInterlocking();
  const valid = ids.filter(i => S.slices[i] && S.slices[i].fam !== 'BASE');
  if (!valid.length){ updateGizmo(); return; }
  const first = valid[0];
  const du = inter ? 0 : r1(d.du||0), dv = inter ? 0 : r1(d.dv||0), deg = inter ? 0 : Math.round((d.ang||0)*180/Math.PI*2)/2;
  const dn = inter ? r1(d.dn||0) : (first>0 ? Math.max(r1(d.dn||0), -r1(gapBefore(first))) : 0);
  if (!du && !dv && !dn && !deg){ for (const g of sliceObjs){ g.position.set(0,0,0); g.quaternion.identity(); } rodObjs.forEach(o=>o.visible=true); updateGizmo(); return; }
  const label = deg ? labOv('mv_rot', valid) : (dn && !du && !dv) ? labOv('mv_axis', inter?valid:[first]) : labOv('mv_xy', valid);
  mutate(label, ()=>{
    const add = (i, f, x) => { if (!x) return; const o = S.ov[i] || (S.ov[i]={}); let nv = r1((+o[f]||0) + x);
      if (f==='rot') nv = ((nv+180)%360+360)%360-180;
      if (nv) o[f]=nv; else delete o[f]; if (!Object.keys(o).length) delete S.ov[i]; };
    for (const i of valid){ add(i,'dx',du); add(i,'dy',dv); add(i,'rot',deg); if (inter) add(i,'move',dn); }
    if (!inter) add(first,'move',dn);
  }, gk);
}
function nudge(field, d){
  const ids = selIds().filter(i=>S.slices[i].fam!=='BASE'); if (!ids.length) return;
  if (isInterlocking()){
    commitMove(ids, {dn:d}, 'nudge:move:'+ids.join(','));
    return;
  }
  commitMove(ids, {du:field==='dx'?d:0, dv:field==='dy'?d:0, dn:field==='move'?d:0}, 'nudge:'+field+':'+ids.join(','));
}
tc.addEventListener('dragging-changed', e=>{
  controls.enabled = !e.value;
  if (e.value){
    if (S.modSel){
      const mod = (S.mods||[]).find(m=>m.id===S.modSel);
      gz = mod ? { modId:mod.id, size0:mod.size.slice() } : null;
    } else {
      gz = {ids:selIds().filter(i=>S.slices[i].fam!=='BASE'), p0:pivot.position.clone(), q0:pivot.quaternion.clone()};
    }
  } else if (gz){
    const g = gz; gz = null;
    if (g.modId){
      const p = [pivot.position.x, pivot.position.y, pivot.position.z];
      const eu = new THREE.Euler().setFromQuaternion(pivot.quaternion, 'XYZ');
      const rt = [THREE.MathUtils.radToDeg(eu.x), THREE.MathUtils.radToDeg(eu.y), THREE.MathUtils.radToDeg(eu.z)];
      const sz = [g.size0[0]*Math.abs(pivot.scale.x), g.size0[1]*Math.abs(pivot.scale.y), g.size0[2]*Math.abs(pivot.scale.z)];
      pivot.scale.set(1,1,1);
      updateModifierTransform(g.modId, p, rt, sz);
    } else {
      const d = gizmoDelta(); commitMove(g.ids, d);
    }
  }
});
tc.addEventListener('objectChange', ()=>{
  if (!gz) return;
  if (gz.modId){
    const o = modObjs.find(g=>g.userData.modId===gz.modId);
    if (o){ o.position.copy(pivot.position); o.quaternion.copy(pivot.quaternion); o.scale.copy(pivot.scale); }
    return;
  }
  const d = gizmoDelta(); previewMove(gz.ids, d.du, d.dv, d.dn, d.ang, gz.p0);
});
function gizmoDelta(){
  const {u,v,n} = activeFrameOf(gz.ids), d = pivot.position.clone().sub(gz.p0);
  const qd = pivot.quaternion.clone().multiply(gz.q0.clone().invert());
  return {du:d.dot(u), dv:d.dot(v), dn:d.dot(n), ang:2*Math.atan2(new THREE.Vector3(qd.x,qd.y,qd.z).dot(n), qd.w)};
}
// Dragging the selected piece: separates along the cutting direction
function startPieceDrag(e){
  const inter = isInterlocking();
  const ids = selIds().filter(i=>S.slices[i].fam!=='BASE'); if (!ids.length || (!inter && ids[0]===0)) return false;
  const n = activeFrameOf(ids).n, c = pivot.position.clone();
  const [hx,hy] = toScreen(c), [ax,ay] = toScreen(c.clone().addScaledVector(n, 10));
  const dx = ax-hx, dy = ay-hy, len = Math.hypot(dx,dy); if (len < 2) return false;
  pdrag = {ids, x:e.clientX, y:e.clientY, ux:dx/len, uy:dy/len, mmpx:10/len, dn:0, moved:false, c, min:inter?-1000:-gapBefore(ids[0])};
  controls.enabled = false; renderer.domElement.setPointerCapture(e.pointerId);
  return true;
}
function movePieceDrag(e){
  const d = (e.clientX-pdrag.x)*pdrag.ux + (e.clientY-pdrag.y)*pdrag.uy;
  if (!pdrag.moved && Math.abs(d) > 4){ pdrag.moved = true; tcHelper.visible = false; renderer.domElement.style.cursor = 'grabbing'; }
  if (!pdrag.moved) return;
  pdrag.dn = Math.max(pdrag.min, Math.round(d*pdrag.mmpx*2)/2);
  previewMove(pdrag.ids, 0, 0, pdrag.dn, 0, pdrag.c);
}
function endPieceDrag(){
  const p = pdrag; pdrag = null; controls.enabled = true; renderer.domElement.style.cursor = '';
  if (!p.moved) return false;
  commitMove(p.ids, {dn:p.dn});
  return true;
}

// Selection, hover and dragging in the viewport
const ray = new THREE.Raycaster(); let down=null, pickPending=null;
function pickHit(e){
  const r = renderer.domElement.getBoundingClientRect();
  ray.setFromCamera(new THREE.Vector2((e.clientX-r.left)/r.width*2-1, -(e.clientY-r.top)/r.height*2+1), camera);
  return ray.intersectObjects(sliceObjs, true).find(h=>h.object.isMesh) || null;
}
function pickSliceFromHit(hit){
  if (!hit) return -1;
  if (isUnfold() && hit.object.userData.unfold && S.unfold && hit.faceIndex != null){
    const isl = S.unfold.faceToIsland[hit.faceIndex];
    return isl != null ? isl : -1;
  }
  return hit.object.userData.slice != null ? hit.object.userData.slice : -1;
}
function pick(e){ return pickSliceFromHit(pickHit(e)); }
// Is the clicked point on the selection? With ~10 px tolerance, since a 3 mm slice is 2 px on screen
function onSelection(hit){
  const ids = selIds().filter(i=>S.slices[i].fam!=='BASE'); if (!hit || !ids.length || isUnfold()) return false;
  if (S.selSet.has(hit.object.userData.slice)) return true;
  if (isInterlocking()) return false;
  const fr = activeFrameOf(ids), n = fr.n, c = pivot.position.clone();
  const [hx,hy] = toScreen(c), [ax,ay] = toScreen(c.clone().addScaledVector(n, 10)), len = Math.hypot(ax-hx, ay-hy) || 1;
  const lSlice = S.slices[ids[ids.length-1]], tl = lSlice.t || +P.thick;
  const tol = Math.max(tl, 10*10/len);
  const w = root.worldToLocal(hit.point.clone()).dot(n) - fr.off[2];
  const a = S.slices[ids[0]].phys, b = lSlice.phys + tl;
  return w > a - tol && w < b + tol;
}
renderer.domElement.addEventListener('pointerdown', e=>{
  down = [e.clientX, e.clientY];
  if (e.button!==0 || tc.dragging || tc.axis || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
  if (onSelection(pickHit(e))) startPieceDrag(e);
}, true);
renderer.domElement.addEventListener('pointermove', e=>{
  if (pdrag){ movePieceDrag(e); return; }
  if (e.buttons) return;
  if (!pickPending) requestAnimationFrame(()=>{ const ev=pickPending; pickPending=null; if (!ev) return;
    const hit = pickHit(ev); setHover(pickSliceFromHit(hit));
    renderer.domElement.style.cursor = tc.axis ? '' : onSelection(hit) ? 'grab' : (S.hov>=0 ? 'pointer' : '');
  });
  pickPending = e;
});
renderer.domElement.addEventListener('pointerleave', ()=>{ if (!pdrag) setHover(-1); });
renderer.domElement.addEventListener('pointerup', e=>{
  if (pdrag && endPieceDrag()) return;
  if (tc.dragging || tc.axis) return;
  if (!down || Math.hypot(e.clientX-down[0], e.clientY-down[1])>4) return;
  select(pick(e), {range:e.shiftKey, add:e.ctrlKey||e.metaKey});
});
function setHover(i){
  if (S.hov===i) return;
  S.hov = i; highlight();
}

export { applyMaterialLook, applyTheme3D, build3D, buildModPreviews, camera, commitMove, controls, down, endPieceDrag, gapBefore, ghost, gizmoDelta, grid, gridScale, gz, highlight, host, labOv, matBase, matEdge, matHov, matRod, matSel, movePieceDrag, nudge, onSelection, pdrag, pick, pickHit, pickPending, pivot, previewMove, r1, ray, reduced, renderer, resize, rodObjs, root, scene, selIds, setHover, setTool, sgn, showReadout, sliceById, sliceObjs, startPieceDrag, sun, tc, tcHelper, toScreen, tween, updateGhost, updateGizmo, updateHint, v3, view };
