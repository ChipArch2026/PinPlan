// Synthesises candidate centres only. Never infer lead positions from a BGA ball map.
export function planRing(project, {reorder=false,generateLeads=false}={}) {
  const next=structuredClone(project), a=next.asic, notes=[];
  const result={project:next,notes};
  const finite=Number.isFinite, positive=x=>finite(x)&&x>0;
  const point=r=>finite(r?.x)&&finite(r?.y);
  const decimal=x=>+x.toFixed(7);
  const epsilon=1e-7;
  if (!a) { notes.push('请先建立 ASIC 工程并填写裸片尺寸。'); return result; }
  const hw=a.dieWidth/2, hh=a.dieHeight/2, edge=a.inset;
  if (!positive(hw)||!positive(hh)||!finite(edge)||edge<0||edge>=Math.min(hw,hh)) {
    notes.push('请填写正的裸片宽、高和有效的 PAD 中心内缩量。');
    return result;
  }
  const sides=['W','S','E','N'];
  const vertical=s=>s==='W'||s==='E';
  const sign=s=>s==='W'||s==='S'?-1:1;
  const along=(r,s)=>vertical(s)?r.y:r.x;
  const normal=(r,s)=>vertical(s)?r.x:r.y;
  const center=s=>sign(s)*((vertical(s)?hw:hh)-edge);
  const assigned=new Map(), padUsers=new Map(), rows=new Map();
  const group=(map,id,row)=>{ if(id){if(!map.has(id))map.set(id,[]);map.get(id).push(row);} };
  for (const p of next.ports) group(assigned,p.pin,p);
  for (const p of next.pins) group(padUsers,p.pad,p);
  const leads=new Map(a.leads.map(l=>[l.pin,l]));
  const pads=new Map(a.pads.map(p=>[p.pad,p]));
  const cells=new Map(a.cells.map(c=>[c.cell,c]));
  const taken=new Set([...padUsers.keys(),...pads.keys()]);
  const report=(why,id)=>group(rows,why,id);
  const rx=a.packageWidth/2-a.leadInset, ry=a.packageHeight/2-a.leadInset;
  const envelope=finite(a.leadInset)&&a.leadInset>=0&&rx>hw&&ry>hh;
  const perSide=next.pins.length/4;
  const quad=perSide>=1&&Number.isInteger(perSide)&&new Set(next.pins.map(p=>p.pin)).size===next.pins.length&&
    next.pins.every(p=>/^[1-9]\d*$/.test(p.pin)&&Number(p.pin)<=next.pins.length);
  if (generateLeads&&!quad) notes.push('仅支持从 1 起连续编号、四边均分的数字管脚生成内引线。未推断球位或其他编号的落点。');
  else if (generateLeads&&!envelope) notes.push('生成内引线需要明确的封装尺寸和内缩量，落点须位于裸片外侧。');
  const generated=new Set();
  function leadFor(pin) {
    if (leads.has(pin)) return leads.get(pin);
    if (!generateLeads||!quad||!envelope) return;
    if (a.leads.length>=4096) { report('引线表达到行数上限',pin); return; }
    const i=+pin-1, k=Math.floor(i/perSide);
    const t=((i%perSide+.5)/perSide)*2-1;
    const [x,y]=[[-rx,-ry*t],[rx*t,-ry],[rx,ry*t],[-rx*t,ry]][k];
    const l={pin,x:decimal(x),y:decimal(y),source:'candidate'};
    a.leads.push(l); leads.set(pin,l); generated.add(pin);
    return l;
  }
  function leadSide(l) {
    const x=Math.abs(l.x), y=Math.abs(l.y);
    if (x<=hw&&y<=hh) return '';
    if (x>hw&&y>hh) {
      const fx=x/(envelope?rx:hw),fy=y/(envelope?ry:hh);
      if (Math.abs(fx-fy)<1e-12) return '';
      return fx>fy ? (l.x<0?'W':'E') : (l.y<0?'S':'N');
    }
    return x>hw ? (l.x<0?'W':'E') : (l.y<0?'S':'N');
  }
  function newName(pin) {
    const base=('PAD_'+pin).slice(0,120);
    let id=base,n=1;
    while (taken.has(id)) id=base+'_'+n++;
    taken.add(id);return id;
  }
  const digital=p=>p?.kind==='io'||p?.kind==='clock';
  const allows=(cap,p)=>cap.kind===p.kind&&positive(+p.voltage)&&+cap.voltage===+p.voltage&&
    (cap.direction===p.direction||cap.direction==='inout')&&
    !!p.standard&&(cap.standards||'').split('|').includes(p.standard)&&
    (!p.drive||(+p.drive>0&&+cap.maxDrive>=+p.drive));
  const choices=new Map();
  function chooseCell(pin,p) {
    if (!digital(p)||!['input','output','inout'].includes(p.direction)||!allows(pin,p)) return '';
    if (p.direction==='input'&&(p.drive||p.slew)) return '';
    const key=JSON.stringify([p.kind,p.direction,p.voltage,p.standard,p.drive]);
    if (choices.has(key)) return choices.get(key);
    let choice='';
    for (const c of a.cells) {
      if (!allows(c,p)) continue;
      if (choice) { choice=''; break; }
      choice=c.cell;
    }
    choices.set(key,choice);
    return choice;
  }
  const bands=new Map(sides.map(s=>[s,[]]));
  const represented=new Set();
  const unknownSize=new Set();
  let largestDepth=0;
  function add(row) {
    const c=cells.get(row.cell);
    row.half=positive(c?.width)?c.width/2:0;
    row.depth=positive(c?.depth)?c.depth/2:0;
    largestDepth=Math.max(largestDepth,row.depth);
    if (!row.half||!row.depth) unknownSize.add(row.id);
    row.kind=row.port?.kind||c?.kind;
    row.isDigital=digital(row.port||c);
    const s=row.side, t=row.lead?along(row.lead,s):along(row.original,s);
    const ref=vertical(s)?ry:rx, span=(vertical(s)?hh:hw)-edge;
    row.aim=row.lead?span*t/(envelope?ref:Math.max(span,Math.abs(normal(row.lead,s)))):t;
    row.order=row.lead?t:row.aim*(envelope?ref:span)/span;
    bands.get(s).push(row);represented.add(row.id);
  }
  let freeRows=4096-a.pads.length;
  const byId=new Map(next.pins.map(p=>[p.pin,p]));
  for (const [id,users] of assigned) {
    const pin=byId.get(id);
    if (!pin||pin.kind==='reserved'||users.length!==1||padUsers.get(pin.pad)?.length>1) {
      report('管脚不存在、保留或绑定不唯一，跳过',id);continue;
    }
    const port=users[0],lead=leadFor(id),original=pads.get(pin.pad);
    // A library choice is independent of geometry. Filling a blank cell must
    // not re-label measured coordinates as a generated position.
    if (point(original)&&!original.locked&&!port.locked&&!original.cell) {
      const choice=chooseCell(pin,port);
      if (choice) {
        original.cell=choice;
        report('已为现有位置补选唯一电气匹配单元',original.pad+' → '+choice);
      } else report('无法唯一选择单元，请人工核对',original.pad);
    }
    if (!point(lead)) {report('缺少完整的内引线落点，未规划',id);continue;}
    const side=leadSide(lead);
    if (!side) {report('引线位于裸片内或角部无法唯一选边，未规划',id);continue;}
    const partial=!point(original)&&(finite(original?.x)||finite(original?.y));
    const fixed=original?.locked||(!reorder||port.locked)&&(point(original)||partial);
    if (fixed) {
      if (!point(original)) report('坐标不完整或已锁定，请人工补齐',id);
      else if (original.side===side) add({side,original,lead,port,cell:original.cell,id:pin.pad,fixed:true});
      continue;
    }
    if (!pin.pad&&port.locked) {report('锁定端口未命名 PAD，保留原绑定',id);continue;}
    if (!original&&freeRows<=0) {report('PAD 表达到行数上限',id);continue;}
    if (!reorder&&original?.side&&original.side!==side) {
      report('指定边与落点方向不同，保留原约束',id);continue;
    }
    const name=pin.pad||newName(id);
    if (!original) freeRows--;
    const cell=original?.cell||chooseCell(pin,port);
    add({pin,port,side,lead,original,cell,id:name,fixed:false});
  }
  // Existing sites without a routable user still occupy space on their edge.
  for (const p of a.pads) {
    if (represented.has(p.pad)||!point(p)) continue;
    if (!bands.has(p.side)) {report('已有坐标缺少所在边，需人工核对避让',p.pad);continue;}
    add({side:p.side,original:p,cell:p.cell,id:p.pad,fixed:true});
  }
  if (generated.size) notes.push('按顶视左上起、逆时针四边等分生成 '+generated.size+' 个内引线候选，实际落点请对照封装图。');
  const missing=['minGap','minPitch','maxAngle','maxLength','isolation'].filter(k=>!finite(a[k]));
  if (missing.length) notes.push('下列规则未给出，候选未按这些限值约束：'+missing.join('、')+'。');
  if (unknownSize.size) notes.push(unknownSize.size+' 个 PAD 未知完整单元尺寸，相关位置仅供中心点预排，须补齐库资料。');
  const gap=a.minGap||0, pitch=Math.max(a.minPitch||0,1e-6), iso=a.isolation||0;
  // A backwards sweep computes each centre's latest feasible position.
  // The forwards sweep follows the preferred slots inside those bounds.
  // Track the last analogue and digital centres even across intervening supplies.
  function pack(items,withWireLimits) {
    for (const r of items) {
      const span=(vertical(r.side)?hh:hw)-edge;
      const limit=span-Math.max(largestDepth+gap+r.half,pitch/Math.SQRT2);
      r.lo=-limit;r.hi=limit;
      if (r.fixed) { r.lo=r.hi=along(r.original,r.side);continue; }
      if (r.depth>edge+epsilon) return false;
      if (withWireLimits) {
        const d=Math.abs(normal(r.lead,r.side)-center(r.side));
        let offset=Infinity;
        if (finite(a.maxLength)) {
          if (a.maxLength+epsilon<d) return false;
          offset=Math.sqrt(Math.max(0,a.maxLength*a.maxLength-d*d));
        }
        if (finite(a.maxAngle)&&a.maxAngle<90) offset=Math.min(offset,d*Math.tan(a.maxAngle*Math.PI/180));
        const t=along(r.lead,r.side);
        r.lo=Math.max(r.lo,t-offset);r.hi=Math.min(r.hi,t+offset);
      }
    }
    for (const backwards of [true,false]) {
      let previous=-Infinity,right=-Infinity,lastDigital=-Infinity,lastAnalog=-Infinity;
      for (let i=0;i<items.length;i++) {
        const r=items[backwards?items.length-1-i:i];
        const ceiling=backwards?-r.lo:r.hi;
        const floor=Math.max(backwards?-r.hi:r.lo,previous+pitch,right+gap+r.half,
          r.isDigital?lastAnalog+iso:r.kind==='analog'?lastDigital+iso:-Infinity);
        if (floor>ceiling+epsilon) return false;
        const x=backwards?floor:Math.max(floor,Math.min(ceiling,r.aim));
        if (backwards) r.hi=-x;
        else r.t=x;
        previous=x; right=x+r.half;
        if (r.isDigital) lastDigital=x;
        if (r.kind==='analog') lastAnalog=x;
      }
    }
    return true;
  }
  let changed=0;
  for (const [side,items] of bands) {
    if (!items.some(r=>!r.fixed)) continue;
    items.sort((a,b)=>a.order-b.order||(a.id<b.id?-1:1));
    // Reuse a complete set of sites when possible: reorder the names without
    // needlessly moving the other centres around a working pad ring.
    if (items.every(r=>point(r.original)&&r.original.side===side&&Math.abs(normal(r.original,side)-center(side))<=epsilon)) {
      const old=items.map(r=>along(r.original,side)).sort((a,b)=>a-b);
      items.forEach((r,i)=>{r.aim=old[i]});
    }
    if (!pack(items,true)) {
      if (!pack(items,false)) {
        notes.push(side+' 边无法容纳当前间距、单元轮廓或锁定位置，保留该边原数据。');continue;
      }
      notes.push(side+' 边无法同时满足投影长度或角度限制，已按间距生成待复核候选。');
    }
    for (const r of items) {
      if (r.fixed) continue;
      const x=decimal(vertical(side)?center(side):r.t), y=decimal(vertical(side)?r.t:center(side));
      if (point(r.original)&&Math.abs(r.original.x-x)<=epsilon&&Math.abs(r.original.y-y)<=epsilon&&
          r.original.side===side&&r.original.cell===r.cell) continue;
      const item={pad:r.id,cell:r.cell,x,y,side,locked:false,source:'candidate'};
      if (r.original) Object.assign(r.original,item);
      else a.pads.push(item);
      if (!r.pin.pad) {
        r.pin.pad=r.id;
        notes.push('为管脚 '+r.pin.pin+' 新建候选 PAD 名 '+r.id+'。');
      }
      if (!r.cell) report('未自动选择单元，请核对库、模拟或供电域',r.id);
      changed++;
    }
  }
  for(const [text,ids] of rows) notes.push(text+'（'+ids.length+'）　'+ids.slice(0,8).join('、')+(ids.length>8?' 等':''));
  if (!assigned.size) notes.push('请先为端口指定封装管脚。');
  notes.unshift('生成或调整 '+changed+' 个 PAD 位置。请复核锁定位置、跨边间距与键合投影。');
  return result;
}
