// Plyform — SVG and DXF export.
// Copyright (C) 2026 Diego Navarro. Licensed under the GNU GPL v3 or later (see LICENSE and NOTICE).

import { P, S } from './core.js';
import { tr } from './i18n.js';

// ---------- Export ----------
const f2 = v => (Math.round(v*1000)/1000).toString();
const pathD = (r, Y) => 'M' + r.map(([x,y])=>f2(x)+' '+Y(y)).join('L') + 'Z';
function unfoldSVG(sh, preview){
  const W=+P.sheetW, H=+P.sheetH, Y = y => f2(H-y);
  let o = `<svg xmlns="http://www.w3.org/2000/svg" ${preview?'':`width="${W}mm" height="${H}mm" `}viewBox="0 0 ${W} ${H}">`;
  if (preview) o += `<rect class="paper" x="0" y="0" width="${W}" height="${H}" stroke-width="0.6"/>`;
  const sw = preview ? 0.45 : 0.12;
  const pe = preview ? ' pointer-events="none"' : '';
  if (preview){
    o += `<g id="preview_fill" stroke="none">`;
    sh.unfoldItems.forEach((it, j)=>{
      const d = it.tris.map(t=>pathD(t,Y)).join('') + it.tabs.map(t=>pathD(t,Y)).join('');
      o += `<path class="pc" d="${d}" data-slice="${it.id}" data-k="${j}"/>`;
    });
    o += `</g>`;
  }
  o += `<g id="cut" fill="none" stroke="#ff0000" stroke-width="${sw}"${pe}>`;
  for (const it of sh.unfoldItems){
    for (const [a,b] of it.cuts) o += `<line x1="${f2(a[0])}" y1="${Y(a[1])}" x2="${f2(b[0])}" y2="${Y(b[1])}"/>`;
    for (const tab of it.tabs){
      const d = `M${f2(tab[0][0])} ${Y(tab[0][1])}L${f2(tab[1][0])} ${Y(tab[1][1])}L${f2(tab[2][0])} ${Y(tab[2][1])}L${f2(tab[3][0])} ${Y(tab[3][1])}`;
      o += `<path d="${d}"/>`;
    }
  }
  o += `</g><g id="mountain_fold" fill="none" stroke="#009e73" stroke-width="${sw}" stroke-dasharray="3,2"${pe}>`;
  for (const it of sh.unfoldItems) for (const f of it.folds) if (f.kind==='mountain'){
    o += `<line x1="${f2(f.p0[0])}" y1="${Y(f.p0[1])}" x2="${f2(f.p1[0])}" y2="${Y(f.p1[1])}"/>`;
  }
  o += `</g><g id="valley_fold" fill="none" stroke="#0055ff" stroke-width="${sw}" stroke-dasharray="0.9,1.7"${pe}>`;
  for (const it of sh.unfoldItems) for (const f of it.folds) if (f.kind==='valley'){
    o += `<line x1="${f2(f.p0[0])}" y1="${Y(f.p0[1])}" x2="${f2(f.p1[0])}" y2="${Y(f.p1[1])}"/>`;
  }
  o += `</g><g id="engrave_text"${pe}>`;
  for (const it of sh.unfoldItems){
    o += `<text x="${f2(it.c[0])}" y="${Y(it.c[1])}" font-family="Arial" font-size="4.2" font-weight="700" text-anchor="middle" dominant-baseline="central" fill="#000">${it.label}</text>`;
    for (const l of it.labels){
      o += `<text x="${f2(l.x)}" y="${Y(l.y)}" font-family="Arial" font-size="${f2(l.fs)}" text-anchor="middle" dominant-baseline="central" fill="#111">${l.text}</text>`;
    }
  }
  return o + `</g></svg>`;
}
function unfoldDXF(sh){
  const L=['0','SECTION','2','HEADER','9','$ACADVER','1','AC1009','9','$INSUNITS','70','4','0','ENDSEC',
    '0','SECTION','2','TABLES','0','TABLE','2','LTYPE','70','2',
    '0','LTYPE','2','DASHED','70','0','3','Dashed','72','65','73','2','40','6','49','4','49','-2',
    '0','LTYPE','2','DOTTED','70','0','3','Dotted','72','65','73','2','40','3','49','1','49','-2',
    '0','ENDTAB','0','ENDSEC','0','SECTION','2','ENTITIES'];
  const line = (a, b, layer, color, ltype) => {
    L.push('0','LINE','8',layer,'62',color);
    if (ltype) L.push('6',ltype);
    L.push('10',f2(a[0]),'20',f2(a[1]),'30','0','11',f2(b[0]),'21',f2(b[1]),'31','0');
  };
  for (const it of sh.unfoldItems){
    for (const f of it.folds){
      if (f.kind==='mountain') line(f.p0, f.p1, 'MOUNTAIN_FOLD', '3', 'DASHED');
      else line(f.p0, f.p1, 'VALLEY_FOLD', '5', 'DOTTED');
    }
    for (const [a,b] of it.cuts) line(a, b, 'CUT', '1', null);
    for (const tab of it.tabs){
      line(tab[0], tab[1], 'CUT', '1', null);
      line(tab[1], tab[2], 'CUT', '1', null);
      line(tab[2], tab[3], 'CUT', '1', null);
    }
    L.push('0','TEXT','8','ENGRAVE_TEXT','62','7','10',f2(it.c[0]),'20',f2(it.c[1]),'30','0','40','4.2','1',it.label,'72','1','73','2','11',f2(it.c[0]),'21',f2(it.c[1]),'31','0');
    for (const l of it.labels){
      L.push('0','TEXT','8','ENGRAVE_TEXT','62','7','10',f2(l.x),'20',f2(l.y),'30','0','40',f2(l.fs),'1',l.text,'72','1','73','2','11',f2(l.x),'21',f2(l.y),'31','0');
    }
  }
  L.push('0','ENDSEC','0','EOF');
  return L.join('\r\n');
}
function sheetSVG(sh, preview){
  if (sh && sh.isUnfold) return unfoldSVG(sh, preview);
  const W=+P.sheetW, H=+P.sheetH, Y = y => f2(H-y);
  let o = `<svg xmlns="http://www.w3.org/2000/svg" ${preview?'':`width="${W}mm" height="${H}mm" `}viewBox="0 0 ${W} ${H}">`;
  if (preview) o += `<rect class="paper" x="0" y="0" width="${W}" height="${H}" stroke-width="0.6"/>`;
  const sw = preview ? 0.5 : 0.1;
  if (preview){
    // Preview fill keeps inner holes punched out via even-odd, while stroke layers stay separate.
    o += `<g id="preview_fill" stroke="none">`;
    sh.pieces.forEach((p,j)=>{
      const d = p.rings.map(r=>pathD(r,Y)).join('');
      o += `<path class="pc" d="${d}" fill-rule="evenodd" data-slice="${p.slice}" data-k="${j}"/>`;
    });
    o += `</g>`;
  }
  const pe = preview ? ' pointer-events="none"' : '';
  o += `<g id="cut_inner" fill="none" stroke="${preview?'#c026d3':'#ff00ff'}" stroke-width="${sw}"${pe}>`;
  for (const p of sh.pieces) for (const r of p.rings.slice(1)) o += `<path d="${pathD(r,Y)}"/>`;
  o += `</g><g id="cut_outer" fill="none" stroke="#ff0000" stroke-width="${sw}"${pe}>`;
  for (const p of sh.pieces) if (p.rings[0]) o += `<path d="${pathD(p.rings[0],Y)}"/>`;
  o += `</g><g id="score_guide" fill="none" stroke="${preview?'#3333ff':'#0000ff'}" stroke-width="${sw}"${pe}>`;
  for (const p of sh.pieces) for (const g of p.guides) o += `<polyline points="${g.map(([x,y])=>f2(x)+','+Y(y)).join(' ')}"/>`;
  o += `</g><g id="engrave_text">`;
  for (const p of sh.pieces) o += `<text x="${f2(p.lx)}" y="${Y(p.ly)}" font-family="Arial" font-size="${f2(p.fs)}" text-anchor="middle" dominant-baseline="central" fill="#000" pointer-events="none">${p.label}</text>`;
  return o + `</g></svg>`;
}
function sheetDXF(sh){
  if (sh && sh.isUnfold) return unfoldDXF(sh);
  const L=['0','SECTION','2','HEADER','9','$ACADVER','1','AC1009','9','$INSUNITS','70','4','0','ENDSEC','0','SECTION','2','ENTITIES'];
  const poly = (pts, layer, color, closed) => {
    L.push('0','POLYLINE','8',layer,'62',color,'66','1','10','0','20','0','30','0','70',closed?'1':'0');
    for (const [x,y] of pts) L.push('0','VERTEX','8',layer,'10',f2(x),'20',f2(y),'30','0');
    L.push('0','SEQEND','8',layer);
  };
  // Emit inner cuts before outer cuts so CAM tools following entity order cut inside-out.
  for (const p of sh.pieces) for (const r of p.rings.slice(1)) poly(r,'CUT_INNER','6',true);
  for (const p of sh.pieces) if (p.rings[0]) poly(p.rings[0],'CUT_OUTER','1',true);
  for (const p of sh.pieces) for (const g of p.guides) poly(g,'SCORE_GUIDE','5',false);
  for (const p of sh.pieces) L.push('0','TEXT','8','ENGRAVE_TEXT','62','7','10',f2(p.lx),'20',f2(p.ly),'30','0','40',f2(p.fs),'1',p.label,'72','1','73','2','11',f2(p.lx),'21',f2(p.ly),'31','0');
  L.push('0','ENDSEC','0','EOF');
  return L.join('\r\n');
}
function download(name, text, type){
  const a=document.createElement('a'); a.href=URL.createObjectURL(new Blob([text],{type})); a.download=name; a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href), 2000);
}
const baseName = () => (S.isDemo ? tr('demo_name') : (S.name||'model')).replace(/\.[^.]+$/,'').replace(/[^\w-]+/g,'_');

export { baseName, download, f2, sheetDXF, sheetSVG, unfoldDXF, unfoldSVG };
