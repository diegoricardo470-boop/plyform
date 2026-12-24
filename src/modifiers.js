// Plyform — Non-destructive CSG model modifiers (subtract / union) via three-bvh-csg.
// Copyright (C) 2026 Diego Navarro. Licensed under the GNU GPL v3 or later (see LICENSE and NOTICE).

import * as THREE from 'three';
import { S } from './core.js';

let csgMod = null, csgLoading = null, nextModSeq = 1;

// Lazy-load three-bvh-csg only when the user evaluates an active modifier.
async function loadCSG(){
  if (csgMod) return csgMod;
  if (!csgLoading) csgLoading = import('three-bvh-csg').then(m => (csgMod = m));
  return csgLoading;
}

function makeModifier(kind){
  const [dx, dy, dz] = S.baseDims && S.baseDims[0] ? S.baseDims : S.dims;
  const id = 'm' + (nextModSeq++);
  const span = Math.max(dx, dy, 40) * 1.35;
  if (kind === 'sub_box'){
    return { id, op:'subtract', shape:'box', enabled:true,
      pos:[r1(dx/2), r1(dy/2), r1(dz*0.85)], rot:[0,0,0],
      size:[r1(Math.max(10, dx*1.15)), r1(Math.max(10, dy*1.15)), r1(Math.max(10, dz*0.45))] };
  }
  if (kind === 'sub_plane'){
    const h = Math.max(20, dz * 0.8);
    return { id, op:'subtract', shape:'plane', enabled:true,
      pos:[r1(dx/2), r1(dy/2), r1(dz*0.72 + h/2)], rot:[0,0,0],
      size:[r1(span), r1(span), r1(h)] };
  }
  if (kind === 'add_box'){
    return { id, op:'union', shape:'box', enabled:true,
      pos:[r1(dx/2), r1(dy/2), 6], rot:[0,0,0],
      size:[r1(Math.max(10, dx*0.85)), r1(Math.max(10, dy*0.85)), 12] };
  }
  // add_cyl
  const d = r1(Math.max(10, Math.min(dx, dy) * 0.78));
  return { id, op:'union', shape:'cylinder', enabled:true,
    pos:[r1(dx/2), r1(dy/2), 6], rot:[0,0,0],
    size:[d, d, 12] };
}
const r1 = x => Math.round(x * 10) / 10;

// Build primitive geometry centered at origin with Z as vertical height axis (matching Plyform's Z-up model coords).
function modifierPrimitiveGeo(mod){
  const sx = Math.max(0.5, +mod.size[0] || 10);
  const sy = Math.max(0.5, +mod.size[1] || 10);
  const sz = Math.max(0.5, +mod.size[2] || 10);
  let g;
  if (mod.shape === 'cylinder'){
    g = new THREE.CylinderGeometry(0.5, 0.5, 1, 36);
    g.rotateX(Math.PI / 2); // align cylinder axis along Z
    g.scale(sx, sy, sz);
  } else {
    g = new THREE.BoxGeometry(sx, sy, sz);
  }
  const ni = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(ni.attributes)) if (k !== 'position') ni.deleteAttribute(k);
  ni.computeVertexNormals();
  return ni;
}

function modifierMatrix(mod){
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(
    THREE.MathUtils.degToRad(+mod.rot[0] || 0),
    THREE.MathUtils.degToRad(+mod.rot[1] || 0),
    THREE.MathUtils.degToRad(+mod.rot[2] || 0),
    'XYZ'
  ));
  m.compose(
    new THREE.Vector3(+mod.pos[0] || 0, +mod.pos[1] || 0, +mod.pos[2] || 0),
    q,
    new THREE.Vector3(1, 1, 1)
  );
  return m;
}

function cleanBrushGeo(positions){
  const arr = positions instanceof Float32Array ? positions : new Float32Array(positions);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(arr, 3));
  g.computeVertexNormals();
  return g;
}

// CSG needs outward-facing triangles. Some meshes come inside out (negative signed volume):
// return a copy with every triangle flipped. The input is never modified.
function orientOutward(pos){
  let v = 0;
  for (let i = 0; i + 8 < pos.length; i += 9){
    v += pos[i]   * (pos[i+4]*pos[i+8] - pos[i+5]*pos[i+7])
       - pos[i+1] * (pos[i+3]*pos[i+8] - pos[i+5]*pos[i+6])
       + pos[i+2] * (pos[i+3]*pos[i+7] - pos[i+4]*pos[i+6]);
  }
  if (v >= 0) return pos;
  const out = Float32Array.from(pos);
  for (let i = 0; i + 8 < out.length; i += 9) for (let k = 3; k < 6; k++){ const t = out[i+k]; out[i+k] = out[i+k+3]; out[i+k+3] = t; }
  return out;
}

// Filter degenerate triangles and count boundary/non-manifold edges.
function sanitizeAndCheck(rawArr){
  const n = Math.floor(rawArr.length / 9);
  const kept = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const ab = new THREE.Vector3(), ac = new THREE.Vector3(), cr = new THREE.Vector3();
  const edges = new Map();
  const vkey = (x, y, z) => `${Math.round(x*1e3)},${Math.round(y*1e3)},${Math.round(z*1e3)}`;
  const addEdge = (k1, k2) => {
    const key = k1 < k2 ? k1 + '|' + k2 : k2 + '|' + k1;
    edges.set(key, (edges.get(key) || 0) + 1);
  };
  let dropped = 0;
  for (let i = 0; i < n; i++){
    const o = i * 9;
    const ax = rawArr[o], ay = rawArr[o+1], az = rawArr[o+2];
    const bx = rawArr[o+3], by = rawArr[o+4], bz = rawArr[o+5];
    const cx = rawArr[o+6], cy = rawArr[o+7], cz = rawArr[o+8];
    if (!isFinite(ax+ay+az+bx+by+bz+cx+cy+cz)){ dropped++; continue; }
    a.set(ax,ay,az); b.set(bx,by,bz); c.set(cx,cy,cz);
    ab.subVectors(b,a); ac.subVectors(c,a); cr.crossVectors(ab,ac);
    if (cr.lengthSq() < 1e-10){ dropped++; continue; }
    kept.push(ax,ay,az,bx,by,bz,cx,cy,cz);
    const ka = vkey(ax,ay,az), kb = vkey(bx,by,bz), kc = vkey(cx,cy,cz);
    addEdge(ka, kb); addEdge(kb, kc); addEdge(kc, ka);
  }
  let openEdges = 0;
  for (const cnt of edges.values()) if (cnt !== 2) openEdges++;
  return { pos: new Float64Array(kept), tris: kept.length / 9, dropped, openEdges };
}

function updateDimsFromPos(pos){
  if (!pos || !pos.length){ S.dims = [0,0,0]; return; }
  const mn = [Infinity,Infinity,Infinity], mx = [-Infinity,-Infinity,-Infinity];
  for (let i = 0; i < pos.length; i++){
    const ax = i % 3, v = pos[i];
    if (v < mn[ax]) mn[ax] = v;
    if (v > mx[ax]) mx[ax] = v;
  }
  S.dims = mx.map((v, i) => v - mn[i]);
}

// Evaluate S.mods sequentially over S.basePos -> S.pos without touching S.raw or S.basePos.
async function evaluateModifiers(){
  S.modWarn = [];
  if (!S.basePos){ return false; }
  const active = (S.mods || []).filter(m => m && m.enabled);
  if (!active.length){
    S.pos = S.basePos;
    S.dims = S.baseDims ? S.baseDims.slice() : S.dims;
    return true;
  }
  try {
    const { Brush, Evaluator, ADDITION, SUBTRACTION } = await loadCSG();
    const evaluator = new Evaluator();
    evaluator.attributes = ['position', 'normal'];
    evaluator.useGroups = false;

    let current = new Brush(cleanBrushGeo(orientOutward(S.basePos)));
    current.updateMatrixWorld(true);

    for (const mod of active){
      const bGeo = modifierPrimitiveGeo(mod);
      const bBrush = new Brush(bGeo);
      bBrush.matrixAutoUpdate = false;
      bBrush.matrix.copy(modifierMatrix(mod));
      bBrush.matrixWorld.copy(bBrush.matrix);
      const op = mod.op === 'union' ? ADDITION : SUBTRACTION;
      const res = evaluator.evaluate(current, bBrush, op);
      current.geometry.dispose();
      bGeo.dispose();
      current = res;
    }

    const resGeo = current.geometry.index ? current.geometry.toNonIndexed() : current.geometry;
    const rawOut = resGeo.getAttribute('position').array;
    const checked = sanitizeAndCheck(rawOut);
    current.geometry.dispose();
    if (resGeo !== current.geometry) resGeo.dispose();

    if (checked.tris < 4){
      S.modWarn.push(['w_csg_empty']);
      S.pos = S.basePos;
      S.dims = S.baseDims ? S.baseDims.slice() : S.dims;
      return true;
    }
    // The output always has T-junctions, which slicing closes on its own. What makes the
    // result unreliable is an input mesh with holes, so that is what we report.
    const holes = sanitizeAndCheck(S.basePos).openEdges;
    if (holes > 0) S.modWarn.push(['w_csg_open', { n: holes }]);
    S.pos = checked.pos;
    updateDimsFromPos(S.pos);
    return true;
  } catch (err) {
    console.error('CSG modifier error:', err);
    S.modWarn.push(['w_csg_err', { msg: err && err.message ? err.message : String(err) }]);
    S.pos = S.basePos;
    S.dims = S.baseDims ? S.baseDims.slice() : S.dims;
    return true;
  }
}

export { cleanBrushGeo, evaluateModifiers, loadCSG, makeModifier, modifierMatrix, modifierPrimitiveGeo, orientOutward, sanitizeAndCheck };
