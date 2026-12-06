// Plyform — 3D view, selection and the move / rotate tools.
// Copyright (C) 2026 Diego Navarro. Licensed under the GNU GPL v3 or later (see LICENSE and NOTICE).

import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import * as THREE from 'three';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { $, MATERIALS, P, S, isWaffle } from './core.js';
import { NF, tr } from './i18n.js';
import { frameMatrix, toMM } from './geometry.js';
import { mutate } from './actions.js';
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
let sliceObjs = [], sliceById = new Map(), ghost = null, rodObjs = [];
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
  const t=+P.thick, B=frameMatrix();
  for (const s of S.slices){
    if (s.removed || !s.ex.length) continue;
    const g = new THREE.Group(); g.userData.slice = s.i;
    for (const e of s.ex){
      const toV = path => toMM(path).map(([x,y])=>new THREE.Vector2(x,y));
      const shape = new THREE.Shape(toV(e.outer));
      for (const h of e.holes) shape.holes.push(new THREE.Path(toV(h)));
      const geo = new THREE.ExtrudeGeometry(shape, {depth:t, bevelEnabled:false, curveSegments:1});
      geo.applyMatrix4(new THREE.Matrix4().makeTranslation(0,0,s.phys)); geo.applyMatrix4(s.fr ? frameMatrix(s.fr) : B);
      const mesh = new THREE.Mesh(geo, matBase); mesh.userData.slice = s.i;
      g.add(mesh);
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 30), matEdge); edges.userData.slice = s.i; g.add(edges);
    }
    root.add(g); sliceObjs.push(g); sliceById.set(s.i, g);
  }
  if (S.rodPts.length){
    const z0 = S.rodRun[0].phys, z1 = S.rodRun[1].phys + t;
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
function updateGhost(){
  if (ghost){ ghost.geometry.dispose(); root.remove(ghost); ghost=null; }
  if (!$('ghost').checked || !S.pos) return;
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(S.pos),3));
  ghost = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({color:0x2a6fdb, wireframe:true, transparent:true, opacity:.18}));
  root.add(ghost);
}
function highlight(){
  for (const g of sliceObjs){
    const i = g.userData.slice, m = S.selSet.has(i) ? matSel : i===S.hov ? matHov : matBase;
    g.children.forEach(c=>{ if (c.isMesh) c.material = m; });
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
function resize(){ const r=host.getBoundingClientRect(); if (!r.width) return; renderer.setSize(r.width, r.height); camera.aspect=r.width/Math.max(1,r.height); camera.updateProjectionMatrix(); }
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
function updateHint(){ $('hint3d').textContent = tr(isWaffle() ? 'hint3d_w' : 'hint3d'); }
function updateGizmo(){
  $('bMove').classList.toggle('on', S.tmode==='translate'); $('bRot').classList.toggle('on', S.tmode==='rotate');
  updateHint();
  if (gz || pdrag) return;
  const ids = selIds();
  if (!ids.length || !S.frame || isWaffle()){ tc.detach(); tcHelper.visible = false; return; }
  const f = S.slices[ids[0]], l = S.slices[ids[ids.length-1]], o = S.ov[ids[0]]||{}, t = +P.thick, {u,v,n} = S.frame;
  pivot.position.set(S.fdims[0]/2 + (+o.dx||0), S.fdims[1]/2 + (+o.dy||0), (f.phys + l.phys + t)/2).applyMatrix4(frameMatrix());
  pivot.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(u,v,n));
  tc.setMode(S.tmode); tc.showX = tc.showY = S.tmode!=='rotate'; tc.showZ = true;
  tc.attach(pivot); tcHelper.visible = true;
}
function setTool(m){ S.tmode = m; updateGizmo(); }
// Preview without recomputing: move the already-built meshes
function previewMove(ids, du, dv, dn, ang, c){
  const {u,v,n} = S.frame, first = ids[0], set = new Set(ids);
  const q = new THREE.Quaternion().setFromAxisAngle(n, ang);
  for (const g of sliceObjs){
    const i = g.userData.slice; g.position.set(0,0,0); g.quaternion.identity();
    if (dn && i >= first) g.position.addScaledVector(n, dn);
    if (set.has(i)){
      g.position.addScaledVector(u, du).addScaledVector(v, dv);
      if (ang){ g.quaternion.copy(q); g.position.add(c.clone().sub(c.clone().applyQuaternion(q))); }
    }
  }
  rodObjs.forEach(o=>o.visible = !(du||dv||dn||ang));
  showReadout(du, dv, dn, ang);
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
const gapBefore = i => i>0 ? S.slices[i].phys - (S.slices[i-1].phys + (+P.thick)) : 0;
function commitMove(ids, d, gk){
  showReadout(0,0,0,0);
  const first = ids[0];
  const du=r1(d.du||0), dv=r1(d.dv||0), deg=Math.round((d.ang||0)*180/Math.PI*2)/2;
  const dn = first>0 ? Math.max(r1(d.dn||0), -r1(gapBefore(first))) : 0;
  if (!du && !dv && !dn && !deg){ for (const g of sliceObjs){ g.position.set(0,0,0); g.quaternion.identity(); } rodObjs.forEach(o=>o.visible=true); updateGizmo(); return; }
  const label = deg ? labOv('mv_rot', ids) : (dn && !du && !dv) ? labOv('mv_axis', [first]) : labOv('mv_xy', ids);
  mutate(label, ()=>{
    const add = (i, f, x) => { if (!x) return; const o = S.ov[i] || (S.ov[i]={}); let nv = r1((+o[f]||0) + x);
      if (f==='rot') nv = ((nv+180)%360+360)%360-180;
      if (nv) o[f]=nv; else delete o[f]; if (!Object.keys(o).length) delete S.ov[i]; };
    for (const i of ids){ add(i,'dx',du); add(i,'dy',dv); add(i,'rot',deg); }
    add(first,'move',dn);
  }, gk);
}
function nudge(field, d){
  const ids = selIds(); if (!ids.length || isWaffle()) return;
  commitMove(ids, {du:field==='dx'?d:0, dv:field==='dy'?d:0, dn:field==='move'?d:0}, 'nudge:'+field+':'+ids.join(','));
}
tc.addEventListener('dragging-changed', e=>{
  controls.enabled = !e.value;
  if (e.value){ gz = {ids:selIds(), p0:pivot.position.clone(), q0:pivot.quaternion.clone()}; }
  else if (gz){ const d = gizmoDelta(), g = gz; gz = null; commitMove(g.ids, d); }
});
tc.addEventListener('objectChange', ()=>{ if (!gz) return; const d = gizmoDelta(); previewMove(gz.ids, d.du, d.dv, d.dn, d.ang, gz.p0); });
function gizmoDelta(){
  const {u,v,n} = S.frame, d = pivot.position.clone().sub(gz.p0);
  const qd = pivot.quaternion.clone().multiply(gz.q0.clone().invert());
  return {du:d.dot(u), dv:d.dot(v), dn:d.dot(n), ang:2*Math.atan2(new THREE.Vector3(qd.x,qd.y,qd.z).dot(n), qd.w)};
}
// Dragging the selected piece: separates along the cutting direction
function startPieceDrag(e){
  const ids = selIds(); if (!ids.length || ids[0]===0 || isWaffle()) return false;
  const n = S.frame.n, c = pivot.position.clone();
  const [hx,hy] = toScreen(c), [ax,ay] = toScreen(c.clone().addScaledVector(n, 10));
  const dx = ax-hx, dy = ay-hy, len = Math.hypot(dx,dy); if (len < 2) return false;
  pdrag = {ids, x:e.clientX, y:e.clientY, ux:dx/len, uy:dy/len, mmpx:10/len, dn:0, moved:false, c, min:-gapBefore(ids[0])};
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
function pick(e){ const h = pickHit(e); return h ? h.object.userData.slice : -1; }
// Is the clicked point on the selection? With ~10 px tolerance, since a 3 mm slice is 2 px on screen
function onSelection(hit){
  const ids = selIds(); if (!hit || !ids.length || isWaffle()) return false;
  if (S.selSet.has(hit.object.userData.slice)) return true;
  const n = S.frame.n, c = pivot.position.clone();
  const [hx,hy] = toScreen(c), [ax,ay] = toScreen(c.clone().addScaledVector(n, 10)), len = Math.hypot(ax-hx, ay-hy) || 1;
  const tol = Math.max(+P.thick, 10*10/len);
  const w = root.worldToLocal(hit.point.clone()).dot(n) - S.frame.off[2];
  const a = S.slices[ids[0]].phys, b = S.slices[ids[ids.length-1]].phys + (+P.thick);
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
    const hit = pickHit(ev); setHover(hit ? hit.object.userData.slice : -1);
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

export { applyMaterialLook, applyTheme3D, build3D, camera, commitMove, controls, down, endPieceDrag, gapBefore, ghost, gizmoDelta, grid, gridScale, gz, highlight, host, labOv, matBase, matEdge, matHov, matRod, matSel, movePieceDrag, nudge, onSelection, pdrag, pick, pickHit, pickPending, pivot, previewMove, r1, ray, reduced, renderer, resize, rodObjs, root, scene, selIds, setHover, setTool, sgn, showReadout, sliceById, sliceObjs, startPieceDrag, sun, tc, tcHelper, toScreen, tween, updateGhost, updateGizmo, updateHint, v3, view };
