// Plyform — Polygon helpers (Clipper), mesh slicing and cutting frames.
// Copyright (C) 2026 Diego Navarro. Licensed under the GNU GPL v3 or later (see LICENSE and NOTICE).

import * as THREE from 'three';
import { AXI, CL, P, S, SC, UV } from './core.js';

// ---------- Geometry helpers (Clipper) ----------
const exPaths = exs => exs.flatMap(e => [e.outer, ...e.holes]);
const ptree = () => new CL.PolyTree();
const toEx = pt => CL.JS.PolyTreeToExPolygons(pt);
function unionEO(paths){
  const c = new CL.Clipper(); c.AddPaths(paths, CL.PolyType.ptSubject, true);
  const t = ptree(); c.Execute(CL.ClipType.ctUnion, t, CL.PolyFillType.pftEvenOdd, CL.PolyFillType.pftEvenOdd);
  return toEx(t);
}
function boolEx(type, subjEx, clipPaths){
  const c = new CL.Clipper();
  c.AddPaths(exPaths(subjEx), CL.PolyType.ptSubject, true);
  c.AddPaths(clipPaths, CL.PolyType.ptClip, true);
  const t = ptree(); c.Execute(type, t, CL.PolyFillType.pftNonZero, CL.PolyFillType.pftNonZero);
  return toEx(t);
}
function offsetEx(exs, mm){
  if (!exs.length) return [];
  const co = new CL.ClipperOffset(2, 0.02*SC);
  co.AddPaths(exPaths(exs), CL.JoinType.jtRound, CL.EndType.etClosedPolygon);
  const t = ptree(); co.Execute(t, mm*SC); return toEx(t);
}
function clipOpen(openPaths, exs){
  if (!openPaths.length || !exs.length) return [];
  const c = new CL.Clipper();
  c.AddPaths(openPaths, CL.PolyType.ptSubject, false);
  c.AddPaths(exPaths(exs), CL.PolyType.ptClip, true);
  const t = ptree(); c.Execute(CL.ClipType.ctIntersection, t, CL.PolyFillType.pftNonZero, CL.PolyFillType.pftNonZero);
  return CL.Clipper.OpenPathsFromPolyTree(t);
}
const exArea = e => (Math.abs(CL.Clipper.Area(e.outer)) - e.holes.reduce((a,h)=>a+Math.abs(CL.Clipper.Area(h)),0)) / (SC*SC);
const toMM = path => path.map(p => [p.X/SC, p.Y/SC]);
function circle(cx, cy, r, n=40){ const o=[]; for(let i=0;i<n;i++){ const a=i/n*2*Math.PI; o.push({X:Math.round((cx+r*Math.cos(a))*SC), Y:Math.round((cy+r*Math.sin(a))*SC)}); } return o; }

function inRings(x, y, rings){
  let inside = false;
  for (const r of rings){
    for (let i=0, j=r.length-1; i<r.length; j=i++){
      const [xi,yi]=r[i], [xj,yj]=r[j];
      if ((yi>y)!==(yj>y) && x < (xj-xi)*(y-yi)/(yj-yi)+xi) inside = !inside;
    }
  }
  return inside;
}
function distRings(x, y, rings){
  let d = Infinity;
  for (const r of rings){
    for (let i=0, j=r.length-1; i<r.length; j=i++){
      const [ax,ay]=r[j], [bx,by]=r[i], dx=bx-ax, dy=by-ay;
      const L = dx*dx+dy*dy; let t = L ? ((x-ax)*dx+(y-ay)*dy)/L : 0; t = Math.max(0, Math.min(1, t));
      const ex=ax+t*dx-x, ey=ay+t*dy-y; d = Math.min(d, ex*ex+ey*ey);
    }
  }
  return Math.sqrt(d);
}
function bboxOf(pts){ let a=Infinity,b=Infinity,c=-Infinity,d=-Infinity; for(const [x,y] of pts){ if(x<a)a=x; if(y<b)b=y; if(x>c)c=x; if(y>d)d=y; } return [a,b,c,d]; }
// Interior point farthest from the edges (for labels and dowels)
function innerPoint(rings, N=14){
  const [x0,y0,x1,y1] = bboxOf(rings[0]);
  let best=null, bd=-1, sx=(x1-x0)/(N+1), sy=(y1-y0)/(N+1), cx=x0, cy=y0;
  for (let pass=0; pass<3; pass++){
    for (let i=1;i<=N;i++) for (let j=1;j<=N;j++){
      const x = cx + i*sx, y = cy + j*sy;
      if (!inRings(x,y,rings)) continue;
      const d = distRings(x,y,rings); if (d>bd){ bd=d; best=[x,y]; }
    }
    if (!best) break;
    cx = best[0]-sx*(N+1)/4; cy = best[1]-sy*(N+1)/4; sx/=2; sy/=2;
  }
  return best ? [best[0], best[1], bd] : [(x0+x1)/2, (y0+y1)/2, 0];
}
function hull(pts){
  const p = pts.slice().sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
  const cr=(o,a,b)=>(a[0]-o[0])*(b[1]-o[1])-(a[1]-o[1])*(b[0]-o[0]);
  const lo=[], up=[];
  for (const q of p){ while(lo.length>=2 && cr(lo[lo.length-2],lo[lo.length-1],q)<=0) lo.pop(); lo.push(q); }
  for (let i=p.length-1;i>=0;i--){ const q=p[i]; while(up.length>=2 && cr(up[up.length-2],up[up.length-1],q)<=0) up.pop(); up.push(q); }
  return lo.slice(0,-1).concat(up.slice(0,-1));
}
const rot = ([x,y], a) => [x*Math.cos(a)-y*Math.sin(a), x*Math.sin(a)+y*Math.cos(a)];
function bboxRot(pts, a){ const [x0,y0,x1,y1]=bboxOf(pts.map(p=>rot(p,a))); return {minx:x0, miny:y0, w:x1-x0, h:y1-y0}; }
function minRectAngle(pts){
  const h = hull(pts); let best=0, ba=Infinity;
  for (let i=0;i<h.length;i++){
    const [ax,ay]=h[i], [bx,by]=h[(i+1)%h.length];
    const a = -Math.atan2(by-ay, bx-ax), b = bboxRot(h, a), A = b.w*b.h;
    if (A < ba-1e-9){ ba=A; best=a; }
  }
  return best;
}

// ---------- Mesh slicing ----------
function sliceAt(pos, tmin, tmax, k, ui, vi, h){
  const segs = [];
  for (let t=0, n=tmin.length; t<n; t++){
    if (tmin[t] > h || tmax[t] < h) continue;
    const o = t*9, cross = [];
    for (const [a,b] of [[0,1],[1,2],[2,0]]){
      const A0=o+a*3, B0=o+b*3, ah = pos[A0+k] >= h, bh = pos[B0+k] >= h;
      if (ah === bh) continue;
      let A=A0, B=B0; // canonical order so both triangles sharing an edge yield the same point
      if (pos[A]>pos[B] || (pos[A]===pos[B] && (pos[A+1]>pos[B+1] || (pos[A+1]===pos[B+1] && pos[A+2]>pos[B+2])))) { A=B0; B=A0; }
      const s = (h-pos[A+k])/(pos[B+k]-pos[A+k]);
      cross.push([pos[A+ui]+s*(pos[B+ui]-pos[A+ui]), pos[A+vi]+s*(pos[B+vi]-pos[A+vi])]);
    }
    if (cross.length === 2) segs.push(cross);
  }
  return chain(segs);
}
function chain(segs){
  const key = p => Math.round(p[0]*1e4)+','+Math.round(p[1]*1e4);
  const map = new Map();
  segs.forEach((s,i)=>{ for (const e of [0,1]){ const kk=key(s[e]); let l=map.get(kk); if(!l){l=[];map.set(kk,l);} l.push(i); } });
  const used = new Uint8Array(segs.length), loops = []; let open = 0;
  for (let i=0;i<segs.length;i++){
    if (used[i]) continue; used[i]=1;
    const loop=[segs[i][0], segs[i][1]], start=key(segs[i][0]); let cur=segs[i][1], closed=false;
    for (let guard=0; guard<segs.length; guard++){
      const kk = key(cur); if (kk===start){ closed=true; break; }
      const cand = map.get(kk); let nx=-1;
      if (cand) for (const j of cand) if (!used[j]){ nx=j; break; }
      if (nx<0) break;
      used[nx]=1; const s=segs[nx]; cur = key(s[0])===kk ? s[1] : s[0]; loop.push(cur);
    }
    if (closed) loop.pop(); else open++;
    if (loop.length>=3) loops.push(loop);
  }
  return {loops, open};
}

// ---------- Cutting frame (any direction) ----------
// u, v: axes of each slice plane; n: cutting direction (u × v = n)
function frameVectors(){
  const E = [new THREE.Vector3(1,0,0), new THREE.Vector3(0,1,0), new THREE.Vector3(0,0,1)];
  if (P.axis!=='tilt'){ const [ui,vi]=UV[P.axis]; return {u:E[ui].clone(), v:E[vi].clone(), n:E[AXI[P.axis]].clone()}; }
  const t = (+P.tilt||0)*Math.PI/180, a = (+P.azim||0)*Math.PI/180;
  const n = new THREE.Vector3(Math.sin(t)*Math.cos(a), Math.sin(t)*Math.sin(a), Math.cos(t)).normalize();
  const ref = Math.abs(n.z) < 0.9 ? E[2] : E[0];
  const u = new THREE.Vector3().crossVectors(ref, n).normalize(), v = new THREE.Vector3().crossVectors(n, u);
  return {u, v, n};
}
// Projects the mesh onto the cutting frame: F stores (u, v, n) for each vertex, with minimum at 0
function frameFrom({u,v,n}){
  const p = S.pos, F = new Float64Array(p.length);
  const mn=[Infinity,Infinity,Infinity], mx=[-Infinity,-Infinity,-Infinity];
  for (let i=0;i<p.length;i+=3){
    const x=p[i], y=p[i+1], z=p[i+2];
    const a=x*u.x+y*u.y+z*u.z, b=x*v.x+y*v.y+z*v.z, c=x*n.x+y*n.y+z*n.z;
    F[i]=a; F[i+1]=b; F[i+2]=c;
    if(a<mn[0])mn[0]=a; if(a>mx[0])mx[0]=a; if(b<mn[1])mn[1]=b; if(b>mx[1])mx[1]=b; if(c<mn[2])mn[2]=c; if(c>mx[2])mx[2]=c;
  }
  for (let i=0;i<F.length;i++) F[i] -= mn[i%3];
  return {F, fdims:mx.map((m,i)=>m-mn[i]), frame:{u, v, n, off:mn}};
}
function prepareFrame(){ const r = frameFrom(frameVectors()); S.F = r.F; S.fdims = r.fdims; S.frame = r.frame; }
function frameMatrix(fr=S.frame){
  const {u,v,n,off} = fr;
  return new THREE.Matrix4().makeBasis(u,v,n).setPosition(u.clone().multiplyScalar(off[0]).addScaledVector(v, off[1]).addScaledVector(n, off[2]));
}

export { bboxOf, bboxRot, boolEx, chain, circle, clipOpen, distRings, exArea, exPaths, frameFrom, frameMatrix, frameVectors, hull, inRings, innerPoint, minRectAngle, offsetEx, prepareFrame, ptree, rot, sliceAt, toEx, toMM, unionEO };
