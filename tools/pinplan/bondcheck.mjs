import { resolveWindows } from './windows.mjs';
import { multiBondWires } from './multi.mjs';
import { inspectLandings } from './landing-check.mjs';
import { inspectDie, combineEndpoints } from './die-check.mjs';
import { inspectTolerances } from './tolerance-check.mjs';
import { inspectProjection } from './projection-check.mjs';
import { inspectSpacing } from './spacing-check.mjs';
import { inspectLoops } from './loop-check.mjs';
import { inspectSpace } from './space-check.mjs';
import { inspectAssembly } from './assembly-check.mjs';

// Top view in µm, die and package centered at (0,0), positive Y north.
// The optional 3D polyline review cannot dismiss a planar projection issue.
export function inspectBonds(project) {
  const issues = [], wires = [];
  const summary = {total:0, complete:0, crossings:0, longest:null, maxAngle:null, omitted:0};
  const result = {issues,wires,summary};
  const a = project.asic;
  const dual = project.die !== undefined;
  if(project.assembly!==undefined&&(!project.assembly||typeof project.assembly!=='object'||
     Array.isArray(project.assembly)||!Array.isArray(project.packageSpace)))
    throw Error('装配偏差检查需要 assembly 参数和 packageSpace 封装结构表。');
  if(project.packageSpace!==undefined&&(!Array.isArray(project.packageSpace)||!Array.isArray(project.wireLoops)))
    throw Error('封装净空检查需要结构表和三维线弧表。');
  if(project.wireLoops!==undefined&&(!Array.isArray(project.wireLoops)||!Array.isArray(project.wireSpacing)))
    throw Error('三维线弧检查需要线弧表和线间距规则。');
  if(project.wireSweep!==undefined&&(!Array.isArray(project.wireSweep)||!Array.isArray(project.wireSpacing)))
    throw Error('线扫检查需要逐线线扫规则和线间距规则。');
  if(project.wireSpacing!==undefined&&(!Array.isArray(project.wireSpacing)||project.projection!==true))
    throw Error('线间距检查需要逐线线径表，并启用投影公差检查。');
  if(project.projection===true&&!Array.isArray(project.tolerances))
    throw Error('投影公差检查需要逐线公差表。');
  if(project.tolerances!==undefined&&(!dual||!Array.isArray(project.tolerances)))
    throw Error('公差联检需要逐线公差表和裸片落点规则。');
  if(dual&&(!a||![project.die,project.landing,project.oa?.openings,project.oa?.wires].every(Array.isArray)))
    throw Error('裸片落点检查需要 ASIC 资料、封装落点规则、焊窗表和逐线表。');
  if (!a) return result;

  const eps = 1e-7; // µm, not a process design rule
  const finite = Number.isFinite;
  const number = value => finite(value) ? value : null;
  const positive = n => finite(n) && n > 0;
  const allowed = n => finite(n) && n >= 0;
  const show = n => String(+n.toFixed(7));
  const padRows = a.pads || [], leadRows = a.leads || [];
  const multi = project.oa?.openings !== undefined || project.oa?.wires !== undefined;
  const openings = project.oa?.windows === undefined ? null : resolveWindows(project);
  const index = (rows,key) => new Map(rows.map(row=>[row[key],row]));
  const cells = index(a.cells || [],'cell'), pads = index(padRows,'pad'), leads = index(leadRows,'pin');
  const pins = index(project.pins,'pin');
  const groups = (rows,key) => {
    const out = new Map();
    for (const r of rows) {
      if (!r[key]) continue;
      if (!out.has(r[key])) out.set(r[key],[]);
      out.get(r[key]).push(r);
    }
    return out;
  };
  const users = groups(project.ports,'pin'), byPad = groups(project.pins,'pad');
  const normal = new Map([['N',[0,1]],['S',[0,-1]],['E',[1,0]],['W',[-1,0]]]);
  const unique = values => [...new Set(values.filter(Boolean))];
  const details = new Map();
  const omitted = {error:new Map(),unknown:new Map()};
  const room = code => issues.length < 640 && (details.get(code) || 0) < 96;
  function aggregate(code,level) {
    let group = omitted[level].get(code);
    if (!group) {
      group = {count:0,pads:new Set(),pins:new Set(),wires:new Set(),participants:new Set()};
      omitted[level].set(code,group);
    }
    summary.omitted++;
    group.count++;
    return group;
  }
  // Keep the union of affected entities even after the diagnostic limit.
  // A dense netlist must never allocate one object or message per omitted pair.
  function pairRoom(code,p,q,limit) {
    if (room(code)) return true;
    const {participants} = aggregate(code,'error');
    if (participants.size < limit) {
      participants.add(p);
      participants.add(q);
    }
    return false;
  }
  function spaceRoom(code,row,structureId,level='error') {
    if(room(code))return true;
    const group=aggregate(code,level);
    group.participants.add(row);
    if(structureId)(group.structureIds??=new Set()).add(structureId);
    return false;
  }
  function affected(padIds,pinIds) {
    const relevant = unique([...pinIds,...padIds.flatMap(id=>(byPad.get(id)||[]).map(r=>r.pin))]);
    const ports = relevant.flatMap(id=>(users.get(id)||[]).map(r=>r.name));
    return {ports:unique(ports),pins:relevant,pads:unique(padIds)};
  }
  function emit(level,code,message,padIds=[],pinIds=[],wireIds,structureId) {
    if (!room(code)) {
      const group = aggregate(code,level);
      for (const id of padIds) group.pads.add(id);
      for (const id of pinIds) group.pins.add(id);
      for (const id of wireIds||[]) group.wires.add(id);
      if(structureId)(group.structureIds??=new Set()).add(structureId);
      return;
    }
    issues.push({level,code,message,...affected(padIds,pinIds),...(wireIds?{wires:unique(wireIds)}:{}),...(structureId?{structureId}:{})});
    details.set(code,(details.get(code)||0)+1);
  }
  const problem = (code,message,padIds,pinIds,wireIds) => emit('error',code,message,padIds,pinIds,wireIds);
  const unknown = (code,message,padIds,pinIds) => emit('unknown',code,message,padIds,pinIds);
  const inDieX = positive(a.dieWidth), inDieY = positive(a.dieHeight);
  const inPkgX = positive(a.packageWidth), inPkgY = positive(a.packageHeight);
  const dieX = a.dieWidth / 2, dieY = a.dieHeight / 2;
  const pkgX = a.packageWidth / 2, pkgY = a.packageHeight / 2;
  const missing = [];
  if (!inDieX || !inDieY) missing.push('裸片宽高');
  if (!inPkgX || !inPkgY) missing.push('封装宽高');
  if ((inDieX && inPkgX && dieX > pkgX + eps) || (inDieY && inPkgY && dieY > pkgY + eps)) {
    problem('DIE_BOUNDARY','裸片尺寸超出封装外框，请核对宽高和单位。');
  }
  if (!users.size) unknown('NO_BONDS','没有已绑定的端口，暂无可核对的键合线。');
  if (users.size && !positive(a.maxLength)) missing.push('最大投影长度');
  if (users.size && !allowed(a.maxAngle)) missing.push('最大偏角');
  if (padRows.length > 1 && !allowed(a.minGap)) missing.push('PAD 最小净距');
  if (padRows.length > 1 && !allowed(a.minPitch)) missing.push('PAD 最小中心距');

  // Width is tangential to the die edge; depth is normal to it.
  const shapes = [];
  let maxHalfWidth = 0, anyAnalog = false, anyDigital = false;
  for (const row of padRows) {
    const {pad,x,y,side} = row;
    const opening = openings?.get(pad);
    if (opening?.code) {
      const report = ['WINDOW_BOUNDARY','WINDOW_DIE_BOUNDARY'].includes(opening.code) ? problem : unknown;
      report(opening.code,opening.message,[pad]);
    }
    const refs = byPad.get(pad) || [], cell = cells.get(row.cell);
    const kind = k => k === 'analog' ? 1 : k === 'io' || k === 'clock' ? 2 : 0;
    let classes = kind(cell?.kind);
    for (const p of refs) {
      classes |= kind(p.kind);
      for (const port of users.get(p.pin)||[]) classes |= kind(port.kind);
    }
    if (classes & 1) anyAnalog = true;
    if (classes & 2) anyDigital = true;
    if (!refs.length) unknown('PAD_ORPHAN',`PAD ${pad} 未在封装表中找到对应管脚。`,[pad]);
    if (!normal.has(side)) unknown('PAD_SIDE',`PAD ${pad} 缺少有效边位，无法核对朝向和旋转后的外框。`,[pad]);
    const sized = positive(cell?.width) && positive(cell?.depth);
    if (!sized) unknown('PAD_SIZE',`PAD ${pad} 缺少有效的单元宽度或深度，外框和净距待核对。`,[pad]);
    if (!finite(x) || !finite(y)) {
      unknown('PAD_POSITION',`PAD ${pad} 缺少完整的中心坐标。`,[pad]);
      continue;
    }
    const rect = sized && normal.has(side);
    const vertical = side === 'E' || side === 'W';
    const hx = rect ? (vertical ? cell.depth : cell.width) / 2 : 0;
    const hy = rect ? (vertical ? cell.width : cell.depth) / 2 : 0;
    if ((inDieX && Math.abs(x) + hx > dieX + eps) || (inDieY && Math.abs(y) + hy > dieY + eps)) {
      problem('PAD_BOUNDARY',`PAD ${pad} 的${rect?'单元外框':'中心'}超出裸片范围。`,[pad]);
    }
    maxHalfWidth = Math.max(maxHalfWidth,hx);
    shapes.push({pad,x,y,hx,hy,rect,classes});
  }
  if (anyAnalog && anyDigital && padRows.length>1 && !allowed(a.isolation)) missing.push('数模最小中心距');
  if (missing.length) unknown('BOND_RULES',`缺少${missing.join('、')}，相关几何检查待定。`);

  for (const lead of leadRows) {
    const {pin,x,y} = lead;
    const padId = pins.get(pin)?.pad;
    if (!pins.has(pin)) unknown('LEAD_ORPHAN',`引线落点 ${pin} 没有对应的封装管脚。`,[],[pin]);
    if (!finite(x) || !finite(y)) {
      if (users.has(pin)) unknown('LEAD_POSITION',`管脚 ${pin} 缺少完整的封装引线落点坐标。`,[padId],[pin]);
      continue;
    }
    if ((inPkgX && Math.abs(x) > pkgX + eps) || (inPkgY && Math.abs(y) > pkgY + eps)) {
      problem('LEAD_BOUNDARY',`管脚 ${pin} 的封装引线落点超出封装外框。`,[padId],[pin]);
    }
    if (inDieX && inDieY && Math.abs(x) <= dieX + eps && Math.abs(y) <= dieY + eps) {
      problem('LEAD_ON_DIE',`管脚 ${pin} 的封装引线落点位于裸片内部或边界。`,[padId],[pin]);
    }
  }

  // Local sweep avoids the full pair count on dispersed layouts. The stopping
  // distance covers both center-based rules and the widest second rectangle.
  shapes.sort((p,q)=>p.x-q.x);
  const pitch = allowed(a.minPitch) ? a.minPitch : 0;
  const gap = allowed(a.minGap) ? a.minGap : 0;
  const isolation = allowed(a.isolation) ? a.isolation : 0;
  for (let i=0; i<shapes.length; ++i) {
    const p = shapes[i];
    const radius = Math.max(pitch,isolation,p.hx + maxHalfWidth + gap);
    for (let j=i+1; j<shapes.length; ++j) {
      const q = shapes[j], dx = q.x-p.x;
      if (dx > radius+eps) break;
      const dy = Math.abs(q.y-p.y);
      const d = Math.sqrt(dx*dx+dy*dy);
      if (d + eps < pitch && pairRoom('PAD_PITCH',p,q,shapes.length)) {
        problem('PAD_PITCH',`PAD ${p.pad} 与 ${q.pad} 中心距 ${show(d)} µm，小于 ${pitch} µm。`,[p.pad,q.pad]);
      }
      const mixed = ((p.classes&1) && (q.classes&2)) || ((p.classes&2) && (q.classes&1));
      if (mixed && d + eps < isolation && pairRoom('PAD_ISOLATION',p,q,shapes.length)) {
        problem('PAD_ISOLATION',`模拟与数字 PAD ${p.pad}、${q.pad} 中心距 ${show(d)} µm，小于隔离要求 ${isolation} µm。`,[p.pad,q.pad]);
      }
      if (!p.rect || !q.rect) continue;
      const gx = dx - p.hx - q.hx, gy = dy - p.hy - q.hy;
      if (gx < -eps && gy < -eps) {
        if (pairRoom('PAD_OVERLAP',p,q,shapes.length)) problem('PAD_OVERLAP',`PAD ${p.pad} 与 ${q.pad} 的单元外框重叠。`,[p.pad,q.pad]);
      } else {
        const clear = Math.sqrt(Math.max(0,gx)**2 + Math.max(0,gy)**2);
        if (clear + eps < gap && pairRoom('PAD_GAP',p,q,shapes.length)) {
          problem('PAD_GAP',`PAD ${p.pad} 与 ${q.pad} 净距 ${show(clear)} µm，小于 ${gap} µm。`,[p.pad,q.pad]);
        }
      }
    }
  }

  const segments = [];
  if(multi){
    wires.push(...multiBondWires(project,{pins,pads,cells,leads,users,byPad,eps},emit));
  }else for (const [id,ports] of users) {
    const pin = pins.get(id), padId = pin?.pad || '';
    const pad = pads.get(padId), lead = leads.get(id);
    // Missing or ambiguous openings never fall back to the cell centre.
    const start = openings ? openings.get(padId) : pad;
    const wire = {
      pin:id,pad:padId,ports:ports.map(p=>p.name),
      ...(openings ? {window:start || null} : {}),
      x1:number(start?.x),y1:number(start?.y),x2:number(lead?.x),y2:number(lead?.y),
      length:null,angle:null,crossings:0
    };
    wires.push(wire);
    if (!padId) unknown('PAD_BINDING',`管脚 ${id} 缺少芯片 PAD 绑定。`,[],[id]);
    else if (!pad) unknown('PAD_MISSING',`管脚 ${id} 对应的 PAD ${padId} 缺少几何记录。`,[padId],[id]);
    if (!lead) unknown('LEAD_MISSING',`管脚 ${id} 缺少封装引线落点记录。`,[padId],[id]);
  }
  if(dual)result.die=inspectDie(project,wires,{emit,pairRoom,eps,show});
  for(const wire of wires){
    const {pin:id,pad:padId,x1,y1,x2,y2}=wire;
    if (![x1,y1,x2,y2].every(finite)) continue;
    const pad=pads.get(padId);
    const flag=(code,message)=>problem(code,(multi?'键合线 '+wire.wire+'　':'')+message,[padId],[id],multi?[wire.wire]:undefined);
    summary.complete++;
    const dx = x2-x1, dy = y2-y1;
    wire.length = Math.hypot(dx,dy);
    summary.longest = Math.max(summary.longest ?? 0,wire.length);
    if (wire.length <= eps) {
      flag('WIRE_ZERO',`管脚 ${id} 与 PAD ${padId} 的投影端点重合。`);
      continue;
    }
    if (positive(a.maxLength) && wire.length > a.maxLength + eps) {
      flag('WIRE_LENGTH',`管脚 ${id} 的键合线投影长 ${show(wire.length)} µm，超过 ${a.maxLength} µm。`);
    }
    const n = normal.get(pad.side);
    if (n) {
      const outward = dx*n[0] + dy*n[1];
      wire.angle = Math.atan2(Math.abs(dx*n[1]-dy*n[0]),outward) * 180/Math.PI;
      summary.maxAngle = Math.max(summary.maxAngle ?? 0,wire.angle);
      if (outward <= eps) {
        flag('WIRE_INWARD',`管脚 ${id} 的键合线未朝 PAD ${padId} 所在边的外侧延伸。`);
      }
      if (allowed(a.maxAngle) && wire.angle > a.maxAngle + 1e-9) {
        flag('WIRE_ANGLE',`管脚 ${id} 的键合线偏离外法线 ${show(wire.angle)}°，超过 ${a.maxAngle}°。`);
      }
    }
    segments.push({wire,x1,y1,x2,y2,dx,dy,
      minX:Math.min(x1,x2),maxX:Math.max(x1,x2),minY:Math.min(y1,y2),maxY:Math.max(y1,y2),
      tolerance:eps*wire.length});
  }
  summary.total = wires.length;
  if (project.landing !== undefined) {
    result.landing = inspectLandings(project,wires,{leads,pins,emit,pairRoom,eps,show});
  }
  if(dual)result.dual=combineEndpoints(result.die,result.landing);

  // Signed perpendicular distance test scaled by segment length. Bounding-box
  // rejection is necessary for collinear, disjoint lines. Contacts count too.
  function orientation(s,x,y) {
    const cross = s.dx*(y-s.y1)-s.dy*(x-s.x1);
    return cross > s.tolerance ? 1 : cross < -s.tolerance ? -1 : 0;
  }
  function nominalContact(p,q) {
    return !(q.minX>p.maxX+eps||p.minX>q.maxX+eps||q.minY>p.maxY+eps||p.minY>q.maxY+eps||
      orientation(p,q.x1,q.y1)*orientation(p,q.x2,q.y2)>0||
      orientation(q,p.x1,p.y1)*orientation(q,p.x2,p.y2)>0);
  }
  segments.sort((p,q)=>p.minX-q.minX);
  for (let i=0; i<segments.length; ++i) {
    const p = segments[i];
    for (let j=i+1; j<segments.length; ++j) {
      const q = segments[j];
      if (q.minX > p.maxX+eps) break;
      if (!nominalContact(p,q)) continue;
      p.wire.crossings++;
      q.wire.crossings++;
      summary.crossings++;
      if (pairRoom('WIRE_CROSS',p.wire,q.wire,segments.length)) {
        const label=multi?`键合线 ${p.wire.wire} 与 ${q.wire.wire} 的`:`管脚 ${p.wire.pin} 与 ${q.wire.pin} 的键合线`;
        problem('WIRE_CROSS',label+'平面投影相交或接触。',
          [p.wire.pad,q.wire.pad],[p.wire.pin,q.wire.pin],multi?[p.wire.wire,q.wire.wire]:undefined);
      }
    }
  }
  if(project.tolerances!==undefined)
    result.tolerance=inspectTolerances(project,result,{emit,pairRoom,eps,show});
  if(project.projection===true)
    result.projection=inspectProjection(project,result,{pads,normal,segments,nominalContact,emit,pairRoom,eps,show});
  if(project.wireSpacing!==undefined)
    result.spacing=inspectSpacing(project,result,{emit,pairRoom,eps,show});
  if(project.wireLoops!==undefined)
    result.loops=inspectLoops(project,result,{emit,pairRoom,eps,show});
  if(project.packageSpace!==undefined)
    result.space=inspectSpace(project,result,{emit,spaceRoom,eps,show});
  if(project.assembly!==undefined)
    result.assembly=inspectAssembly(project,result,{emit,pairRoom,spaceRoom,eps,show});
  for (const [level,buckets] of Object.entries(omitted)) {
    for (const [originalCode,group] of buckets) {
      for (const row of group.participants) {
        group.pads.add(row.pad);
        if (row.pin) group.pins.add(row.pin);
        if (row.wire) group.wires.add(row.wire);
      }
      issues.push({
        level,code:'BOND_TRUNCATED',originalCode,count:group.count,
        message:`另有 ${group.count} 项 ${originalCode} 未逐项列出，已标记相关管脚和 PAD。`,
        ...affected([...group.pads],[...group.pins]),...(group.wires.size?{wires:[...group.wires]}:{}),
        ...(group.structureIds?.size?{structureIds:[...group.structureIds]}:{})
      });
    }
  }
  return result;
}
