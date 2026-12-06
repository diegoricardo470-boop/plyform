// Plyform — Shared constants, parameters and app state.
// Copyright (C) 2026 Diego Navarro. Licensed under the GNU GPL v3 or later (see LICENSE and NOTICE).

const CL = window.ClipperLib;
const VERSION = '0.1.0';
const REPO_URL = 'https://github.com/diegoricardo470-boop/plyform';
const SC = 1000;                       // 1 Clipper unit = 1 µm
const AXI = {x:0, y:1, z:2};
const UV  = {x:[1,2], y:[2,0], z:[0,1]}; // axes of each slice plane (u, v), with u × v = normal

// ---------- Parameters and state ----------
const P = { size:200, axis:'z', thick:3, gap:0, gapMode:'shift', hollow:false, wall:10, caps:1,
            rods:'0', rodD:6, guide:true, sheetW:600, sheetH:400, margin:5, spacing:3, kerf:0.15, material:'mdf', tilt:35, azim:0,
            tech:'stack', twist:3, pitch:20, slotFit:0 };
const S = { raw:null, name:'', pos:null, dims:[0,0,0], ov:{}, slices:[], pieces:[], sheets:[], sel:-1, selSet:new Set(), anchor:-1, hov:-1,
            warn:[], rodPts:[], rodLen:0, usage:0, fitCam:true, stage:'model', demoKey:null, tmode:'translate', readout:false };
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
  print:[['256x256','256 × 256 (Bambu X1 / P1 / A1)'],['180x180','180 × 180 (Bambu A1 mini)'],['250x210','250 × 210 (Prusa MK4)'],['220x220','220 × 220 (Ender 3)'],['350x350','350 × 350 (Voron 2.4)']],
};
const isPrint = () => !!(MATERIALS[P.material]||{}).print;
// Techniques: working ones and upcoming ones (shown as "Coming soon")
const TECHS = [['stack',1],['twist',1],['waffle',1],['ribs',0],['radial',0],['unfold',0]];
const isWaffle = () => P.tech==='waffle';
const axisLabel = () => P.axis==='tilt' ? '∠' : P.axis.toUpperCase();
const $ = id => document.getElementById(id);

export { VERSION, REPO_URL, $, AXI, CL, MATERIALS, P, S, SC, SHEETS, TECHS, UV, axisLabel, isPrint, isWaffle };
