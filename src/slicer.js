// Plyform — Slices for each technique: stacked, twist and waffle grid.
// Copyright (C) 2026 Diego Navarro. Licensed under the GNU GPL v3 or later (see LICENSE and NOTICE).

import * as THREE from 'three';
import { CL, P, S, SC, axisLabel, isWaffle } from './core.js';
import { bboxOf, boolEx, circle, clipOpen, distRings, exArea, exPaths, frameFrom, inRings, innerPoint, offsetEx, prepareFrame, sliceAt, toMM, unionEO } from './geometry.js';

// ---------- Slice computation ----------
const sliceName = s => s.fam ? s.fam + (s.j+1) : String(s.i+1);
const sliceAx = s => s.fam ? (s.fam==='A' ? 'X' : 'Y') : axisLabel();
function computeSlices(){
  const warn = [];
  S.slots = 0;
  if (isWaffle()){ S.rodPts=[]; S.rodLen=0; S.rodRun=null; return finishPieces(waffleSlices(warn), warn); }
  prepareFrame();
  const k=2, ui=0, vi=1, L=S.fdims[2];
  const t=Math.max(0.3, +P.thick), g=Math.max(0, +P.gap);
  const pos=S.F, nt=pos.length/9;
  const tmin=new Float64Array(nt), tmax=new Float64Array(nt);
  for (let j=0;j<nt;j++){ const a=pos[j*9+k], b=pos[j*9+3+k], c=pos[j*9+6+k]; tmin[j]=Math.min(a,b,c); tmax[j]=Math.max(a,b,c); }

  const slices=[]; let phys=0, openTotal=0;
  for (let i=0;;i++){
    if (i>=500){ warn.push(['w_limit']); break; }
    const ov = S.ov[i] || {};
    if (i>0 && +ov.move) phys = Math.max(slices[i-1].phys + t, phys + (+ov.move));   // manual move opens or closes the preceding gap
    const start = P.gapMode==='shift' ? i*(t+g) : phys;
    if (start >= L-1e-6) break;
    const h = start + Math.min(t, L-start)/2;
    const {loops, open} = sliceAt(pos, tmin, tmax, k, ui, vi, h); openTotal += open;
    let ex = loops.length ? unionEO(CL.Clipper.CleanPolygons(loops.map(l=>l.map(p=>({X:Math.round(p[0]*SC), Y:Math.round(p[1]*SC)}))), 0.01*SC)) : [];
    ex = ex.filter(e => exArea(e) > 1);
    const rotDeg = (+ov.rot||0) + (P.tech==='twist' ? i*(+P.twist||0) : 0);   // twist: each slice rotates a bit more
    if (+ov.dx || +ov.dy || rotDeg){   // shift and rotate the slice (rotation is around the model's center axis)
      const r=rotDeg*Math.PI/180, c=Math.cos(r), sn=Math.sin(r), cx=S.fdims[ui]/2*SC, cy=S.fdims[vi]/2*SC, tx=(+ov.dx||0)*SC, ty=(+ov.dy||0)*SC;
      const tf = path => path.map(q=>{ const x=q.X-cx, y=q.Y-cy; return {X:Math.round(cx + x*c - y*sn + tx), Y:Math.round(cy + x*sn + y*c + ty)}; });
      ex = ex.map(e=>({outer:tf(e.outer), holes:e.holes.map(tf)}));
    }
    slices.push({i, h, phys, ov, ex, removed:!!ov.removed});
    phys += t + g;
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
    // Points where a dowel center fits (grid over the safe zone)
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
    active.forEach((s,j)=>{ const nx=active[j+1]; if(!nx) return; const gp = nx.phys-(s.phys+t); if (gp>bestGap){ bestGap=gp; lo=j; hi=j+1; } });
    if (hi===lo){ let ba=-1; active.forEach((s,j)=>{ const A=sumA(s.ex); if(A>ba){ ba=A; lo=hi=j; } }); }
    let inter = hi>lo ? boolEx(CL.ClipType.ctIntersection, active[lo].ex, exPaths(active[hi].ex)) : active[lo].ex;
    let safe = safeOf(inter);
    if (safe.length){
      for (;;){
        const opts=[];
        for (const j of [lo-1, hi+1]){
          if (j<0 || j>=active.length) continue;
          const ni = boolEx(CL.ClipType.ctIntersection, inter, exPaths(active[j].ex)), ns = safeOf(ni), A = sumA(ns);
          if (A>0 && candsOf(ns).length >= nr) opts.push({j, ni, ns, A});   // only expand if the dowels still fit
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
      S.rodLen = (run[run.length-1].phys + t) - run[0].phys;
      if (pts.length < nr) warn.push(['w_rod_partial',{a:pts.length,b:nr}]);
    }
  }

  finishPieces(slices, warn);
}

// Waffle grid: vertical ribs along X (family A) and Y (family B) with half slots.
// Family A ribs have slots from the top and family B from the bottom, so they interlock without glue.
function waffleSlices(warn){
  const E = [new THREE.Vector3(1,0,0), new THREE.Vector3(0,1,0), new THREE.Vector3(0,0,1)];
  const t = Math.max(0.3, +P.thick), pitch = Math.max(2*t, +P.pitch||20), w = t + Math.max(0, +P.slotFit||0);
  const fams = [{fam:'A', r:frameFrom({u:E[1], v:E[2], n:E[0]})}, {fam:'B', r:frameFrom({u:E[0], v:E[2], n:E[1].clone().negate()})}];
  S.F = fams[0].r.F; S.frame = fams[0].r.frame;
  S.fdims = [fams[1].r.fdims[0], fams[0].r.fdims[0], fams[0].r.fdims[1]];   // model size in X, Y, Z
  const slices = []; let openTotal = 0;
  for (const {fam, r} of fams){
    const pos = r.F, nt = pos.length/9, L = r.fdims[2], tmin = new Float64Array(nt), tmax = new Float64Array(nt);
    for (let q=0;q<nt;q++){ const a=pos[q*9+2], b=pos[q*9+5], c=pos[q*9+8]; tmin[q]=Math.min(a,b,c); tmax[q]=Math.max(a,b,c); }
    const cnt = Math.max(1, Math.floor((L - 2*t)/pitch) + 1), h0 = (L - (cnt-1)*pitch)/2;   // ribs centered on the model
    for (let j=0;j<cnt;j++){
      const i = slices.length; if (i>=500){ warn.push(['w_limit']); break; }
      const ov = S.ov[i] || {}, h = h0 + j*pitch + 1e-3;   // 0.001 mm: avoids slicing right on vertices (open contours)
      const {loops, open} = sliceAt(pos, tmin, tmax, 2, 0, 1, h); openTotal += open;
      let ex = loops.length ? unionEO(CL.Clipper.CleanPolygons(loops.map(l=>l.map(p=>({X:Math.round(p[0]*SC), Y:Math.round(p[1]*SC)}))), 0.01*SC)) : [];
      ex = ex.filter(e => exArea(e) > 1);
      slices.push({i, j, fam, fr:r.frame, h, phys:h - t/2, ov, ex, removed:!!ov.removed});
    }
  }
  if (openTotal) warn.push(['w_open',{n:openTotal}]);
  // Slots: where an A rib and a B rib cross, each is cut halfway through the shared region
  const A = slices.filter(s=>s.fam==='A' && !s.removed && s.ex.length), B = slices.filter(s=>s.fam==='B' && !s.removed && s.ex.length);
  const fA = fams[0].r.frame, fB = fams[1].r.frame, rings = new Map();
  for (const x of [...A, ...B]) rings.set(x, exPaths(x.ex).map(toMM));
  const spans = (rs, u) => {   // vertical spans inside the part along line u (even-odd)
    const xs = [];
    for (const r of rs) for (let q=0;q<r.length;q++){ const [x1,y1]=r[q], [x2,y2]=r[(q+1)%r.length]; if ((x1<=u)!==(x2<=u)) xs.push(y1+(u-x1)*(y2-y1)/(x2-x1)); }
    xs.sort((a,b)=>a-b); const out=[]; for (let q=0;q+1<xs.length;q+=2) out.push([xs[q], xs[q+1]]); return out;
  };
  const rect = (x0,y0,x1,y1) => [[x0,y0],[x1,y0],[x1,y1],[x0,y1]].map(([x,y])=>({X:Math.round(x*SC), Y:Math.round(y*SC)}));
  const cuts = new Map(), addCut = (x, path) => { if (!cuts.has(x)) cuts.set(x, []); cuts.get(x).push(path); };
  let nSlots = 0;
  for (const a of A){
    const uB = fA.off[2] + a.h - fB.off[0];                  // X of rib A, in B coordinates
    for (const b of B){
      const uA = -(fB.off[2] + b.h) - fA.off[0];             // Y of rib B, in A coordinates
      const sa = spans(rings.get(a), uA); if (!sa.length) continue;
      const sb = spans(rings.get(b), uB);
      for (const [a0,a1] of sa) for (const [b0,b1] of sb){
        const lo = Math.max(a0,b0), hi = Math.min(a1,b1); if (hi - lo < 2) continue;
        const mid = (lo + hi)/2;
        addCut(a, rect(uA-w/2, mid, uA+w/2, a1+1));         // A: slot from top
        addCut(b, rect(uB-w/2, b0-1, uB+w/2, mid));         // B: slot from bottom
        nSlots++;
      }
    }
  }
  for (const [x, ps] of cuts) x.ex = boolEx(CL.ClipType.ctDifference, x.ex, ps).filter(e=>exArea(e)>1);
  S.slots = nSlots;
  if (A.length && B.length && !nSlots) warn.push(['w_noslots']);
  return slices;
}

function finishPieces(slices, warn){
  // Parts (each island of a slice is a part)
  const pieces=[]; let tiny=0, tinyAt=-1;
  for (const s of slices){
    if (s.removed) continue;
    s.pieces = [];
    s.ex.forEach((e,j)=>{
      const a = exArea(e); if (a<25){ tiny++; if (tinyAt<0) tinyAt=s.i; }
      const p = {slice:s.i, label:sliceName(s)+(s.ex.length>1?String.fromCharCode(97+j):''), ex:e, area:a};
      s.pieces.push(p); pieces.push(p);
    });
  }
  if (tiny) warn.push(['w_tiny',{n:tiny, at:tinyAt}]);
  // Glue guides: outline of the next slice, clipped to the part
  if (P.guide && !isWaffle()){
    for (const s of slices){
      if (s.removed) continue;
      const nx = slices[s.i+1];
      if (!nx || nx.removed || !nx.ex.length) continue;
      const open = exPaths(nx.ex).map(p=>p.concat([p[0]]));
      for (const p of s.pieces) p.guides = clipOpen(open, [p.ex]);
    }
  }
  // Kerf: the part grows by half a kerf to come out at size
  for (const p of pieces) p.cut = +P.kerf>0 ? offsetEx([p.ex], +P.kerf/2) : [p.ex];

  S.slices=slices; S.pieces=pieces; S.warn=warn;
}

export { computeSlices, finishPieces, sliceAx, sliceName, waffleSlices };
