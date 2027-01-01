import { assessProject } from './checks.mjs';
import { normalizeProject } from './inputs.mjs';

// Each candidate site must be explicitly released to a named rail. Never change
// the pad cell, its location, the pin capability or an existing assignment.
export function planSupplies(raw){
 const original=normalizeProject(raw),trial=normalizeProject(raw);
 const initial=assessProject(original),notes=[],changes=[];
 const stop=reason=>({project:original,notes:[reason],changes:[]});
 if(!initial.planning?.rails.rows.length)return stop('请先声明电源与地网、端口和可选管脚。');
 if(!trial.asic)return stop('请先导入 ASIC 单元、PAD 和引线资料。');
 for(const issue of initial.issues)if(issue.code==='BOND_RULES')notes.push(issue.message);
 const by=(a,k)=>new Map(a.map(r=>[r[k],r]));
 const {pads,cells,leads}=trial.asic;
 const padMap=by(pads,'pad'),cellMap=by(cells,'cell'),leadMap=by(leads,'pin');
 const pins=by(trial.pins,'pin'),ports=by(trial.ports,'name'),taken=new Set(trial.ports.map(p=>p.pin));
 for(const w of trial.oa?.wires||[])taken.add(w.pin);
 const risks=new Set(initial.issues.filter(i=>i.scope!=='policy').flatMap(i=>i.pins));
 const pending=[];
 for(const [index,rail] of trial.policy.rails.entries()){
  const row=initial.planning.rails.rows[index];
  const count=Math.max(row.missing||0,row.missingSides.length);
  if(!count)continue;
  const allowed=rail.ports.map(n=>ports.get(n)).filter(p=>p&&!p.pin&&!p.locked&&p.kind===rail.kind&&p.voltage===rail.voltage&&!!p.voltage);
  if(!allowed.length){notes.push(rail.net+' · 没有可补入的未锁定同网端口。');continue}
  const buckets=new Map([... 'WSEN'].map(side=>[side,[]]));
  for(const id of rail.slots){
   const pin=pins.get(id),pad=padMap.get(pin?.pad),cell=cellMap.get(pad?.cell),lead=leadMap.get(id);
   if(taken.has(id)||risks.has(id)||!pad||pad.locked||!buckets.has(pad.side)||!cell||!lead||
      [pin,cell].some(q=>q.kind!==rail.kind||q.voltage!==rail.voltage)||
      ![pad.x,pad.y,cell.width,cell.depth,lead.x,lead.y].every(Number.isFinite))continue;
   buckets.get(pad.side).push({pin:id,pad:pad.pad,side:pad.side,cell:cell.cell});
  }
  const picked=[];
  const take=side=>{const site=buckets.get(side).shift();if(site)picked.push(site)};
  for(const side of row.missingSides)if(picked.length<allowed.length)take(side);
  // Fill remaining count round-robin, preferring previously uncovered edges.
  const order=[...'WSEN'].sort((a,b)=>Number(row.sides.includes(a))-Number(row.sides.includes(b)));
  const fill=Math.min(allowed.length,row.missing||0);
  while(picked.length<fill){
   const n=picked.length;
   for(const side of order)if(picked.length<fill)take(side);
   if(n===picked.length)break;
  }
  const stillMissing=[...row.missingSides].filter(side=>!picked.some(s=>s.side===side));
  if(stillMissing.length)notes.push(rail.net+' · '+stillMissing.join('、')+' 侧没有可补入的接点。');
  if(picked.length<(row.missing||0))notes.push(rail.net+' · 数量缺 '+row.missing+' 根，可试配 '+picked.length+' 根。请核对备用脚、锁定、位置和 IO 单元。');
  picked.forEach((s,i)=>{const port=allowed[i];port.pin=s.pin;pending.push({...s,net:rail.net,port:port.name,index})});
 }
 if(pending.length){
  // Validate all provisional connections together so that crossings between
  // new wires and conflicts in input data cannot slip through.
  const review=assessProject(trial),badPins=new Set(),badPorts=new Set();
  for(const issue of review.issues){
   if(issue.scope==='policy')continue;
   for(const id of issue.pins)badPins.add(id);
   for(const n of issue.ports)badPorts.add(n);
  }
  const confirmed=review.planning.rails.rows.map(r=>new Set(r.pins));
  for(const {index,...c} of pending){
   if(!confirmed[index].has(c.pin)||badPins.has(c.pin)||badPorts.has(c.port)){
    ports.get(c.port).pin='';
    notes.push(c.net+' · '+c.port+' → '+c.pin+' 未通过电气或投影复核，已排除。');
   }else changes.push(c);
  }
 }
 if(!notes.length&&!changes.length)notes.push('没有可补的数量或分边缺口。请逐项核对其余待定资料。');
 return {project:trial,notes,changes};
}
