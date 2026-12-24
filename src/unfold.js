// Plyform — Papercraft / Low-Poly geometric unfolding pipeline.
// Copyright (C) 2026 Diego Navarro. Licensed under the GNU GPL v3 or later (see LICENSE and NOTICE).

import * as THREE from 'three';
import { SimplifyModifier } from 'three/addons/modifiers/SimplifyModifier.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { P, S } from './core.js';

const simp = new SimplifyModifier();
let cacheKey = null, cacheSimp = null;

// Fast vertex-clustering pre-decimation for very dense meshes so SimplifyModifier stays responsive.
function clusterDecimate(posArr, targetGrid){
  const n = Math.floor(posArr.length / 9);
  const mn = [Infinity,Infinity,Infinity], mx = [-Infinity,-Infinity,-Infinity];
  for (let i = 0; i < posArr.length; i++){
    const a = i % 3, v = posArr[i];
    if (v < mn[a]) mn[a] = v;
    if (v > mx[a]) mx[a] = v;
  }
  const span = Math.max(mx[0]-mn[0], mx[1]-mn[1], mx[2]-mn[2], 1e-6);
  const cell = span / targetGrid;
  const buckets = new Map();
  const keyOf = (x,y,z) => `${Math.floor((x-mn[0])/cell)},${Math.floor((y-mn[1])/cell)},${Math.floor((z-mn[2])/cell)}`;
  for (let i = 0; i < posArr.length; i += 3){
    const x = posArr[i], y = posArr[i+1], z = posArr[i+2];
    const k = keyOf(x,y,z);
    let b = buckets.get(k);
    if (!b){ b = [0,0,0,0]; buckets.set(k, b); }
    b[0]+=x; b[1]+=y; b[2]+=z; b[3]++;
  }
  const rep = new Map();
  for (const [k, b] of buckets) rep.set(k, [b[0]/b[3], b[1]/b[3], b[2]/b[3]]);
  const out = [];
  for (let i = 0; i < n; i++){
    const o = i * 9;
    const k0 = keyOf(posArr[o],posArr[o+1],posArr[o+2]);
    const k1 = keyOf(posArr[o+3],posArr[o+4],posArr[o+5]);
    const k2 = keyOf(posArr[o+6],posArr[o+7],posArr[o+8]);
    if (k0===k1 || k1===k2 || k0===k2) continue;
    out.push(...rep.get(k0), ...rep.get(k1), ...rep.get(k2));
  }
  return new Float32Array(out);
}

// Simplify S.pos down to targetFaces (40..400 range) with caching.
function decimateMesh(posArr, targetFaces){
  const tF = Math.max(20, Math.min(600, Math.round(+targetFaces || 100)));
  const key = `${posArr.length}:${posArr[0]||0}:${posArr[posArr.length-1]||0}:${S.dims.join(',')}:${tF}`;
  if (key === cacheKey && cacheSimp) return cacheSimp;

  let src = posArr instanceof Float32Array ? posArr : new Float32Array(posArr);
  const srcTris = Math.floor(src.length / 9);
  // Pre-cluster only if the mesh is very dense (> 3500 triangles).
  if (srcTris > 3500){
    const gridRes = Math.max(10, Math.round(Math.cbrt(tF * 2.2) * 3));
    let cl = clusterDecimate(src, gridRes);
    if (cl.length / 9 >= 20) src = cl;
  }

  let geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(src, 3));
  let merged;
  try {
    merged = mergeVertices(geo, 1e-3);
  } catch (e) {
    merged = geo;
  }
  const curVerts = merged.getAttribute('position').count;
  const targetVerts = Math.max(6, Math.round(tF / 2 + 2));
  const removeCount = Math.max(0, curVerts - targetVerts);

  let outGeo = merged;
  if (removeCount > 0 && curVerts > 10){
    try {
      outGeo = simp.modify(merged, removeCount);
    } catch (e) {
      outGeo = merged;
    }
  }
  const finalGeo = outGeo.index ? outGeo.toNonIndexed() : outGeo;
  const outArr = Float64Array.from(finalGeo.getAttribute('position').array);
  geo.dispose();
  if (merged !== geo) merged.dispose();
  if (outGeo !== merged && outGeo !== finalGeo) outGeo.dispose();
  if (finalGeo !== outGeo && finalGeo !== merged && finalGeo !== geo) finalGeo.dispose();

  cacheKey = key;
  cacheSimp = outArr;
  return outArr;
}

// Build welded indexed mesh + edge adjacency for unfolding.
function buildTopo(posArr){
  const vMap = new Map(), verts = [], faces = [];
  const getV = (x,y,z) => {
    const k = `${Math.round(x*1e3)},${Math.round(y*1e3)},${Math.round(z*1e3)}`;
    if (vMap.has(k)) return vMap.get(k);
    const id = verts.length;
    verts.push(new THREE.Vector3(x,y,z));
    vMap.set(k, id);
    return id;
  };
  const n = Math.floor(posArr.length / 9);
  const ab = new THREE.Vector3(), ac = new THREE.Vector3(), cr = new THREE.Vector3();
  const faceNormals = [];
  for (let i = 0; i < n; i++){
    const o = i * 9;
    const i0 = getV(posArr[o],posArr[o+1],posArr[o+2]);
    const i1 = getV(posArr[o+3],posArr[o+4],posArr[o+5]);
    const i2 = getV(posArr[o+6],posArr[o+7],posArr[o+8]);
    if (i0===i1 || i1===i2 || i0===i2) continue;
    ab.subVectors(verts[i1], verts[i0]);
    ac.subVectors(verts[i2], verts[i0]);
    cr.crossVectors(ab, ac);
    if (cr.lengthSq() < 1e-8) continue;
    faces.push([i0, i1, i2]);
    faceNormals.push(cr.normalize().clone());
  }
  const eKey = (a,b) => a < b ? a + '|' + b : b + '|' + a;
  const edges = new Map();
  faces.forEach((f, fi)=>{
    for (let k = 0; k < 3; k++){
      const a = f[k], b = f[(k+1)%3], c = f[(k+2)%3];
      const key = eKey(a,b);
      if (!edges.has(key)) edges.set(key, {key, a:Math.min(a,b), b:Math.max(a,b), inc:[]});
      edges.get(key).inc.push({f:fi, a, b, opp:c});
    }
  });
  return { verts, faces, faceNormals, edges, eKey };
}

// 2D geometry helpers for triangle overlap detection (with slight shrink to allow shared edges).
const cross2 = (ax,ay,bx,by,cx,cy) => (bx-ax)*(cy-ay) - (by-ay)*(cx-ax);
function triOverlap2D(t1, t2){
  // Shrink both triangles slightly toward their centroid so touching edges/vertices don't count as overlap.
  const shrink = (t) => {
    const cx = (t[0][0]+t[1][0]+t[2][0])/3, cy = (t[0][1]+t[1][1]+t[2][1])/3;
    return t.map(([x,y])=>[cx+(x-cx)*0.97, cy+(y-cy)*0.97]);
  };
  const A = shrink(t1), B = shrink(t2);
  // Quick bbox reject
  let ax0=Infinity,ay0=Infinity,ax1=-Infinity,ay1=-Infinity;
  let bx0=Infinity,by0=Infinity,bx1=-Infinity,by1=-Infinity;
  for (const [x,y] of A){ if(x<ax0)ax0=x; if(y<ay0)ay0=y; if(x>ax1)ax1=x; if(y>ay1)ay1=y; }
  for (const [x,y] of B){ if(x<bx0)bx0=x; if(y<by0)by0=y; if(x>bx1)bx1=x; if(y>by1)by1=y; }
  if (ax1 <= bx0 || bx1 <= ax0 || ay1 <= by0 || by1 <= ay0) return false;
  // SAT test on the 6 edge normals
  const axes = [];
  for (const T of [A, B]){
    for (let i = 0; i < 3; i++){
      const [x1,y1] = T[i], [x2,y2] = T[(i+1)%3];
      axes.push([-(y2-y1), x2-x1]);
    }
  }
  for (const [nx, ny] of axes){
    let aMin=Infinity, aMax=-Infinity, bMin=Infinity, bMax=-Infinity;
    for (const [x,y] of A){ const p = x*nx+y*ny; if(p<aMin)aMin=p; if(p>aMax)aMax=p; }
    for (const [x,y] of B){ const p = x*nx+y*ny; if(p<bMin)bMin=p; if(p>bMax)bMax=p; }
    if (aMax <= bMin + 1e-6 || bMax <= aMin + 1e-6) return false;
  }
  return true;
}

// Compute 2D placement of triangle (a, b, c) given already-placed 2D points A2, B2 and side sign away from opp2.
function placeTriangle2D(vA, vB, vC, A2, B2, opp2){
  const dx = B2[0]-A2[0], dy = B2[1]-A2[1];
  const len = Math.hypot(dx, dy);
  if (len < 1e-8) return null;
  const ex = dx/len, ey = dy/len;
  const nx = -ey, ny = ex;
  const dAB = vB.clone().sub(vA).normalize();
  const dAC = vC.clone().sub(vA);
  const u = dAC.dot(dAB);
  const wSq = Math.max(0, dAC.lengthSq() - u*u);
  const w = Math.sqrt(wSq);
  const c1 = [A2[0] + ex*u + nx*w, A2[1] + ey*u + ny*w];
  const c2 = [A2[0] + ex*u - nx*w, A2[1] + ey*u - ny*w];
  const sOpp = cross2(A2[0],A2[1],B2[0],B2[1],opp2[0],opp2[1]);
  const s1 = cross2(A2[0],A2[1],B2[0],B2[1],c1[0],c1[1]);
  return (s1 * sOpp <= 0) ? c1 : c2;
}

function classifyFold(vA, nA, nB, vOppB){
  const sinA = new THREE.Vector3().crossVectors(nA, nB).length();
  if (sinA < 0.03) return 'flat';
  const side = nA.dot(vOppB.clone().sub(vA));
  return side < 0 ? 'mountain' : 'valley';
}

function computeUnfold(posArr){
  const warn = [];
  const targetF = Math.max(40, Math.min(400, Math.round(+P.unfoldFaces || 100)));
  const tabW = Math.max(1, Math.min(20, +P.tabWidth || 5));
  if (targetF > 260) warn.push(['w_unfold_dense',{n:targetF}]);

  const simpPos = decimateMesh(posArr, targetF);
  const topo = buildTopo(simpPos);
  const { verts, faces, faceNormals, edges, eKey } = topo;
  const F = faces.length;
  const visited = new Uint8Array(F);
  const faceToIsland = new Int32Array(F).fill(-1);
  const facePts2D = new Array(F);
  const islands = [];
  const internalEdgeKeys = new Set();

  // BFS spanning tree per island with 2D collision detection.
  for (let seed = 0; seed < F; seed++){
    if (visited[seed]) continue;
    const islId = islands.length;
    const islFaces = [seed];
    const folds = []; // {p0, p1, kind: 'mountain'|'valley'}
    visited[seed] = 1;
    faceToIsland[seed] = islId;

    const [i0, i1, i2] = faces[seed];
    const v0 = verts[i0], v1 = verts[i1], v2 = verts[i2];
    const e1 = v1.clone().sub(v0), len01 = e1.length() || 1;
    const ex = e1.clone().divideScalar(len01);
    const ey = new THREE.Vector3().crossVectors(faceNormals[seed], ex).normalize();
    const d2 = v2.clone().sub(v0);
    facePts2D[seed] = new Map([
      [i0, [0, 0]],
      [i1, [len01, 0]],
      [i2, [d2.dot(ex), d2.dot(ey)]],
    ]);

    // Keep each island small enough for one sheet (tabs included), so it never needs a bigger one.
    const roomW = +P.sheetW - 2*P.margin - 2*tabW, roomH = +P.sheetH - 2*P.margin - 2*tabW;
    const box = [Infinity, Infinity, -Infinity, -Infinity];
    const grown = pts => { const b = box.slice(); for (const [x,y] of pts){ b[0]=Math.min(b[0],x); b[1]=Math.min(b[1],y); b[2]=Math.max(b[2],x); b[3]=Math.max(b[3],y); } return b; };
    const fits = b => { const w=b[2]-b[0], h=b[3]-b[1]; return (w<=roomW && h<=roomH) || (h<=roomW && w<=roomH); };
    box.splice(0, 4, ...grown([...facePts2D[seed].values()]));

    const queue = [seed];
    let qIdx = 0;
    while (qIdx < queue.length){
      const fA = queue[qIdx++];
      const triA = faces[fA], ptsA = facePts2D[fA];
      for (let k = 0; k < 3; k++){
        const va = triA[k], vb = triA[(k+1)%3], vOppA = triA[(k+2)%3];
        const edge = edges.get(eKey(va, vb));
        if (!edge || edge.inc.length !== 2) continue;
        const other = edge.inc.find(x => x.f !== fA);
        if (!other || visited[other.f]) continue;
        const fB = other.f, vOppB = other.opp;
        const A2 = ptsA.get(va), B2 = ptsA.get(vb), O2 = ptsA.get(vOppA);
        const C2 = placeTriangle2D(verts[va], verts[vb], verts[vOppB], A2, B2, O2);
        if (!C2) continue;
        const candTri = [A2, B2, C2], nextBox = grown(candTri);
        if (!fits(nextBox)) continue;
        let collides = false;
        for (const fP of islFaces){
          if (fP === fA) continue;
          const p = facePts2D[fP];
          const tP = faces[fP].map(vi => p.get(vi));
          if (triOverlap2D(candTri, tP)){ collides = true; break; }
        }
        if (collides) continue;
        visited[fB] = 1;
        faceToIsland[fB] = islId;
        facePts2D[fB] = new Map([[va, A2], [vb, B2], [vOppB, C2]]);
        islFaces.push(fB);
        box.splice(0, 4, ...nextBox);
        internalEdgeKeys.add(edge.key);
        const kind = classifyFold(verts[va], faceNormals[fA], faceNormals[fB], verts[vOppB]);
        if (kind !== 'flat') folds.push({ p0:A2, p1:B2, kind });
        queue.push(fB);
      }
    }
    islands.push({ id:islId, faces:islFaces, folds, cuts:[], tabs:[], labels:[], tris2D:[] });
  }

  // Assign paired cut edge labels (P1 <-> P1) and generate glue tabs on one side of each cut edge.
  let pairSeq = 1;
  const pairMap = new Map();
  for (const [key, edge] of edges){
    if (internalEdgeKeys.has(key)) continue;
    const hasPair = edge.inc.length === 2;
    const code = hasPair ? ('P' + (pairSeq++)) : null;
    if (code) pairMap.set(key, code);
    edge.inc.forEach((inc, idx)=>{
      const isl = islands[faceToIsland[inc.f]];
      if (!isl) return;
      const pts = facePts2D[inc.f];
      const A2 = pts.get(inc.a), B2 = pts.get(inc.b), O2 = pts.get(inc.opp);
      isl.cuts.push([A2, B2]);
      const dx = B2[0]-A2[0], dy = B2[1]-A2[1], len = Math.hypot(dx, dy);
      if (len < 1e-4) return;
      // Outward normal pointing away from the face interior vertex O2.
      let nx = -dy/len, ny = dx/len;
      if (nx*(O2[0]-A2[0]) + ny*(O2[1]-A2[1]) > 0){ nx = -nx; ny = -ny; }
      const mx = (A2[0]+B2[0])/2, my = (A2[1]+B2[1])/2;
      const ang = Math.atan2(dy, dx) * 180 / Math.PI;
      if (code){
        // Attach glue tab to the first side of the pair only.
        if (idx === 0 && len > 3){
          const tw = Math.min(tabW, len * 0.45);
          const inset = Math.min(tw * 0.65, len * 0.25);
          const ux = dx/len, uy = dy/len;
          const t0 = [A2[0] + ux*inset + nx*tw, A2[1] + uy*inset + ny*tw];
          const t1 = [B2[0] - ux*inset + nx*tw, B2[1] - uy*inset + ny*tw];
          isl.tabs.push([A2, t0, t1, B2]);
          isl.labels.push({ text:code, x:mx + nx*tw*0.5, y:my + ny*tw*0.5, fs:Math.max(1.8, Math.min(3.5, tw*0.55)), ang });
        } else {
          const ofs = Math.min(2.6, Math.max(1.5, len * 0.14));
          isl.labels.push({ text:code, x:mx - nx*ofs, y:my - ny*ofs, fs:Math.max(1.8, Math.min(3.2, ofs*1.0)), ang });
        }
      }
    });
  }

  // Finalize island local coordinates (origin at min bbox corner).
  for (const isl of islands){
    let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
    const expand = ([x,y]) => { if(x<x0)x0=x; if(y<y0)y0=y; if(x>x1)x1=x; if(y>y1)y1=y; };
    for (const fi of isl.faces){
      const t = faces[fi].map(vi=>facePts2D[fi].get(vi));
      isl.tris2D.push(t);
      t.forEach(expand);
    }
    isl.tabs.forEach(tab=>tab.forEach(expand));
    const shift = ([x,y]) => [x - x0, y - y0];
    isl.tris2D = isl.tris2D.map(t=>t.map(shift));
    isl.cuts = isl.cuts.map(seg=>seg.map(shift));
    isl.tabs = isl.tabs.map(tab=>tab.map(shift));
    isl.folds = isl.folds.map(f=>({p0:shift(f.p0), p1:shift(f.p1), kind:f.kind}));
    isl.labels = isl.labels.map(l=>({...l, x:l.x-x0, y:l.y-y0}));
    isl.w = Math.max(1, x1 - x0);
    isl.h = Math.max(1, y1 - y0);
    isl.label = 'I' + (isl.id + 1);
    // Island centroid for number label
    let cx=0, cy=0;
    for (const t of isl.tris2D) for (const [x,y] of t){ cx+=x; cy+=y; }
    const cnt = isl.tris2D.length * 3 || 1;
    isl.cx = cx / cnt; isl.cy = cy / cnt;
    isl.area = isl.tris2D.reduce((s,t)=>s + Math.abs(cross2(t[0][0],t[0][1],t[1][0],t[1][1],t[2][0],t[2][1]))/2, 0);
  }

  // Pack islands onto sheets (shelf packing with 90° rotation check).
  const W = +P.sheetW - 2*P.margin, H = +P.sheetH - 2*P.margin, sp = +P.spacing, m = +P.margin;
  const items = islands.map(isl=>{
    const rot90 = isl.h > isl.w && isl.h <= W && isl.w <= H;
    const w = rot90 ? isl.h : isl.w, h = rot90 ? isl.w : isl.h;
    return { isl, rot90, w, h, over: (w > W || h > H) };
  }).sort((a,b)=>b.h - a.h);

  const sheets = [];
  let over = 0;
  const newSheet = () => {
    const s = { isUnfold:true, shelves:[], y:0, unfoldItems:[], pieces:[], materialId:P.material, thickness:+P.thick, groupKey:`unfold::${P.material}`, groupIdx:sheets.length+1 };
    sheets.push(s); return s;
  };
  for (const it of items){
    let placed = false;
    if (it.over){ over++; const s = newSheet(); s.y = H; it.x = 0; it.y = 0; s.unfoldItems.push(it); continue; }
    for (const s of sheets){
      for (const sh of s.shelves){ if (it.h <= sh.h && sh.x + it.w <= W){ it.x = sh.x; it.y = sh.y; sh.x += it.w + sp; s.unfoldItems.push(it); placed = true; break; } }
      if (placed) break;
      if (s.y + it.h <= H){ s.shelves.push({y:s.y, h:it.h, x:it.w+sp}); it.x = 0; it.y = s.y; s.y += it.h + sp; s.unfoldItems.push(it); placed = true; break; }
    }
    if (!placed){ const s = newSheet(); s.shelves.push({y:0, h:it.h, x:it.w+sp}); it.x = 0; it.y = 0; s.y = it.h + sp; s.unfoldItems.push(it); }
  }
  if (over) warn.push(['w_over',{n:over, w:P.sheetW, h:P.sheetH, at:0, fit:1}]);

  // Finalize sheet coordinates
  let totalArea = 0;
  sheets.forEach(sh=>{
    let sArea = 0;
    sh.unfoldItems = sh.unfoldItems.map(it=>{
      const ox = it.x + m, oy = it.y + m;
      const tf = ([x,y]) => it.rot90 ? [ox + y, oy + (it.isl.w - x)] : [ox + x, oy + y];
      sArea += it.isl.area;
      return {
        id: it.isl.id,
        label: it.isl.label,
        area: it.isl.area,
        faces: it.isl.faces.length,
        tabsCount: it.isl.tabs.length,
        tris: it.isl.tris2D.map(t=>t.map(tf)),
        cuts: it.isl.cuts.map(seg=>seg.map(tf)),
        tabs: it.isl.tabs.map(tab=>tab.map(tf)),
        folds: it.isl.folds.map(f=>({p0:tf(f.p0), p1:tf(f.p1), kind:f.kind})),
        labels: it.isl.labels.map(l=>{ const [x,y]=tf([l.x,l.y]); return {...l, x, y, ang:it.rot90?l.ang-90:l.ang}; }),
        c: tf([it.isl.cx, it.isl.cy]),
      };
    });
    sh.pieces = sh.unfoldItems.map(u=>({ slice:u.id, label:u.label, area:u.area, rings:[], guides:[] }));
    sh.usedArea = sArea;
    sh.usage = sArea / Math.max(1, P.sheetW * P.sheetH);
    totalArea += sArea;
  });

  // Build flat-shaded preview BufferGeometry & face-to-island lookup
  const previewPos = new Float32Array(F * 9);
  for (let fi = 0; fi < F; fi++){
    const [a,b,c] = faces[fi];
    const o = fi * 9;
    previewPos[o] = verts[a].x; previewPos[o+1] = verts[a].y; previewPos[o+2] = verts[a].z;
    previewPos[o+3] = verts[b].x; previewPos[o+4] = verts[b].y; previewPos[o+5] = verts[b].z;
    previewPos[o+6] = verts[c].x; previewPos[o+7] = verts[c].y; previewPos[o+8] = verts[c].z;
  }

  S.unfold = { islands, faces:F, pairs:pairSeq-1, faceToIsland, previewPos };
  S.slices = islands.map(isl=>({ i:isl.id, j:isl.id, fam:'I', h:0, phys:0, t:0, matId:P.material, ov:{}, ex:[], removed:false, facesCount:isl.faces.length, tabsCount:isl.tabs.length, area:isl.area }));
  S.pieces = S.slices.map(s=>({ slice:s.i, label:'I'+(s.i+1), area:s.area, thick:0, matId:P.material, ex:{outer:[], holes:[]}, cut:[] }));
  S.sheets = sheets;
  S.groups = [{ key:`unfold::${P.material}`, materialId:P.material, thickness:0, sheets:sheets.length, parts:islands.length, usage:sheets.length ? totalArea/(sheets.length*P.sheetW*P.sheetH) : 0 }];
  S.usage = sheets.length ? totalArea / (sheets.length * P.sheetW * P.sheetH) : 0;
  S.inHoles = 0;
  S.slots = pairSeq - 1;
  S.rodPts = []; S.rodLen = 0; S.rodRun = null;
  S.warn = warn;
}

export { buildTopo, clusterDecimate, computeUnfold, decimateMesh, placeTriangle2D, triOverlap2D };
