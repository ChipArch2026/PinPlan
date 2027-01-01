import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { landingExample, regionExample } from '../tools/pinplan/examples.mjs';
import { assessProject } from '../tools/pinplan/checks.mjs';
import { normalizeProject } from '../tools/pinplan/inputs.mjs';
import { parseLandingCSV } from '../tools/pinplan/landing-input.mjs';
import { parseRegionCSV } from '../tools/pinplan/region-input.mjs';
import { fitLanding } from '../tools/pinplan/landing-plan.mjs';
import { landingDrawing } from '../tools/pinplan/landing-output.mjs';
import { artifacts } from '../tools/pinplan/outputs.mjs';

const source=['bridge-multi.tsv','openings.csv'].map(name=>
  readFileSync(new URL('../tools/pinplan/examples/'+name,import.meta.url),'utf8'));
const sample=mode=>regionExample(...source,mode);
const wire=(rows,id='B04B')=>rows.find(r=>r.wire===id);
const audit=p=>assessProject(p).geometry.landing;
const tables=['shapes','keepouts','balls'];

// These synthetic identifiers and values have no embedded commas or quotes.
function byWire(csv){
  const [header,...lines]=csv.trim().split(/\r?\n/),cols=header.split(',');
  const result=new Map();
  for(const line of lines){
    const cells=line.split(',').map(s=>s.replace(/^"(.*)"$/,'$1'));
    assert.equal(cells.length,cols.length);
    const row=Object.fromEntries(cols.map((k,i)=>[k,cells[i]]));
    assert.ok(row.wire&&!result.has(row.wire));
    result.set(row.wire,row);
  }
  assert.equal(result.size,30);
  return result;
}

test('旋转凹多边形 · 只有 B04B 靠近 K4_TOP，逐线直径不依赖矩形尺寸',()=>{
  const p=sample('edge'),{geometry:g,issues}=assessProject(p);
  const {rows,summary:s}=g.landing,a=wire(rows,'B04A'),b=wire(rows);
  assert.deepEqual([g.summary.complete,g.summary.crossings,s.ok,s.errors,s.unknowns],[30,0,29,1,0]);
  assert.deepEqual([s.pairs,s.measuredPairs,s.ruledPairs,s.unknownPairs],[435,435,435,0]);
  assert.deepEqual(issues.map(i=>[i.code,i.wires,i.pins,i.pads,i.ports]),
    [['LAND_KEEPOUT_EDGE',['B04B'],['4'],['PAD_4'],['VDD18']]]);
  assert.match(issues[0].message,/K4_TOP/);
  for(const r of [a,b]){
    assert.deepEqual([r.pin,r.width,r.height,r.shape,r.angle,r.diameterSource],['4',null,null,'polygon',30,'wire']);
    assert.deepEqual([r.cx,r.cy,r.x,r.minEdge,r.minGap,r.gap],[-1650,206.25,-1650,10,10,26]);
  }
  assert.deepEqual([a.diameter,a.status,a.limiting,b.diameter,b.status,b.limiting],[36,'ok','outer',28,'error','keepout']);
  assert.deepEqual([b.keepoutId,b.y,b.nearest],['K4_TOP',241.25,'B04A']);
  assert.equal(b.keepoutEdge,b.edge);
  assert.ok(b.outerEdge>b.minEdge);
});

test('单线调整 · 只改 B04B 全局 dy，按旋转禁区下沿独立验算净距和球距',()=>{
  const p=sample('edge'),original=structuredClone(p),expected=structuredClone(p);
  assert.equal(wire(p.oa.wires).dy,35);
  wire(expected.oa.wires).dy=23;
  const {project,method,before,after,review}=fitLanding(p,'B04B');
  assert.equal(method,'同脚对称');
  assert.deepEqual(p,original);
  assert.deepEqual(project,expected);
  assert.deepEqual(project,sample('ok'));
  assert.deepEqual(before,wire(audit(original).rows));
  assert.deepEqual(after,wire(audit(project).rows));
  for(const [r,dy,clearance] of [[before,35,'3.6891'],[after,23,'14.0814']]){
    // The local y of a global (0,dy) is dy*cos(30°). The nearest
    // keepout segment runs along y=48 and the radius is 14 µm.
    const gap=48-dy*Math.sqrt(3)/2-14;
    assert.ok(Math.abs(r.keepoutEdge-gap)<1e-9);
    assert.equal(r.keepoutEdge.toFixed(4),clearance);
    assert.equal(r.edge,r.keepoutEdge);
    assert.equal(r.margin,r.edge-10);
    assert.equal(r.gap,dy+23-(36+28)/2);
  }
  assert.deepEqual([after.status,after.y,after.nearest,after.gapMargin],['ok',229.25,'B04A',4]);
  assert.deepEqual(review.issues,[]);
  assert.deepEqual([review.geometry.landing.summary.ok,review.geometry.landing.summary.ruledPairs],[30,435]);
  assert.equal(wire(review.geometry.landing.rows,'B04A').gap,14);
  project.regions.shapes[0].points[0][0]=0;
  project.regions.keepouts[0].points[0][1]=0;
  project.regions.balls[0].diameter=1;
  assert.deepEqual(p,original);
});

test('区域导出 · 三种状态均可重读 26 项，逐线 CSV、JSON、局部图和整张 SVG 身份一致',()=>{
  for(const mode of ['edge','ok','missing']){
    const p=sample(mode),files=artifacts(p),report=JSON.parse(files['report.json']);
    assert.equal(Object.keys(files).length,26);
    const restored=normalizeProject(JSON.parse(files['project.json']));
    assert.deepEqual(restored,p);
    assert.deepEqual(artifacts(restored),files);
    assert.deepEqual(parseLandingCSV(files['landing.csv']),p.landing);
    const {units,rules,regions,rows,summary}=report.landing;
    assert.equal(units,'µm');
    assert.deepEqual(rules,p.landing);
    assert.deepEqual(regions,p.regions);
    for(const key of tables)assert.deepEqual(parseRegionCSV(key,files[key+'.csv']),regions[key]);
    assert.deepEqual({rows,summary},audit(p));
    assert.deepEqual(report.oa.wires,p.oa.wires);
    const check=byWire(files['landing-check.csv']),bond=byWire(files['bonding.csv']);
    const svg=files['landing.svg'];
    assert.doesNotMatch(svg,/NaN|Infinity|undefined|data-a=|data-id=/);
    assert.equal(svg.match(/class="landDrawing regionDrawing"/g)?.length,26);
    assert.match(svg,/<title>K4_TOP<\/title>/);
    assert.match(svg,/12 点多边形\s+·\s+30°/);
    const ids=[...svg.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
    assert.equal(new Set(ids).size,ids.length);
    for(const [,id] of svg.matchAll(/url\(#([^)]+)\)/g))assert.ok(ids.includes(id),id);
    assert.equal(new Set(rows.map(r=>r.wire)).size,30);
    for(const r of rows){
      const q=check.get(r.wire),b=bond.get(r.wire),w=wire(p.oa.wires,r.wire);
      assert.deepEqual([b.wire,b.pin,b.pad,b.leadX_um,b.leadY_um,b.issueCodes],[q.wire,q.pin,q.pad,q.x,q.y,q.codes]);
      assert.deepEqual([b.window,b.leadDx_um,b.leadDy_um],[w.window,String(w.dx),String(w.dy)]);
      const {edgePoint,...record}=r;
      const expected={...record,edgeX:edgePoint?.[0],edgeY:edgePoint?.[1]};
      for(const [key,value] of Object.entries(expected))
        assert.equal(q[key],Array.isArray(value)?value.join('|'):String(value??''),r.wire+' '+key);
      const title='<title>'+r.wire+' · '+(r.diameter?'Ø '+r.diameter+' µm':'直径待定')+'</title>';
      assert.equal(svg.split(title).length,2,title);
    }
    const group=rows.filter(r=>r.pin==='4');
    const detail=landingDrawing(group,structuredClone(wire(group)),true,p,'preview');
    assert.match(detail,/data-id="B04A"/);
    assert.match(detail,/data-id="B04B"/);
    assert.match(detail,/<title>K4_TOP<\/title>/);
    if(mode==='edge')assert.match(svg,/边缘净距 3\.6891\s+·\s+边缘余量 -6\.3109/);
  }
});

test('缺球径 · 仅 B04B 待定，406 对可审查，29 对缺数据不写零值',()=>{
  const p=sample('missing'),files=artifacts(p),report=JSON.parse(files['report.json']);
  const {rows,summary:s}=report.landing,a=wire(rows,'B04A'),b=wire(rows);
  assert.deepEqual([s.total,s.ok,s.errors,s.unknowns],[30,29,0,1]);
  assert.deepEqual([s.pairs,s.measuredPairs,s.ruledPairs,s.unknownPairs],[435,406,406,29]);
  assert.deepEqual(report.issues.map(i=>[i.level,i.code,i.wires]),[['unknown','LAND_RULE_INCOMPLETE',['B04B']]]);
  assert.deepEqual([a.status,a.diameter,a.diameterSource,b.status,b.diameterSource],['ok',36,'wire','unknown','unknown']);
  assert.deepEqual([b.x,b.y,b.keepoutId],[-1650,229.25,'K4_TOP']);
  const q=byWire(files['landing-check.csv']).get('B04B');
  for(const key of ['diameter','edge','outerEdge','keepoutEdge','gap','margin','gapMargin']){
    assert.equal(b[key],null,key);
    assert.equal(q[key],'',key);
  }
  assert.deepEqual([b.edgePoint,q.edgeX,q.edgeY],[null,'','']);
  assert.throws(()=>fitLanding(p,'B04B'),/完整/);
  p.regions.balls.push({wire:'B04B',diameter:28});
  assert.deepEqual(audit(p),audit(sample('ok')));
});

test('同脚混用默认和逐线球径 · 覆盖只影响指定线，撤销后双方报告球距不足',()=>{
  const p=sample('ok');
  p.landing.find(r=>r.pin==='4').diameter=40;
  p.regions.balls=p.regions.balls.filter(r=>r.wire==='B04B');
  const {rows}=audit(p),a=wire(rows,'B04A'),b=wire(rows);
  assert.deepEqual([a.diameter,a.diameterSource,b.diameter,b.diameterSource],[40,'pin',28,'wire']);
  assert.deepEqual([a.gap,b.gap,a.status,b.status],[12,12,'ok','ok']);
  const svg=artifacts(p)['landing.svg'];
  assert.match(svg,/<title>B04A · Ø 40 µm<\/title>/);
  assert.match(svg,/<title>B04B · Ø 28 µm<\/title>/);
  p.regions.balls=[];
  const result=assessProject(p);
  assert.deepEqual(result.issues.filter(i=>i.code==='LAND_GAP').map(i=>i.wires),[['B04A','B04B']]);
  for(const id of ['B04A','B04B']){
    const r=wire(result.geometry.landing.rows,id);
    assert.deepEqual([r.diameter,r.diameterSource,r.gap,r.gapMargin],[40,'pin',6,-4]);
    assert.ok(r.codes.includes('LAND_GAP'));
  }
});

test('旧矩形工程 · 保留原 23 项及明细列，区域工程只多三张规则表',()=>{
  const old=landingExample(...source),legacy=artifacts(old),files=artifacts(sample());
  assert.equal(Object.keys(legacy).length,23);
  assert.deepEqual(Object.keys(files).filter(k=>!(k in legacy)).sort(),tables.map(k=>k+'.csv').sort());
  const report=JSON.parse(legacy['report.json']);
  assert.ok(!Object.hasOwn(JSON.parse(legacy['project.json']),'regions'));
  assert.ok(!Object.hasOwn(report.landing,'regions'));
  assert.ok(report.landing.rows.every(r=>!('diameterSource' in r)&&!('shape' in r)));
  assert.equal(legacy['landing-check.csv'].split('\r\n')[0],
    'wire,pad,pin,x,y,cx,cy,width,height,diameter,minEdge,minGap,left,right,bottom,top,edge,margin,gap,nearest,gapRule,gapMargin,worstGapMargin,worstNeighbor,status,codes');
  assert.doesNotMatch(legacy['landing.svg'],/regionDrawing/);
  assert.deepEqual(report.issues.map(i=>i.code),['LAND_EDGE']);
  const fixed=fitLanding(old,'B04B');
  assert.deepEqual([fixed.before.edge,fixed.after.edge],[5,17]);
  assert.deepEqual(artifacts(old),legacy);
});
