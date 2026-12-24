// Plyform — Slices for each technique: stacked, twist, waffle grid, spine & ribs, radial and slotted base.
// Copyright (C) 2026 Diego Navarro. Licensed under the GNU GPL v3 or later (see LICENSE and NOTICE).

import * as THREE from 'three';
import { CL, CNC_TOOLS, P, S, SC, axisLabel, effectiveThick, isCNC, isInterlocking, isLaser, isPrint, isRadial, isRibs, isWaffle, normThick, toolRadius } from './core.js';
import { bboxOf, boolEx, circle, clipOpen, distRings, exArea, exPaths, frameFrom, frameMatrix, inRings, innerPoint, offsetEx, prepareFrame, sliceAt, toMM, unionEO } from './geometry.js';

const bestSmallerTool = maxD => {
  const c = CNC_TOOLS.filter(d => d <= maxD - 1e-4);
  if (c.length) return c[c.length - 1];
  return Math.max(0.5, Math.floor(maxD * 2) / 2);
};

// Oblique 2.5D projected slot width for laser/CNC 3-axis cutting:
// w = t_ent / sin(theta) + t_rec * |cot(theta)| + fitClearance
function slotWidth25D(tEnt, tRec, thetaDeg, fitClearance){
  const deg = Math.max(1, Math.min(90, Math.abs(thetaDeg)));
  const rad = deg * Math.PI / 180;
  const s = Math.sin(rad), c = Math.cos(rad);
  return tEnt / s + tRec * Math.abs(c / s) + Math.max(0, fitClearance || 0);
}

// Compute oriented rectangle (CCW in Clipper units) centered along segment p0 -> p1 with width w.
function orientedRect(x0, y0, x1, y1, w){
  const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len * (w / 2), ny = dx / len * (w / 2);
  return [[x0+nx, y0+ny], [x0-nx, y0-ny], [x1-nx, y1-ny], [x1+nx, y1+ny]].map(([x,y])=>({X:Math.round(x*SC), Y:Math.round(y*SC)}));
}

// Dogbone / T-bone reliefs applied ONLY to the internal corners of assembly slots.
function slotReliefCircles(xEnd, yEnd, dirX, dirY, wSlot){
  const cnc = isCNC(), trR = toolRadius(), rel = (P.mfg && P.mfg.reliefType) || 'none';
  if (!cnc || trR <= 0 || rel === 'none') return [];
  const len = Math.hypot(dirX, dirY) || 1;
  const ux = dirX / len, uy = dirY / len;     // unit vector pointing into slot opening
  const nx = -uy, ny = ux;                    // unit vector perpendicular to slot axis
  const hw = wSlot / 2;
  const out = [];
  for (const sgn of [-1, 1]){
    const cx0 = xEnd + nx * sgn * hw, cy0 = yEnd + ny * sgn * hw;
    if (rel === 'dogbone'){
      const d = trR / Math.SQRT2;
      out.push(circle(cx0 - nx * sgn * d + ux * d, cy0 - ny * sgn * d + uy * d, trR, 20));
    } else if (rel === 'tbone'){
      out.push(circle(cx0 + ux * trR, cy0 + uy * trR, trR, 20));
    }
  }
  return out;
}

// Parametric ray intervals [s0, s1] where point pt + s * dir lies inside 2D rings (even-odd).
function spansAlongRay(rs, pt, dir){
  const px = pt[0], py = pt[1], dx = dir[0], dy = dir[1];
  const ss = [];
  for (const r of rs){
    for (let q = 0; q < r.length; q++){
      const [x1, y1] = r[q], [x2, y2] = r[(q + 1) % r.length];
      const ex = x2 - x1, ey = y2 - y1;
      const denom = dx * ey - dy * ex;
      if (Math.abs(denom) < 1e-10) continue;
      const qx = x1 - px, qy = y1 - py;
      const s = (qx * ey - qy * ex) / denom;
      const t = (qx * dy - qy * dx) / denom;
      if (t >= 0 && t < 1) ss.push(s);
    }
  }
  ss.sort((a, b) => a - b);
  const out = [];
  for (let q = 0; q + 1 < ss.length; q += 2) out.push([ss[q], ss[q + 1]]);
  return out;
}

// 3D intersection line between two planes: returns {p0, dir, thetaDeg} or null if parallel.
function intersectPlanes3D(frA, hA, frB, hB){
  const nA = frA.n, nB = frB.n;
  const d = new THREE.Vector3().crossVectors(nA, nB);
  const sinT = d.length();
  if (sinT < 1e-3) return null;
  const dot = nA.dot(nB);
  const thetaDeg = Math.asin(Math.min(1, sinT)) * 180 / Math.PI;
  const dir = d.divideScalar(sinT);
  const dA = frA.off[2] + hA, dB = frB.off[2] + hB;
  const det = 1 - dot * dot;
  if (Math.abs(det) < 1e-6) return null;
  const c1 = (dA - dot * dB) / det, c2 = (dB - dot * dA) / det;
  const p0 = nA.clone().multiplyScalar(c1).addScaledVector(nB, c2);
  return { p0, dir, thetaDeg };
}

// Apply pairwise half-lap slots between two sets of slices using 3D plane intersection + 2.5D compensation.
function applyInterlockingSlots(setA, setB, rings, fit, addCut, stats, mode){
  for (const a of setA){
    const rA = rings.get(a); if (!rA || !rA.length) continue;
    for (const b of setB){
      const rB = rings.get(b); if (!rB || !rB.length) continue;
      const ix = intersectPlanes3D(a.fr, a.h, b.fr, b.h);
      if (!ix) continue;
      const { p0, dir, thetaDeg } = ix;
      const ptA = [p0.dot(a.fr.u) - a.fr.off[0], p0.dot(a.fr.v) - a.fr.off[1]];
      const dirA = [dir.dot(a.fr.u), dir.dot(a.fr.v)];
      const ptB = [p0.dot(b.fr.u) - b.fr.off[0], p0.dot(b.fr.v) - b.fr.off[1]];
      const dirB = [dir.dot(b.fr.u), dir.dot(b.fr.v)];
      const sa = spansAlongRay(rA, ptA, dirA); if (!sa.length) continue;
      const sb = spansAlongRay(rB, ptB, dirB); if (!sb.length) continue;
      const wA = slotWidth25D(b.t, a.t, thetaDeg, fit);
      const wB = slotWidth25D(a.t, b.t, thetaDeg, fit);
      for (const [a0, a1] of sa) for (const [b0, b1] of sb){
        const lo = Math.max(a0, b0), hi = Math.min(a1, b1);
        if (hi - lo < 2) continue;
        const mid = (lo + hi) / 2;
        if (thetaDeg < stats.minTheta) stats.minTheta = thetaDeg;
        if (wA < stats.minSlotW){ stats.minSlotW = wA; stats.minSlotT = b.t; }
        if (wB < stats.minSlotW){ stats.minSlotW = wB; stats.minSlotT = a.t; }

        // Ensure canonical direction so A cuts from high side and B cuts from low side consistently.
        let sEndA = mid, sOpenA = a1 + 2;
        let sEndB = mid, sOpenB = b0 - 2;
        if (mode === 'radialRing'){
          // For radial rings, cut rib outward/inward symmetrically relative to the ring's crossing point.
          const ra0 = Math.hypot(ptA[0] + dirA[0]*a0, ptA[1] + dirA[1]*a0);
          const ra1 = Math.hypot(ptA[0] + dirA[0]*a1, ptA[1] + dirA[1]*a1);
          if (ra1 < ra0){ sEndA = mid; sOpenA = a0 - 2; sEndB = mid; sOpenB = b1 + 2; }
        }
        const ax0 = ptA[0] + dirA[0]*sEndA, ay0 = ptA[1] + dirA[1]*sEndA;
        const ax1 = ptA[0] + dirA[0]*sOpenA, ay1 = ptA[1] + dirA[1]*sOpenA;
        addCut(a, orientedRect(ax0, ay0, ax1, ay1, wA));
        for (const c of slotReliefCircles(ax0, ay0, ax1-ax0, ay1-ay0, wA)) addCut(a, c);

        const bx0 = ptB[0] + dirB[0]*sEndB, by0 = ptB[1] + dirB[1]*sEndB;
        const bx1 = ptB[0] + dirB[0]*sOpenB, by1 = ptB[1] + dirB[1]*sOpenB;
        addCut(b, orientedRect(bx0, by0, bx1, by1, wB));
        for (const c of slotReliefCircles(bx0, by0, bx1-bx0, by1-by0, wB)) addCut(b, c);

        stats.nSlots++;
      }
    }
  }
}

// ---------- Rotation helper for universal Pitch / Yaw ----------
function rotateVecAround(vec, axis, deg){
  if (!deg) return vec.clone();
  return vec.clone().applyAxisAngle(axis.clone().normalize(), deg * Math.PI / 180);
}

// ---------- Slice computation ----------
const sliceName = s => s.fam === 'BASE' ? 'BASE' : s.fam ? s.fam + (s.j+1) : String(s.i+1);
const sliceAx = s => {
  if (s.fam === 'BASE') return 'Z';
  if (s.fam === 'A') return 'X';
  if (s.fam === 'B') return 'Y';
  if (s.fam === 'S') return 'S';
  if (s.fam === 'R') return 'R';
  if (s.fam === 'K') return '∠';
  if (s.fam === 'C') return '○';
  return axisLabel();
};

function pushSliceFromFrame(slices, frObj, h, i, fam, j, extra){
  const pos = frObj.F, nt = pos.length / 9;
  const tmin = new Float64Array(nt), tmax = new Float64Array(nt);
  for (let q = 0; q < nt; q++){
    const a = pos[q*9+2], b = pos[q*9+5], c = pos[q*9+8];
    tmin[q] = Math.min(a,b,c); tmax[q] = Math.max(a,b,c);
  }
  const ov = S.ov[i] || {}, ti = effectiveThick(i, fam);
  const {loops, open} = sliceAt(pos, tmin, tmax, 2, 0, 1, h);
  let ex = loops.length ? unionEO(CL.Clipper.CleanPolygons(loops.map(l=>l.map(p=>({X:Math.round(p[0]*SC), Y:Math.round(p[1]*SC)}))), 0.01*SC)) : [];
  ex = ex.filter(e => exArea(e) > 1);
  slices.push({i, j, fam, fr:frObj.frame, h, phys:h - ti/2, t:ti, matId:P.material, tOv:ov.thickness!=null, ov, ex, removed:!!ov.removed, ...extra});
  return open;
}

function finalizeInterlockingWarnings(stats, warn){
  S.slots = stats.nSlots;
  const td = +(P.mfg && P.mfg.toolDiameter) || 0;
  if (stats.nSlots === 0 && stats.hasBoth) warn.push(['w_noslots']);
  if (isCNC() && td > 0 && stats.nSlots > 0 && stats.minSlotW < td - 1e-4){
    warn.push(['w_cnc_slot',{w:+(stats.minSlotW.toFixed(2)), d:td, t:stats.minSlotT, suggestD:bestSmallerTool(stats.minSlotW)}]);
  }
  if (stats.minTheta < 45 - 1e-3){
    warn.push(['w_tilt_angle',{ang:Math.round(stats.minTheta*10)/10}]);
  }
}

// Compute safe clamped move limits for parallel ribs within the same family.
function clampParallelRibPositions(famSlices, L){
  const act = famSlices.filter(s => !s.removed);
  // First clamp each rib to model bounds [t/2, L - t/2], then push apart slightly if two ribs collide.
  for (const s of act){
    const pad = s.t / 2;
    s.h = Math.max(pad + 0.01, Math.min(L - pad - 0.01, s.h));
  }
  act.sort((a, b) => a.h - b.h);
  for (let k = 1; k < act.length; k++){
    const minH = act[k-1].h + (act[k-1].t + act[k].t) / 2 + 0.5;
    if (act[k].h < minH) act[k].h = Math.min(L - act[k].t/2 - 0.01, minH);
  }
  for (const s of act) s.phys = s.h - s.t / 2;
}

function computeSlices(){
  const warn = [];
  S.slots = 0;
  if (isWaffle() || isRibs() || isRadial()){
    S.rodPts = []; S.rodLen = 0; S.rodRun = null;
    const slices = isWaffle() ? waffleSlices(warn) : isRibs() ? ribsSlices(warn) : radialSlices(warn);
    if (P.slottedBase) maybeAddSlottedBase(slices, warn);
    return finishPieces(slices, warn);
  }
  prepareFrame();
  const k=2, ui=0, vi=1, L=S.fdims[2];
  const g = Math.max(0, +P.gap);
  const pos=S.F, nt=pos.length/9;
  const tmin=new Float64Array(nt), tmax=new Float64Array(nt);
  for (let j=0;j<nt;j++){ const a=pos[j*9+k], b=pos[j*9+3+k], c=pos[j*9+6+k]; tmin[j]=Math.min(a,b,c); tmax[j]=Math.max(a,b,c); }

  const slices=[]; let acc=0, phys=0, openTotal=0;
  for (let i=0;;i++){
    if (i>=500){ warn.push(['w_limit']); break; }
    const ov = S.ov[i] || {};
    const ti = effectiveThick(i, null);
    if (i>0){
      const prevT = slices[i-1].t;
      acc += prevT + g;
      phys = Math.max(slices[i-1].phys + prevT, phys + (+ov.move||0));   // manual move opens or closes the preceding gap
    }
    const start = P.gapMode==='shift' ? acc : phys;
    if (start >= L-1e-6) break;
    const h = start + Math.min(ti, L-start)/2;
    const {loops, open} = sliceAt(pos, tmin, tmax, k, ui, vi, h); openTotal += open;
    let ex = loops.length ? unionEO(CL.Clipper.CleanPolygons(loops.map(l=>l.map(p=>({X:Math.round(p[0]*SC), Y:Math.round(p[1]*SC)}))), 0.01*SC)) : [];
    ex = ex.filter(e => exArea(e) > 1);
    const rotDeg = (+ov.rot||0) + (P.tech==='twist' ? i*(+P.twist||0) : 0);   // twist: each slice rotates a bit more
    if (+ov.dx || +ov.dy || rotDeg){   // shift and rotate the slice (rotation is around the model's center axis)
      const r=rotDeg*Math.PI/180, c=Math.cos(r), sn=Math.sin(r), cx=S.fdims[ui]/2*SC, cy=S.fdims[vi]/2*SC, tx=(+ov.dx||0)*SC, ty=(+ov.dy||0)*SC;
      const tf = path => path.map(q=>{ const x=q.X-cx, y=q.Y-cy; return {X:Math.round(cx + x*c - y*sn + tx), Y:Math.round(cy + x*sn + y*c + ty)}; });
      ex = ex.map(e=>({outer:tf(e.outer), holes:e.holes.map(tf)}));
    }
    slices.push({i, h, phys, t:ti, matId:P.material, tOv:ov.thickness!=null, ov, ex, removed:!!ov.removed});
    phys += ti + g;
  }
  if (openTotal) warn.push(['w_open',{n:openTotal}]);

  // Hollowing
  const n = slices.length;
  for (const s of slices){
    const hv = s.ov.hollow==='yes' ? true : s.ov.hollow==='no' ? false : (P.hollow && s.i>=+P.caps && s.i<n-(+P.caps));
    s.hollowed = hv;
    if (hv && s.ex.length){
      const inner = offsetEx(s.ex, -Math.max(0.5,+P.wall));
      if (inner.length) s.ex = boolEx(CL.ClipType.ctDifference, s.ex, exPaths(inner)).filter(e=>exArea(e)>1);
    }
  }

  // Dowels: run through the longest continuous span of slices with a shared area,
  // starting from the largest gap (to support it). Slices outside the span cap the rod.
  S.rodPts=[]; S.rodLen=0; S.rodRun=null;
  const active = slices.filter(s=>!s.removed && s.ex.length);
  const nr = +P.rods;
  if (nr>0 && active.length){
    const r = Math.max(0.5,+P.rodD)/2, sumA = ex => ex.reduce((a,e)=>a+exArea(e),0);
    const safeOf = ex => offsetEx(ex, -(r+2));
    const candsOf = safe => {
      const out = [];
      for (const e of safe){
        const rings = exPaths([e]).map(toMM), [x0,y0,x1,y1] = bboxOf(rings[0]), N=24;
        for (let a=0;a<=N;a++) for (let b=0;b<=N;b++){ const x=x0+(x1-x0)*a/N, y=y0+(y1-y0)*b/N; if (inRings(x,y,rings)) out.push([x,y]); }
        if (!out.length){ const [x,y]=innerPoint(rings); if (inRings(x,y,rings)) out.push([x,y]); }
      }
      return out;
    };
    let lo=0, hi=0, bestGap=g+0.01;
    active.forEach((s,j)=>{ const nx=active[j+1]; if(!nx) return; const gp = nx.phys-(s.phys+s.t); if (gp>bestGap){ bestGap=gp; lo=j; hi=j+1; } });
    const noGap = hi===lo;
    // Without a gap, start from the largest slice. In a hollow object skip the solid caps:
    // they always win on area, but the rings next to them rarely share room for a dowel.
    if (noGap){ const rings = active.some(s=>s.hollowed); let ba=-1; active.forEach((s,j)=>{ if (rings && !s.hollowed) return; const A=sumA(s.ex); if(A>ba){ ba=A; lo=hi=j; } }); }
    let inter = hi>lo ? boolEx(CL.ClipType.ctIntersection, active[lo].ex, exPaths(active[hi].ex)) : active[lo].ex;
    let safe = safeOf(inter);
    if (safe.length){
      for (;;){
        const opts=[];
        for (const j of [lo-1, hi+1]){
          if (j<0 || j>=active.length) continue;
          const ni = boolEx(CL.ClipType.ctIntersection, inter, exPaths(active[j].ex)), ns = safeOf(ni), A = sumA(ns);
          if (A>0 && candsOf(ns).length >= nr) opts.push({j, ni, ns, A});
        }
        if (!opts.length) break;
        opts.sort((x,y)=>y.A-x.A); const o=opts[0];
        if (o.j<lo) lo=o.j; else hi=o.j; inter=o.ni; safe=o.ns;
      }
    }
    const cands = candsOf(safe);
    if (!cands.length){
      warn.push([bestGap>g+0.01 ? 'w_rod_gap' : 'w_rod_none']);
    } else {
      const pts = [];
      if (nr===1){ let best=null, bd=-1; const rings=exPaths(inter).map(toMM); for (const c of cands){ const d=distRings(c[0],c[1],rings); if(d>bd){bd=d;best=c;} } pts.push(best); }
      else {
        let bd=-1, pa=null, pb=null;
        for (let a=0;a<cands.length;a++) for (let b=a+1;b<cands.length;b++){ const d=(cands[a][0]-cands[b][0])**2+(cands[a][1]-cands[b][1])**2; if(d>bd){bd=d;pa=cands[a];pb=cands[b];} }
        if (pa && bd>(2*r+3)**2){ pts.push(pa, pb); } else pts.push(cands[0]);
        if (nr===3 && pts.length===2){ let best=null, bm=-1; for (const c of cands){ const m=Math.min(Math.hypot(c[0]-pa[0],c[1]-pa[1]), Math.hypot(c[0]-pb[0],c[1]-pb[1])); if(m>bm){bm=m;best=c;} } if (bm>2*r+3) pts.push(best); }
      }
      S.rodPts = pts;
      const run = active.slice(lo, hi+1);
      const holes = pts.map(([x,y])=>circle(x,y,r));
      for (const s of run) s.ex = boolEx(CL.ClipType.ctDifference, s.ex, holes).filter(e=>exArea(e)>1);
      S.rodRun = [run[0], run[run.length-1]];
      S.rodLen = (run[run.length-1].phys + run[run.length-1].t) - run[0].phys;
      if (pts.length < nr) warn.push(['w_rod_partial',{a:pts.length,b:nr}]);
      if (noGap && run.length < active.length/2) warn.push(['w_rod_short',{a:run[0].i+1,b:run[run.length-1].i+1,n:active.length}]);
      const td = +(P.mfg && P.mfg.toolDiameter) || 0;
      if (isCNC() && td > 0 && +P.rodD < td - 1e-4){
        warn.push(['w_cnc_rod',{d:+P.rodD, toolD:td, suggestD:bestSmallerTool(+P.rodD)}]);
      }
    }
  }
  if (P.slottedBase) maybeAddSlottedBase(slices, warn);
  finishPieces(slices, warn);
}

// ---------- Waffle grid (with per-rib movement, crossing angle and 2.5D tilt compensation) ----------
function waffleSlices(warn){
  const Z = new THREE.Vector3(0,0,1), X = new THREE.Vector3(1,0,0), Y = new THREE.Vector3(0,1,0);
  const wYaw = +P.wYaw || 0, wPitch = +P.wPitch || 0, crossDeg = Math.max(20, Math.min(90, +P.wCrossAngle || 90));
  const fit = Math.max(0, +(P.mfg ? P.mfg.fitClearance : P.slotFit) || 0);
  const tBaseA = P.thickA != null && +P.thickA >= 0.3 ? normThick(P.thickA) : normThick(P.thick);
  const tBaseB = P.thickB != null && +P.thickB >= 0.3 ? normThick(P.thickB) : normThick(P.thick);
  const pitch = Math.max(Math.max(tBaseA, tBaseB) + 2, +P.pitch||20);

  // Build base orthonormal axes with universal yaw/pitch, then tilt family B normal by crossing angle theta.
  const uA = rotateVecAround(rotateVecAround(Y, Z, wYaw), X, wPitch).normalize();
  const nA = rotateVecAround(rotateVecAround(X, Z, wYaw), X, wPitch).normalize();
  const vA = new THREE.Vector3().crossVectors(nA, uA).normalize();
  const rotB = (crossDeg - 90); // 0° when orthogonal (90° crossing)
  const nB = rotateVecAround(rotateVecAround(Y.clone().negate(), Z, wYaw + rotB), X, wPitch).normalize();
  const vB = vA.clone();
  const uB = new THREE.Vector3().crossVectors(vB, nB).normalize();

  const fams = [
    {fam:'A', tDef:tBaseA, r:frameFrom({u:uA, v:vA, n:nA})},
    {fam:'B', tDef:tBaseB, r:frameFrom({u:uB, v:vB, n:nB})}
  ];
  S.F = fams[0].r.F; S.frame = fams[0].r.frame;
  S.fdims = [fams[1].r.fdims[0], fams[0].r.fdims[0], fams[0].r.fdims[1]];

  const slices = []; let openTotal = 0;
  for (const {fam, tDef, r} of fams){
    const L = r.fdims[2];
    const cnt = Math.max(1, Math.floor((L - 2*tDef)/pitch) + 1), h0 = (L - (cnt-1)*pitch)/2;
    const famList = [];
    for (let j = 0; j < cnt; j++){
      const i = slices.length; if (i >= 500){ warn.push(['w_limit']); break; }
      const ov = S.ov[i] || {};
      const h = h0 + j * pitch + (+ov.move || 0) + 1e-3;
      const ti = effectiveThick(i, fam);
      const item = {i, j, fam, fr:r.frame, h, phys:h - ti/2, t:ti, matId:P.material, tOv:ov.thickness!=null, ov, ex:[], removed:!!ov.removed, rObj:r, L};
      famList.push(item); slices.push(item);
    }
    clampParallelRibPositions(famList, L);
    for (const s of famList){
      const tmp = [];
      openTotal += pushSliceFromFrame(tmp, s.rObj, s.h, s.i, s.fam, s.j, {});
      s.ex = tmp[0].ex;
      s.phys = s.h - s.t / 2;
      delete s.rObj;
    }
  }
  if (openTotal) warn.push(['w_open',{n:openTotal}]);

  const A = slices.filter(s=>s.fam==='A' && !s.removed && s.ex.length);
  const B = slices.filter(s=>s.fam==='B' && !s.removed && s.ex.length);
  const rings = new Map();
  for (const x of [...A, ...B]) rings.set(x, exPaths(x.ex).map(toMM));
  const cuts = new Map(), addCut = (x, path) => { if (!cuts.has(x)) cuts.set(x, []); cuts.get(x).push(path); };
  const stats = { nSlots:0, minSlotW:Infinity, minSlotT:Infinity, minTheta:90, hasBoth:A.length>0 && B.length>0 };
  applyInterlockingSlots(A, B, rings, fit, addCut, stats, 'waffle');
  for (const [x, ps] of cuts) x.ex = boolEx(CL.ClipType.ctDifference, x.ex, ps).filter(e=>exArea(e)>1);
  finalizeInterlockingWarnings(stats, warn);
  return slices;
}

// ---------- Spine & Ribs (1..3 configurable spines, straight or inclined) ----------
function ribsSlices(warn){
  const Z = new THREE.Vector3(0,0,1), X = new THREE.Vector3(1,0,0), Y = new THREE.Vector3(0,1,0);
  const yaw = +P.spineYaw || 0, tilt = Math.max(-60, Math.min(60, +P.spineTilt || 0));
  const fit = Math.max(0, +(P.mfg ? P.mfg.fitClearance : P.slotFit) || 0);
  const spineCnt = Math.max(1, Math.min(3, Math.round(+P.spineCount || 1)));
  const offX = +P.spineOffX || 0, offY = +P.spineOffY || 0;
  const tS = P.thickA != null && +P.thickA >= 0.3 ? normThick(P.thickA) : normThick(P.thick);
  const tR = P.thickB != null && +P.thickB >= 0.3 ? normThick(P.thickB) : normThick(P.thick);
  const pitch = Math.max(Math.max(tS, tR) + 2, +P.pitch || 20);

  // Spine planes run along uS (default X), normal along nS (default Y).
  const uS = rotateVecAround(X, Z, yaw).normalize();
  const nS = rotateVecAround(Y, Z, yaw).normalize();
  const vS = Z.clone();
  const rSpine = frameFrom({u:uS, v:vS, n:nS});

  // Transverse ribs: normal tilted by spineTilt around nS (creates oblique crossing angle theta = 90 - |tilt|).
  const nR = rotateVecAround(uS, nS, tilt).normalize();
  const vR = rotateVecAround(Z, nS, tilt).normalize();
  const uR = new THREE.Vector3().crossVectors(vR, nR).normalize();
  const rRib = frameFrom({u:uR, v:vR, n:nR});

  S.F = rRib.F; S.frame = rRib.frame;
  S.fdims = [rSpine.fdims[0], rSpine.fdims[2], rSpine.fdims[1]];

  const slices = []; let openTotal = 0;
  // Spines (family S)
  const LS = rSpine.fdims[2];
  const spread = spineCnt > 1 ? Math.min(LS * 0.55, 36 * (spineCnt - 1)) : 0;
  const sList = [];
  for (let j = 0; j < spineCnt; j++){
    const i = slices.length;
    const ov = S.ov[i] || {};
    const baseH = LS / 2 + offY + (spineCnt > 1 ? (-spread / 2 + spread * j / (spineCnt - 1)) : 0);
    const h = baseH + (+ov.move || 0) + 1e-3;
    const ti = effectiveThick(i, 'S');
    const item = {i, j, fam:'S', fr:rSpine.frame, h, phys:h - ti/2, t:ti, matId:P.material, tOv:ov.thickness!=null, ov, ex:[], removed:!!ov.removed, rObj:rSpine};
    sList.push(item); slices.push(item);
  }
  clampParallelRibPositions(sList, LS);

  // Transverse ribs (family R)
  const LR = rRib.fdims[2];
  const cntR = Math.max(1, Math.floor((LR - 2*tR)/pitch) + 1), h0R = (LR - (cntR - 1)*pitch)/2 + offX;
  const rList = [];
  for (let j = 0; j < cntR; j++){
    const i = slices.length; if (i >= 500){ warn.push(['w_limit']); break; }
    const ov = S.ov[i] || {};
    const h = h0R + j * pitch + (+ov.move || 0) + 1e-3;
    const ti = effectiveThick(i, 'R');
    const item = {i, j, fam:'R', fr:rRib.frame, h, phys:h - ti/2, t:ti, matId:P.material, tOv:ov.thickness!=null, ov, ex:[], removed:!!ov.removed, rObj:rRib};
    rList.push(item); slices.push(item);
  }
  clampParallelRibPositions(rList, LR);

  for (const s of slices){
    const tmp = [];
    openTotal += pushSliceFromFrame(tmp, s.rObj, s.h, s.i, s.fam, s.j, {});
    s.ex = tmp[0].ex;
    s.phys = s.h - s.t / 2;
    delete s.rObj;
  }
  if (openTotal) warn.push(['w_open',{n:openTotal}]);

  const Sfam = slices.filter(s=>s.fam==='S' && !s.removed && s.ex.length);
  const Rfam = slices.filter(s=>s.fam==='R' && !s.removed && s.ex.length);
  const rings = new Map();
  for (const x of [...Sfam, ...Rfam]) rings.set(x, exPaths(x.ex).map(toMM));
  const cuts = new Map(), addCut = (x, path) => { if (!cuts.has(x)) cuts.set(x, []); cuts.get(x).push(path); };
  const stats = { nSlots:0, minSlotW:Infinity, minSlotT:Infinity, minTheta:90, hasBoth:Sfam.length>0 && Rfam.length>0 };
  applyInterlockingSlots(Sfam, Rfam, rings, fit, addCut, stats, 'ribs');
  for (const [x, ps] of cuts) x.ex = boolEx(CL.ClipType.ctDifference, x.ex, ps).filter(e=>exArea(e)>1);
  finalizeInterlockingWarnings(stats, warn);
  return slices;
}

// ---------- Radial stereotomy (vertical/horizontal tilted axis + 0/1/2 slotted core rings) ----------
function radialSlices(warn){
  const E = {x:new THREE.Vector3(1,0,0), y:new THREE.Vector3(0,1,0), z:new THREE.Vector3(0,0,1)};
  const baseAx = E[P.radAxis] || E.z;
  const refA = Math.abs(baseAx.z) < 0.9 ? E.z : E.x;
  const pitch = Math.max(-45, Math.min(45, +P.radPitch || 0));
  const yaw = +P.radYaw || 0;
  const fit = Math.max(0, +(P.mfg ? P.mfg.fitClearance : P.slotFit) || 0);
  const nRings = Math.max(0, Math.min(2, Math.round(+P.radRings || 0)));

  const axis = rotateVecAround(rotateVecAround(baseAx, refA, pitch), baseAx, yaw).normalize();
  const seed = Math.abs(axis.z) < 0.9 ? E.z : E.x;
  const e1 = new THREE.Vector3().crossVectors(seed, axis).normalize();
  const e2 = new THREE.Vector3().crossVectors(axis, e1).normalize();

  // Compute model center in world coordinates + offset X/Y along (e1, e2).
  const center = new THREE.Vector3(S.dims[0]/2, S.dims[1]/2, S.dims[2]/2)
    .addScaledVector(e1, +P.radOffX || 0)
    .addScaledVector(e2, +P.radOffY || 0);

  // Parse custom angles if provided, else evenly spaced 360° / n.
  let angles = [];
  if ((P.radAngles || '').trim()){
    angles = P.radAngles.split(/[,;\s/]+/).map(s=>parseFloat(s)).filter(isFinite);
  }
  if (!angles.length){
    const n = Math.max(3, Math.min(36, Math.round(+P.radCount || 8)));
    for (let k = 0; k < n; k++) angles.push(yaw + (360 * k) / n);
  }
  const n = angles.length;

  // Frame for core rings (perpendicular to axis).
  const rCore = frameFrom({u:e1, v:e2, n:axis});
  S.F = rCore.F; S.frame = rCore.frame;
  S.fdims = [rCore.fdims[0], rCore.fdims[1], rCore.fdims[2]];

  const tDef = normThick(P.thick);
  const rNoCollide = n >= 3 ? (tDef / (2 * Math.sin(Math.PI / n))) + 1.5 : 0;
  const coreRadius = nRings > 0 ? Math.max(rNoCollide, Math.min(rCore.fdims[0], rCore.fdims[1]) * 0.14) : Math.max(2, rNoCollide);

  const slices = []; let openTotal = 0;
  const kList = [];
  // Radial half-plane ribs (family K)
  for (let j = 0; j < n; j++){
    const i = slices.length; if (i >= 500){ warn.push(['w_limit']); break; }
    const phi = angles[j] * Math.PI / 180;
    const uK = e1.clone().multiplyScalar(Math.cos(phi)).addScaledVector(e2, Math.sin(phi)).normalize();
    const vK = axis.clone();
    const nK = new THREE.Vector3().crossVectors(uK, vK).normalize();
    const rK = frameFrom({u:uK, v:vK, n:nK});
    const ov = S.ov[i] || {};
    const hCenter = center.dot(nK) - rK.frame.off[2];
    const h = hCenter + (+ov.move || 0) + 1e-3;
    const ti = effectiveThick(i, 'K');
    const tmp = [];
    openTotal += pushSliceFromFrame(tmp, rK, h, i, 'K', j, {phi:angles[j]});
    const s = tmp[0];
    // Clip to radial half-plane u >= uAxis + coreRadius so ribs do not overlap at the pole.
    const uAxis = center.dot(uK) - rK.frame.off[0];
    if (s.ex.length){
      const bb = bboxOf(exPaths(s.ex).flatMap(toMM));
      const maxU = Math.max(bb[2] + 5, uAxis + coreRadius + 5);
      const keepPoly = [[uAxis + coreRadius, bb[1] - 5], [maxU, bb[1] - 5], [maxU, bb[3] + 5], [uAxis + coreRadius, bb[3] + 5]]
        .map(([x,y])=>({X:Math.round(x*SC), Y:Math.round(y*SC)}));
      s.ex = boolEx(CL.ClipType.ctIntersection, s.ex, [keepPoly]).filter(e=>exArea(e)>1);
    }
    s.t = ti; s.phys = h - ti / 2; s.uAxis = uAxis; s.coreRadius = coreRadius;
    slices.push(s); kList.push(s);
  }

  // Horizontal slotted core rings (family C)
  const cList = [];
  if (nRings > 0){
    const L = rCore.fdims[2];
    const fracs = nRings === 1 ? [0.5] : [0.3, 0.7];
    const cx = center.dot(e1) - rCore.frame.off[0], cy = center.dot(e2) - rCore.frame.off[1];
    fracs.forEach((fr, j)=>{
      const i = slices.length;
      const ov = S.ov[i] || {};
      const h = L * fr + (+ov.move || 0) + 1e-3;
      const tmp = [];
      openTotal += pushSliceFromFrame(tmp, rCore, h, i, 'C', j, {});
      const s = tmp[0];
      if (s.ex.length){
        // Ring disk spans from coreRadius*0.65 (hollow center) to the lesser of actual contour and 48% model radius.
        const maxR = Math.max(coreRadius + 10, Math.min(rCore.fdims[0], rCore.fdims[1]) * 0.42);
        const outerDisk = circle(cx, cy, maxR, 48);
        const innerHole = circle(cx, cy, Math.max(4, coreRadius * 0.7), 36);
        let ring = boolEx(CL.ClipType.ctIntersection, s.ex, [outerDisk]);
        ring = boolEx(CL.ClipType.ctDifference, ring, [innerHole]).filter(e=>exArea(e)>1);
        if (ring.length) s.ex = ring;
      }
      slices.push(s); cList.push(s);
    });
  }
  if (openTotal) warn.push(['w_open',{n:openTotal}]);

  const Kfam = kList.filter(s=>!s.removed && s.ex.length);
  const Cfam = cList.filter(s=>!s.removed && s.ex.length);
  const rings = new Map();
  for (const x of [...Kfam, ...Cfam]) rings.set(x, exPaths(x.ex).map(toMM));
  const cuts = new Map(), addCut = (x, path) => { if (!cuts.has(x)) cuts.set(x, []); cuts.get(x).push(path); };
  const stats = { nSlots:0, minSlotW:Infinity, minSlotT:Infinity, minTheta:90, hasBoth:Kfam.length>0 && Cfam.length>0 };
  applyInterlockingSlots(Kfam, Cfam, rings, fit, addCut, stats, 'radialRing');
  for (const [x, ps] of cuts) x.ex = boolEx(CL.ClipType.ctDifference, x.ex, ps).filter(e=>exArea(e)>1);
  finalizeInterlockingWarnings(stats, warn);
  return slices;
}

// ---------- Slotted base plate generator ----------
function maybeAddSlottedBase(slices, warn){
  const active = slices.filter(s=>!s.removed && s.ex.length && s.fam !== 'BASE');
  if (!active.length) return;
  const Z = new THREE.Vector3(0,0,1), X = new THREE.Vector3(1,0,0), Y = new THREE.Vector3(0,1,0);
  const baseFrame = { u:X, v:Y, n:Z, off:[0, 0, 0] };
  const fit = Math.max(0, +(P.mfg ? P.mfg.fitClearance : P.slotFit) || 0);
  const tBase = normThick(P.thick);
  const margin = Math.max(4, +P.baseMargin || 12);

  // Determine the lowest Z point of all active slices and gather bottom slot footprints in world XY.
  let minZ = Infinity;
  const sliceBBoxes = [];
  for (const s of active){
    const M = frameMatrix(s.fr || S.frame);
    const ti = s.t || tBase;
    const pts = [];
    for (const e of s.ex) for (const [ux, vy] of toMM(e.outer)){
      const p0 = new THREE.Vector3(ux, vy, s.phys).applyMatrix4(M);
      const p1 = new THREE.Vector3(ux, vy, s.phys + ti).applyMatrix4(M);
      if (p0.z < minZ) minZ = p0.z;
      if (p1.z < minZ) minZ = p1.z;
      pts.push(p0, p1);
    }
    sliceBBoxes.push({ s, M, ti, pts });
  }
  if (!isFinite(minZ)) return;

  const bandZ = minZ + Math.max(tBase * 1.5, 4);
  const slotPolys = [];
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  const td = +(P.mfg && P.mfg.toolDiameter) || 0;
  let narrowBase = false;

  // If slots cross each other (e.g. waffle grid), keep a small solid bridge around crossings so the base stays one piece.
  const prevSlotsEx = [];
  const rawSlots = [];
  for (const { s, ti, pts } of sliceBBoxes){
    const nVec = (s.fr || S.frame).n;
    // Skip slices nearly parallel to XY (like horizontal stack layers or core rings).
    const sinTheta = Math.sqrt(Math.max(0, 1 - Math.pow(nVec.dot(Z), 2)));
    const thetaDeg = Math.asin(Math.min(1, sinTheta)) * 180 / Math.PI;
    if (thetaDeg < 15) continue;
    const lowPts = pts.filter(p => p.z <= bandZ);
    if (lowPts.length < 2) continue;

    // Project low points onto slice's horizontal direction in XY (perpendicular to nVec.xy).
    const hDir = new THREE.Vector2(-nVec.y, nVec.x);
    if (hDir.length() < 1e-4) continue;
    hDir.normalize();
    let pMin = Infinity, pMax = -Infinity, sumN = 0;
    const nXY = new THREE.Vector2(nVec.x, nVec.y).normalize();
    for (const p of lowPts){
      const proj = p.x * hDir.x + p.y * hDir.y;
      if (proj < pMin) pMin = proj;
      if (proj > pMax) pMax = proj;
      sumN += p.x * nXY.x + p.y * nXY.y;
    }
    if (pMax - pMin < 3) continue;
    const avgN = sumN / lowPts.length;
    const wSlot = slotWidth25D(ti, tBase, thetaDeg, fit);
    if (isCNC() && td > 0 && wSlot < td - 1e-4) narrowBase = true;
    const ax = hDir.x * pMin + nXY.x * avgN, ay = hDir.y * pMin + nXY.y * avgN;
    const bx = hDir.x * pMax + nXY.x * avgN, by = hDir.y * pMax + nXY.y * avgN;
    const slot = orientedRect(ax, ay, bx, by, wSlot);
    rawSlots.push(slot);
    for (const q of slot){
      const x = q.X / SC, y = q.Y / SC;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
  }
  if (!rawSlots.length) return;
  for (const slot of rawSlots){
    let sEx = [{outer:slot, holes:[]}];
    if (prevSlotsEx.length){
      // Subtract a padded envelope of previously placed slots to keep solid bridges at crossings.
      const guard = offsetEx(prevSlotsEx, 3.0);
      if (guard.length) sEx = boolEx(CL.ClipType.ctDifference, sEx, exPaths(guard)).filter(e=>exArea(e)>2);
    }
    for (const e of sEx){ slotPolys.push(e.outer); prevSlotsEx.push(e); }
  }
  if (!slotPolys.length) return;

  // Rounded base rectangle enclosing all female slots with configurable margin.
  const x0 = minX - margin, x1 = maxX + margin, y0 = minY - margin, y1 = maxY + margin;
  const rCorner = Math.min(8, (x1 - x0) * 0.1, (y1 - y0) * 0.1);
  const baseOuter = [];
  const corners = [[x1 - rCorner, y1 - rCorner, 0], [x0 + rCorner, y1 - rCorner, Math.PI/2], [x0 + rCorner, y0 + rCorner, Math.PI], [x1 - rCorner, y0 + rCorner, Math.PI*1.5]];
  for (const [cx, cy, a0] of corners){
    for (let k = 0; k <= 5; k++){
      const a = a0 + (Math.PI / 2) * (k / 5);
      baseOuter.push({X:Math.round((cx + rCorner*Math.cos(a))*SC), Y:Math.round((cy + rCorner*Math.sin(a))*SC)});
    }
  }
  let baseEx = boolEx(CL.ClipType.ctDifference, [{outer:baseOuter, holes:[]}], slotPolys).filter(e=>exArea(e)>1);
  if (!baseEx.length) return;
  const i = slices.length;
  slices.push({i, j:0, fam:'BASE', fr:baseFrame, h:minZ, phys:minZ - tBase * 0.35, t:tBase, matId:P.material, tOv:false, ov:{}, ex:baseEx, removed:false});
  if (narrowBase) warn.push(['w_cnc_slot',{w:+(tBase+fit).toFixed(2), d:td, t:tBase, suggestD:bestSmallerTool(tBase+fit)}]);
}

function finishPieces(slices, warn){
  // Parts (each island of a slice is a part)
  const pieces=[]; let tiny=0, tinyAt=-1;
  for (const s of slices){
    if (s.removed) continue;
    s.pieces = [];
    s.ex.forEach((e,j)=>{
      const a = exArea(e); if (a<25){ tiny++; if (tinyAt<0) tinyAt=s.i; }
      const p = {slice:s.i, label:sliceName(s)+(s.ex.length>1?String.fromCharCode(97+j):''), ex:e, area:a, thick:s.t||normThick(P.thick), matId:s.matId||P.material};
      s.pieces.push(p); pieces.push(p);
    });
  }
  if (tiny) warn.push(['w_tiny',{n:tiny, at:tinyAt}]);
  // Glue guides: outline of the next slice, clipped to the part (stacked/twist only)
  if (P.guide && !isInterlocking()){
    for (const s of slices){
      if (s.removed || s.fam === 'BASE') continue;
      const nx = slices[s.i+1];
      if (!nx || nx.removed || nx.fam === 'BASE' || !nx.ex.length) continue;
      const open = exPaths(nx.ex).map(p=>p.concat([p[0]]));
      for (const p of s.pieces) p.guides = clipOpen(open, [p.ex]);
    }
  }
  // CNC diagnostic: detect internal pockets/holes narrower than toolDiameter (excluding dowels already checked).
  const mfg = P.mfg || {};
  const cnc = isCNC(), td = +mfg.toolDiameter || 0;
  if (cnc && td > 0){
    let narrow = 0, narrowAt = -1;
    const isDowelHole = hole => {
      if (isInterlocking() || !S.rodPts.length) return false;
      const [x0,y0,x1,y1] = bboxOf(toMM(hole));
      const cx = (x0+x1)/2, cy = (y0+y1)/2, tol = (+P.rodD||0)/2 + 0.6;
      return S.rodPts.some(([rx,ry]) => Math.hypot(cx-rx, cy-ry) < tol && (x1-x0) < (+P.rodD||0)+1.2 && (y1-y0) < (+P.rodD||0)+1.2);
    };
    for (const s of slices){
      if (s.removed || s.fam === 'BASE') continue;
      for (const e of s.ex){
        for (const h of e.holes){
          if (isDowelHole(h)) continue;
          const posH = CL.Clipper.Area(h) < 0 ? h.slice().reverse() : h;
          const fit = offsetEx([{outer:posH, holes:[]}], -td/2);
          if (!fit.length){ narrow++; if (narrowAt < 0) narrowAt = s.i; }
        }
      }
    }
    if (narrow) warn.push(['w_cnc_pocket',{n:narrow, at:narrowAt, d:td, suggestD:bestSmallerTool(Math.max(0.5, td - 0.5))}]);
  }
  // Export contour compensation by manufacturing process:
  // - Laser: optional outward kerf/2 offset when applyKerfOffset is enabled.
  // - CNC: NEVER offset by toolRadius (CAM handles toolpath compensation).
  // - 3D print: optional inward xyCompensation/2 clearance offset.
  const kerf = Math.max(0, +mfg.kerf || 0);
  const xyComp = Math.max(0, +mfg.xyCompensation || 0);
  for (const p of pieces){
    if (isLaser() && mfg.applyKerfOffset !== false && kerf > 0) p.cut = offsetEx([p.ex], kerf/2);
    else if (isPrint() && xyComp > 0){ const c = offsetEx([p.ex], -xyComp/2); p.cut = c.length ? c : [p.ex]; }
    else p.cut = [p.ex];
    if (!p.cut.length) p.cut = [p.ex];
  }

  S.slices=slices; S.pieces=pieces; S.warn=warn;
}

export { bestSmallerTool, computeSlices, finishPieces, intersectPlanes3D, maybeAddSlottedBase, radialSlices, ribsSlices, sliceAx, sliceName, slotWidth25D, waffleSlices };
