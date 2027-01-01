import { normalizeProject } from './inputs.mjs';
import { inspectBonds } from './bondcheck.mjs';
import { resolveOpenings } from './multi.mjs';

// This operation permutes two existing landing offsets on the same lead.
// It never changes ownership, the pin, the PAD placement or the wire IDs.
export function swapLandings(raw,one,two){
 const p=normalizeProject(raw),rows=p.oa?.wires;
 if(!rows)throw Error('请先导入多窗定义和逐线表。');
 const a=rows.find(w=>w.wire===one),b=rows.find(w=>w.wire===two);
 if(!a||!b||a===b)throw Error('请选择两个不同的现有线号。');
 if(a.pad!==b.pad||a.pin!==b.pin||a.window===b.window)throw Error('只能交换同一 PAD、同一管脚、不同焊窗的两个落点。');
 const g=inspectBonds(p),pair=g.wires.filter(w=>w.wire===one||w.wire===two);
 if(pair.length!==2||pair.some(w=>![w.x1,w.y1,w.x2,w.y2,w.length].every(Number.isFinite)||w.length<=0))
  throw Error('两根线须有完整且可用的端点。请先核对焊窗和落点。');
 [a.dx,b.dx]=[b.dx,a.dx];[a.dy,b.dy]=[b.dy,a.dy];
 return p;
}

// A unique unused opening and one bound primary pin are sufficient to
// propose a single wire. Multiple openings require a user's explicit choice.
export function seedWires(p){
 if(!p.oa?.openings||!p.asic)return [];
 const names=new Set(p.oa.wires.map(w=>w.wire)),taken=new Set(p.oa.wires.map(w=>w.pad));
 const usedPins=new Set(p.oa.wires.map(w=>w.pin)),bindings=new Map(),pins=new Map();
 for(const r of p.pins)if(r.pad)pins.set(r.pin,r.pad);
 const usedPad=new Map();
 for(const port of p.ports){
  const pad=pins.get(port.pin);
  if(pad)usedPad.set(pad,usedPad.has(pad)?null:port.pin);
 }
 for(const r of resolveOpenings(p))bindings.set(r.pad,bindings.has(r.pad)?null:r);
 const result=[];let seq=0;
 for(const [pad,row] of bindings){
  const pin=usedPad.get(pad);
  if(!pin||taken.has(pad)||usedPins.has(pin)||!row||row.code)continue;
  let wire;
  do{wire='L'+String(++seq).padStart(3,'0')}while(names.has(wire));
  if(p.oa.wires.length+result.length>=4096)throw Error('逐线表超过 4096 行。');
  result.push({wire,pad,window:row.windowId,pin,dx:0,dy:0});
 }
 return result;
}
