// Plyform — Shared constants, parameters and app state.
// Copyright (C) 2026 Diego Navarro. Licensed under the GNU GPL v3 or later (see LICENSE and NOTICE).

const CL = window.ClipperLib;
const VERSION = '0.2.1';
const REPO_URL = 'https://github.com/diegoricardo470-boop/plyform';
const SC = 1000;                       // 1 Clipper unit = 1 µm
const AXI = {x:0, y:1, z:2};
const UV  = {x:[1,2], y:[2,0], z:[0,1]}; // axes of each slice plane (u, v), with u × v = normal

// ---------- Parameters and state ----------
const PROCESSES = ['laser', 'cnc', 'print'];
const CNC_TOOLS = [2, 3, 3.175, 4, 6]; // common commercial endmill diameters (mm)
const RELIEF_TYPES = ['none', 'dogbone', 'tbone'];
// Presets by material × process (starting values; every field remains freely editable)
const MFG_PRESETS = {
  mdf:       { laser:{thick:3,   kerf:0.15, fitClearance:0,    applyKerfOffset:true}, cnc:{thick:6,   toolDiameter:3.175, fitClearance:0.20, reliefType:'dogbone'} },
  cardboard: { laser:{thick:3,   kerf:0.20, fitClearance:0,    applyKerfOffset:true}, cnc:{thick:5,   toolDiameter:3.175, fitClearance:0.15, reliefType:'none'} },
  chip:      { laser:{thick:2,   kerf:0.10, fitClearance:0,    applyKerfOffset:true}, cnc:{thick:2.5, toolDiameter:3.175, fitClearance:0.15, reliefType:'none'} },
  ply:       { laser:{thick:3,   kerf:0.15, fitClearance:0,    applyKerfOffset:true}, cnc:{thick:6,   toolDiameter:3.175, fitClearance:0.25, reliefType:'dogbone'} },
  acrylic:   { laser:{thick:3,   kerf:0.10, fitClearance:0.05, applyKerfOffset:true}, cnc:{thick:5,   toolDiameter:3.175, fitClearance:0.15, reliefType:'dogbone'} },
  print:     { print:{thick:2,   xyCompensation:0.10, bedWidth:256, bedDepth:256} },
};
const defaultMfg = () => ({
  process:'laser', kerf:0.15, applyKerfOffset:true,
  toolDiameter:3.175, fitClearance:0, reliefType:'dogbone',
  xyCompensation:0.10, bedWidth:256, bedDepth:256,
});
const P = { size:200, axis:'z', thick:3, thickPattern:'', thickA:null, thickB:null, gap:0, gapMode:'shift', hollow:false, wall:10, caps:1,
            rods:'0', rodD:6, guide:true, sheetW:600, sheetH:400, margin:5, spacing:3, kerf:0.15, material:'mdf', tilt:35, azim:0,
            tech:'stack', twist:3, pitch:20, slotFit:0, mfg:defaultMfg(),
            // Phase 4: universal tilt / interlocking / slotted base / spine & ribs / radial
            wYaw:0, wPitch:0, wCrossAngle:90,
            slottedBase:false, baseMargin:12,
            spineCount:1, spineOffX:0, spineOffY:0, spineTilt:0, spineYaw:0,
            radCount:8, radAxis:'z', radOffX:0, radOffY:0, radPitch:0, radYaw:0, radAngles:'', radRings:1,
            // Phase 6: papercraft unfolding
            unfoldFaces:100, tabWidth:5 };
const S = { raw:null, name:'', basePos:null, pos:null, dims:[0,0,0], baseDims:[0,0,0], ov:{}, mods:[], modSel:null, modWarn:[], slices:[], pieces:[], sheets:[], groups:[], sel:-1, selSet:new Set(), anchor:-1, hov:-1,
            unfold:null,
            warn:[], rodPts:[], rodLen:0, usage:0, fitCam:true, stage:'model', demoKey:null, tmode:'translate', readout:false };
const MAT_FILE_TAG = { mdf:'MDF', cardboard:'Cardboard', chip:'Chipboard', ply:'Plywood', acrylic:'Acrylic', print:'Print3D' };
const normThick = v => Math.round(Math.max(0.3, +v || 3) * 1000) / 1000;
function parseThickPattern(str){
  if (!str || typeof str !== 'string') return [];
  return str.split(/[,;\s/]+/).map(s=>parseFloat(s)).filter(n=>isFinite(n) && n>=0.3).map(normThick);
}
function baseThickAt(i, fam){
  if ((fam === 'A' || fam === 'S') && P.thickA != null && isFinite(+P.thickA) && +P.thickA >= 0.3) return normThick(P.thickA);
  if ((fam === 'B' || fam === 'R') && P.thickB != null && isFinite(+P.thickB) && +P.thickB >= 0.3) return normThick(P.thickB);
  if (!fam){
    const pat = parseThickPattern(P.thickPattern);
    if (pat.length) return pat[i % pat.length];
  }
  return normThick(P.thick);
}
function effectiveThick(i, fam){
  const ov = S.ov[i];
  if (ov && ov.thickness != null && isFinite(+ov.thickness) && +ov.thickness >= 0.3) return normThick(ov.thickness);
  return baseThickAt(i, fam);
}
// Materials: common thicknesses, typical kerf, color in 3D and in the sheets view
const MATERIALS = {
  mdf:       {thick:[3,6,9],     kerf:0.15, color:0xb88d5e, paper:'#e3cfae', piece:'#c99f6c'},
  cardboard: {thick:[3,5,7],     kerf:0.2,  color:0xc9a46e, paper:'#eadbb8', piece:'#d2b07a'},
  chip:      {thick:[1.5,2,2.5], kerf:0.1,  color:0x8f8b83, paper:'#d4d1ca', piece:'#a7a39a'},
  ply:       {thick:[3,6,9],     kerf:0.15, color:0xdcbd8e, paper:'#efe2c8', piece:'#ddc093'},
  acrylic:   {thick:[2,3,5],     kerf:0.1,  color:0x86c6d8, opacity:.72, paper:'#dbeef3', piece:'#a8d6e2'},
  print:     {thick:[2,4,8],     kerf:0,    color:0xd9d6cf, paper:'#e6e4df', piece:'#c4c0b8', print:true},
};
const SHEETS = {
  laser:[['600x400','600 × 400'],['900x600','900 × 600'],['1200x900','1200 × 900'],['420x297','A3 · 420 × 297'],['297x210','A4 · 297 × 210']],
  cnc:[['1220x2440','1220 × 2440 (4×8 ft)'],['1220x1220','1220 × 1220 (4×4 ft)'],['600x900','600 × 900'],['600x400','600 × 400']],
  print:[['256x256','256 × 256 (Bambu X1 / P1 / A1)'],['180x180','180 × 180 (Bambu A1 mini)'],['250x210','250 × 210 (Prusa MK4)'],['220x220','220 × 220 (Ender 3)'],['350x350','350 × 350 (Voron 2.4)']],
};
const procOf = () => (P.mfg && PROCESSES.includes(P.mfg.process)) ? P.mfg.process : ((MATERIALS[P.material]||{}).print ? 'print' : 'laser');
const isPrint = () => procOf()==='print';
const isCNC = () => procOf()==='cnc';
const isLaser = () => procOf()==='laser';
const toolRadius = () => Math.max(0, (+(P.mfg && P.mfg.toolDiameter) || 0) / 2);
// Free space the endmill needs around every part: its own diameter plus a 2 mm strip.
const toolRoom = () => procOf()==='cnc' ? (+(P.mfg && P.mfg.toolDiameter) || 0) + 2 : 0;
const partGap = () => Math.max(+P.spacing || 0, toolRoom());
const edgeGap = () => Math.max(+P.margin || 0, toolRoom());
// Sync legacy mirror fields (P.kerf, P.slotFit) from P.mfg for v0.1 compatibility
function syncMfgMirrors(){
  if (!P.mfg) P.mfg = defaultMfg();
  P.kerf = Math.max(0, +P.mfg.kerf || 0);
  P.slotFit = Math.max(0, +P.mfg.fitClearance || 0);
}
// Techniques: working ones and upcoming ones (shown as "Coming soon")
const TECHS = [['stack',1],['twist',1],['waffle',1],['ribs',1],['radial',1],['unfold',1]];
const isWaffle = () => P.tech==='waffle';
const isRibs = () => P.tech==='ribs';
const isRadial = () => P.tech==='radial';
const isUnfold = () => P.tech==='unfold';
const isInterlocking = () => isWaffle() || isRibs() || isRadial();
const axisLabel = () => P.axis==='tilt' ? '∠' : P.axis.toUpperCase();
const $ = id => document.getElementById(id);

export { VERSION, REPO_URL, $, AXI, CL, CNC_TOOLS, MATERIALS, MAT_FILE_TAG, MFG_PRESETS, P, PROCESSES, RELIEF_TYPES, S, SC, SHEETS, TECHS, UV, axisLabel, baseThickAt, defaultMfg, edgeGap, effectiveThick, isCNC, isInterlocking, isLaser, isPrint, isRadial, isRibs, isUnfold, isWaffle, partGap, normThick, parseThickPattern, procOf, syncMfgMirrors, toolRadius };
