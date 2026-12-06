// Plyform — SVG and DXF export.
// Copyright (C) 2026 Diego Navarro. Licensed under the GNU GPL v3 or later (see LICENSE and NOTICE).

import { P, S } from './core.js';
import { tr } from './i18n.js';

// ---------- Export ----------
const f2 = v => (Math.round(v*1000)/1000).toString();
function sheetSVG(sh, preview){
  const W=+P.sheetW, H=+P.sheetH, Y = y => f2(H-y);
  let o = `<svg xmlns="http://www.w3.org/2000/svg" ${preview?'':`width="${W}mm" height="${H}mm" `}viewBox="0 0 ${W} ${H}">`;
  if (preview) o += `<rect class="paper" x="0" y="0" width="${W}" height="${H}" stroke-width="0.6"/>`;
  const sw = preview ? 0.5 : 0.1;
  o += `<g id="cut" stroke="#ff0000" stroke-width="${sw}">`;
  sh.pieces.forEach((p,j)=>{
    const d = p.rings.map(r=>'M'+r.map(([x,y])=>f2(x)+' '+Y(y)).join('L')+'Z').join('');
    o += preview ? `<path class="pc" d="${d}" fill-rule="evenodd" data-slice="${p.slice}" data-k="${j}"/>` : `<path d="${d}" fill="none" fill-rule="evenodd"/>`;
  });
  o += `</g><g id="score_guides" fill="none" stroke="${preview?'#3333ff':'#0000ff'}" stroke-width="${sw}">`;
  for (const p of sh.pieces) for (const g of p.guides) o += `<polyline points="${g.map(([x,y])=>f2(x)+','+Y(y)).join(' ')}"/>`;
  o += `</g><g id="engrave_labels">`;
  for (const p of sh.pieces) o += `<text x="${f2(p.lx)}" y="${Y(p.ly)}" font-family="Arial" font-size="${f2(p.fs)}" text-anchor="middle" dominant-baseline="central" fill="#000" pointer-events="none">${p.label}</text>`;
  return o + `</g></svg>`;
}
function sheetDXF(sh){
  const L=['0','SECTION','2','HEADER','9','$ACADVER','1','AC1009','9','$INSUNITS','70','4','0','ENDSEC','0','SECTION','2','ENTITIES'];
  const poly = (pts, layer, color, closed) => {
    L.push('0','POLYLINE','8',layer,'62',color,'66','1','10','0','20','0','30','0','70',closed?'1':'0');
    for (const [x,y] of pts) L.push('0','VERTEX','8',layer,'10',f2(x),'20',f2(y),'30','0');
    L.push('0','SEQEND','8',layer);
  };
  for (const p of sh.pieces){
    for (const r of p.rings) poly(r,'CUT','1',true);
    for (const g of p.guides) poly(g,'SCORE','5',false);
    L.push('0','TEXT','8','ENGRAVE','62','7','10',f2(p.lx),'20',f2(p.ly),'30','0','40',f2(p.fs),'1',p.label,'72','1','73','2','11',f2(p.lx),'21',f2(p.ly),'31','0');
  }
  L.push('0','ENDSEC','0','EOF');
  return L.join('\r\n');
}
function download(name, text, type){
  const a=document.createElement('a'); a.href=URL.createObjectURL(new Blob([text],{type})); a.download=name; a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href), 2000);
}
const baseName = () => (S.isDemo ? tr('demo_name') : (S.name||'model')).replace(/\.[^.]+$/,'').replace(/[^\w-]+/g,'_');

export { baseName, download, f2, sheetDXF, sheetSVG };
