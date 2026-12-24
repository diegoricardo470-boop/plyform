// Plyform — Nesting: placing the parts on sheets.
// Copyright (C) 2026 Diego Navarro. Licensed under the GNU GPL v3 or later (see LICENSE and NOTICE).

import { edgeGap, partGap, CL, P, S, SC, normThick } from './core.js';
import { bboxOf, bboxRot, boolEx, exArea, exPaths, innerPoint, minRectAngle, offsetEx, rot, toMM } from './geometry.js';

// ---------- Sheet nesting ----------
// Parts are partitioned by (materialId, thickness) so different thicknesses never share a sheet.
// Within each group:
// 1) Each part is rotated to its minimum bounding rectangle.  2) Small parts are placed inside the holes
// of larger ones (rings inside rings), with exact contour checking.  3) The
// "host" parts are packed onto shelves.
const toCLpath = pts => pts.map(([x,y])=>({X:Math.round(x*SC), Y:Math.round(y*SC)}));
const tfPt = (p, tf) => { const r=rot(p, tf.a); return [r[0]+tf.tx, r[1]+tf.ty]; };
function nestGroup(groupPieces, W, H, sp, m, matId, thickness){
  const items = groupPieces.map(p=>{
    const rings = exPaths(p.cut).map(toMM), outer = rings[0];
    let a = minRectAngle(outer), b = bboxRot(outer, a);
    if (b.h > b.w){ a += Math.PI/2; b = bboxRot(outer, a); }
    if (b.w > W){ const a2=a+Math.PI/2, b2=bboxRot(outer,a2); if (b2.w<=W && b2.h<=H){ a=a2; b=b2; } }
    return {p, rings, a, b, over: b.w>W || b.h>H, foot: Math.abs(CL.Clipper.Area(p.cut[0].outer))/(SC*SC)};
  }).sort((x,y)=>y.foot-x.foot);

  // Available holes (in the frame of their top-level host part)
  const holeRegions = [];   // {top, free:ex[], bb:[x0,y0,x1,y1]}
  const addHoles = (top, it) => {
    for (const r of it.rings.slice(1)){
      let path = toCLpath(r.map(q=>tfPt(q, it.tf)));
      if (CL.Clipper.Area(path) < 0) path.reverse();
      const free = offsetEx([{outer:path, holes:[]}], -sp);
      if (free.length) holeRegions.push({top, free, bb:bboxOf(exPaths(free).flatMap(toMM))});
    }
  };
  const tryHoles = it => {
    for (const ang of [it.a, it.a+Math.PI/2]){
      const cb = bboxRot(it.rings[0], ang);
      for (const Hreg of holeRegions){
        if (!Hreg.free.length) continue;
        const [x0,y0,x1,y1] = Hreg.bb, fw=x1-x0-cb.w, fh=y1-y0-cb.h;
        if (fw < 0 || fh < 0) continue;
        if (it.foot > Hreg.free.reduce((s,e)=>s+exArea(e),0)) continue;
        const N=7;
        for (let j=0;j<=N;j++) for (let i=0;i<=N;i++){
          const tf = {a:ang, tx:x0+fw*i/N-cb.minx, ty:y0+fh*j/N-cb.miny};
          const path = toCLpath(it.rings[0].map(q=>tfPt(q,tf)));
          const out = boolEx(CL.ClipType.ctDifference, [{outer:path, holes:[]}], exPaths(Hreg.free));
          if (out.reduce((s,e)=>s+exArea(e),0) > 0.05) continue;
          it.tf = tf; Hreg.top.kids.push(it);
          Hreg.free = boolEx(CL.ClipType.ctDifference, Hreg.free, exPaths(offsetEx([{outer:path, holes:[]}], sp)));
          Hreg.bb = Hreg.free.length ? bboxOf(exPaths(Hreg.free).flatMap(toMM)) : Hreg.bb;
          addHoles(Hreg.top, it);
          return true;
        }
      }
    }
    return false;
  };
  const tops = []; let inHoles = 0;
  for (const it of items){
    if (holeRegions.length && tryHoles(it)){ inHoles++; continue; }
    it.tf = {a:it.a, tx:-it.b.minx, ty:-it.b.miny}; it.kids = [];
    tops.push(it); addHoles(it, it);
  }
  tops.sort((x,y)=>y.b.h-x.b.h);

  const sheets=[]; let over=0, overAt=-1, fit=1;
  const newSheet = () => { const s={shelves:[], y:0, items:[], materialId:matId, thickness, groupKey:`${matId}::${thickness}`}; sheets.push(s); return s; };
  for (const it of tops){
    const w=it.b.w, h=it.b.h; let placed=false;
    if (it.over){ over++; if (overAt<0) overAt=it.p.slice; fit=Math.min(fit, W/Math.max(it.b.w,1e-6), H/Math.max(it.b.h,1e-6)); const s=newSheet(); s.y=H; it.x=0; it.y=0; s.items.push(it); continue; }
    for (const s of sheets){
      for (const sh of s.shelves){ if (h<=sh.h && sh.x+w<=W){ it.x=sh.x; it.y=sh.y; sh.x+=w+sp; s.items.push(it); placed=true; break; } }
      if (placed) break;
      if (s.y+h<=H){ s.shelves.push({y:s.y, h, x:w+sp}); it.x=0; it.y=s.y; s.y+=h+sp; s.items.push(it); placed=true; break; }
    }
    if (!placed){ const s=newSheet(); s.shelves.push({y:0,h,x:w+sp}); it.x=0; it.y=0; s.y=h+sp; s.items.push(it); }
  }

  // Final sheet coordinates and labels
  let usedArea = 0;
  sheets.forEach((s, gi)=>{
    s.groupIdx = gi + 1;
    s.pieces = [];
    let sheetArea = 0;
    for (const top of s.items){
      const X = top.x+m, Y = top.y+m;
      for (const it of [top, ...top.kids]){
        const tf = q => { const r=tfPt(q, it.tf); return [r[0]+X, r[1]+Y]; };
        const rings = it.rings.map(r=>r.map(tf));
        const orig = exPaths([it.p.ex]).map(toMM).map(r=>r.map(tf));
        const guides = (it.p.guides||[]).map(g=>toMM(g).map(tf));
        const [lx,ly,ld] = innerPoint(orig, 10);
        const fs = Math.max(2, Math.min(7, ld*0.9));
        s.pieces.push({rings, guides, label:it.p.label, slice:it.p.slice, lx, ly, fs, area:it.p.area, thick:thickness, matId});
        sheetArea += it.p.area;
      }
    }
    s.usedArea = sheetArea;
    s.usage = sheetArea / Math.max(1, P.sheetW * P.sheetH);
    usedArea += sheetArea;
  });

  return { sheets, inHoles, over, overAt, fit, usedArea };
}
function nest(){
  const sp=partGap(), m=edgeGap(), W=+P.sheetW-2*m, H=+P.sheetH-2*m;
  const buckets = new Map();
  for (const p of S.pieces){
    const matId = p.matId || P.material;
    const thickness = normThick(p.thick || +P.thick);
    const key = `${matId}::${thickness}`;
    if (!buckets.has(key)) buckets.set(key, {key, materialId:matId, thickness, pieces:[]});
    buckets.get(key).pieces.push(p);
  }
  const ordered = [...buckets.values()].sort((a,b)=>a.materialId.localeCompare(b.materialId) || a.thickness - b.thickness);
  const allSheets = [], groups = [];
  let inHoles = 0, over = 0, overAt = -1, fit = 1;
  for (const g of ordered){
    const res = nestGroup(g.pieces, W, H, sp, m, g.materialId, g.thickness);
    allSheets.push(...res.sheets);
    inHoles += res.inHoles;
    over += res.over;
    if (res.overAt >= 0 && overAt < 0) overAt = res.overAt;
    fit = Math.min(fit, res.fit);
    const gUsage = res.sheets.length ? res.usedArea / (res.sheets.length * P.sheetW * P.sheetH) : 0;
    groups.push({key:g.key, materialId:g.materialId, thickness:g.thickness, sheets:res.sheets.length, parts:g.pieces.length, usage:gUsage});
  }
  if (over) S.warn.push(['w_over',{n:over,w:P.sheetW,h:P.sheetH,at:overAt,fit}]);
  const used = S.pieces.reduce((a,p)=>a+p.area,0);
  S.usage = allSheets.length ? used/(allSheets.length*P.sheetW*P.sheetH) : 0;
  S.inHoles = inHoles;
  S.sheets = allSheets;
  S.groups = groups;
}

export { nest, nestGroup, tfPt, toCLpath };
