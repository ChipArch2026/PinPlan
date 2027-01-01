import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dualExample, regionExample } from '../tools/pinplan/examples.mjs';
import { normalizeProject } from '../tools/pinplan/inputs.mjs';
import { parseOAMap } from '../tools/pinplan/oa-input.mjs';
import { parseLandingCSV, parseDieCSV } from '../tools/pinplan/landing-input.mjs';
import { parseRegionCSV } from '../tools/pinplan/region-input.mjs';
import { assessProject } from '../tools/pinplan/checks.mjs';
import { artifacts } from '../tools/pinplan/outputs.mjs';

const source=['bridge-multi.tsv','openings.csv'].map(name=>
  readFileSync(new URL('../tools/pinplan/examples/'+name,import.meta.url),'utf8'));
const sample=mode=>dualExample(...source,mode);
const wire=(rows,id='B04B')=>rows.find(r=>r.wire===id);
const reportOf=files=>JSON.parse(files['report.json']);
const value=v=>Array.isArray(v)?v.join('|'):String(v??'');

// The example's data cells contain no commas or escaped quotes.
function records(csv){
  const [header,...lines]=csv.trim().split(/\r?\n/),cols=header.split(',');
  assert.equal(new Set(cols).size,cols.length);
  return lines.map(line=>{
    const cells=line.split(',').map(s=>s.replace(/^"(.*)"$/,'$1'));
    assert.equal(cells.length,cols.length);
    return Object.fromEntries(cols.map((k,i)=>[k,cells[i]]));
  });
}
function compareRows(csv,rows,side){
  const data=records(csv),byWire=new Map(data.map(r=>[r.wire,r]));
  assert.equal(data.length,30);
  assert.equal(byWire.size,30);
  assert.equal(new Set(rows.map(r=>r.wire)).size,30);
  for(const row of rows){
    const {edgePoint,...record}=row;
    if(side==='landing')Object.assign(record,{edgeX:edgePoint?.[0],edgeY:edgePoint?.[1]});
    const expected=Object.fromEntries(Object.entries(record).map(([k,v])=>[k,value(v)]));
    assert.deepEqual(byWire.get(row.wire),expected,side+' '+row.wire);
  }
}

test('双端导出 · 三种状态的 30 项输出可以重建，三张检查明细与报告逐字段一致',()=>{
  for(const mode of ['edge','ok','missing']){
    const p=sample(mode),original=structuredClone(p);
    const files=artifacts(p),report=reportOf(files),checked=assessProject(p);
    assert.equal(Object.keys(files).length,30);
    assert.deepEqual(p,original);
    const project=normalizeProject(JSON.parse(files['project.json']));
    assert.deepEqual(project,p);
    assert.deepEqual(artifacts(project),files);
    assert.deepEqual(parseDieCSV(files['die.csv']),p.die);
    assert.deepEqual(parseLandingCSV(files['landing.csv']),p.landing);
    for(const k of ['shapes','keepouts','balls'])assert.deepEqual(parseRegionCSV(k,files[k+'.csv']),p.regions[k]);
    for(const k of ['openings','wires'])assert.deepEqual(parseOAMap(k,files[k+'.csv']),p.oa[k]);
    assert.deepEqual(report.issues,checked.issues);
    assert.equal(report.bonding.start,'die-footprint');
    assert.deepEqual(report.die.rules,p.die);
    assert.deepEqual(report.landing.rules,p.landing);
    assert.deepEqual(report.landing.regions,p.regions);
    for(const side of ['die','dual','landing']){
      const {units,rows,summary}=report[side];
      assert.equal(units,'µm');
      assert.deepEqual({rows,summary},checked.geometry[side]);
      compareRows(files[side+'-check.csv'],rows,side);
    }
  }
});

test('双端联检 · 同一线两端各报一项，联检按线计数并保留约束最紧的一项',()=>{
  const report=reportOf(artifacts(sample('edge')));
  const {die,landing,dual,issues}=report;
  assert.deepEqual(issues.map(i=>i.code).sort(),['DIE_EDGE','LAND_KEEPOUT_EDGE']);
  for(const i of issues)assert.deepEqual([i.wires,i.pads,i.pins],[['B04B'],['PAD_4'],['4']]);
  assert.deepEqual([die.summary.errors,landing.summary.errors,dual.summary.errors,dual.summary.ok],[1,1,1,29]);
  assert.deepEqual([die.summary.ruledPairs,landing.summary.ruledPairs],[435,435]);
  const d=wire(die.rows),l=wire(landing.rows),r=wire(dual.rows);
  assert.deepEqual([d.width,d.height,d.diameter,d.edge,d.margin,d.usableWidth,d.usableHeight],[54,32,20,1,-3,26,4]);
  assert.deepEqual([l.diameter,l.keepoutId,l.margin.toFixed(4)],[28,'K4_TOP','-6.3109']);
  assert.deepEqual([r.dieStatus,r.landStatus,r.status,r.limiting],['error','error','error','landEdge']);
  assert.equal(dual.summary.minMargin,l.margin);
  for(const q of dual.rows){
    const a=wire(die.rows,q.wire),b=wire(landing.rows,q.wire);
    assert.deepEqual([a.pad,a.windowId,b.pad,b.pin],[q.pad,q.windowId,q.pad,q.pin]);
    assert.deepEqual([q.dieMargin,q.landMargin,q.dieGapMargin,q.landGapMargin],
      [a.margin,b.margin,a.worstGapMargin,b.worstGapMargin]);
    assert.equal(q.margin,Math.min(q.dieMargin,q.landMargin,q.dieGapMargin,q.landGapMargin));
  }
});

test('键合投影 · R90 焊窗保留中心，双轴偏移只作用于全局起点，长度采用实际焊点',()=>{
  const p=sample('ok');
  Object.assign(wire(p.die),{dx:-4,dy:1.5});
  const files=artifacts(p),report=reportOf(files);
  const windows=records(files['window-centers.csv']),bonds=records(files['bonding.csv']);
  assert.equal(bonds.length,30);
  const win=windows.find(r=>r.pad==='PAD_4'&&r.windowId==='W2'),b=wire(bonds);
  assert.deepEqual([win.orient,win.dx,win.dy,win.offsetX,win.offsetY,win.x,win.y],
    ['R90','23','20','-20','23','-910','125']);
  assert.deepEqual([b.windowX_um,b.windowY_um,b.startX_um,b.startY_um,b.leadX_um,b.leadY_um],
    ['-910','125','-914','126.5','-1650','229.25']);
  assert.ok(Math.abs(Number(b.length2D_um)-Math.hypot(-1650+914,229.25-126.5))<1e-9);
  for(const w of report.bonding.wires){
    const q=wire(bonds,w.wire),d=wire(report.die.rows,w.wire),l=wire(report.landing.rows,w.wire);
    assert.deepEqual([q.pad,q.pin,q.window,q.orient],[w.pad,w.pin,w.windowId,w.window.orient]);
    assert.deepEqual([q.windowX_um,q.windowY_um],[value(w.window.x),value(w.window.y)]);
    assert.deepEqual([q.startX_um,q.startY_um,q.leadX_um,q.leadY_um],[d.x,d.y,l.x,l.y].map(value));
    assert.deepEqual([w.x1,w.y1,w.x2,w.y2],[d.cx+d.dx,d.cy+d.dy,l.x,l.y]);
    assert.deepEqual([q.length2D_um,q.angle_deg],[value(w.length),value(w.angle)]);
  }
  assert.match(files['bonding.svg'],/B04B · W2[^<]+裸片焊点 -914, 126\.5 → 落点 -1650, 229\.25/);
});

test('双端 SVG · 每根线左右图同源，标识、两端直径、缺失提示和状态与报告对应',()=>{
  for(const mode of ['edge','ok','missing']){
    const files=artifacts(sample(mode)),report=reportOf(files),svg=files['dual.svg'];
    assert.doesNotMatch(svg,/NaN|Infinity|undefined|data-a=|data-id=/);
    const cards=svg.split('<g transform="translate(').slice(1);
    assert.equal(cards.length,30);
    const ids=[...svg.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
    assert.equal(ids.length,new Set(ids).size);
    for(const [,id] of svg.matchAll(/url\(#([^)]+)\)/g))assert.ok(ids.includes(id),id);
    for(const q of report.dual.rows){
      const die=wire(report.die.rows,q.wire),land=wire(report.landing.rows,q.wire);
      const own=cards.filter(s=>s.includes('aria-label="'+q.wire+' · '+q.pad+' · '+q.windowId+' 裸片焊点"'));
      assert.equal(own.length,1,q.wire);
      const card=own[0];
      assert.ok(card.includes('aria-label="封装脚 '+q.pin+' · '+q.wire+' · '));
      assert.ok(card.includes('>'+({ok:'通过',error:'冲突',unknown:'待定'})[q.status]+'</text>'));
      assert.ok(card.includes('>'+(die.diameter?'Ø '+die.diameter:'直径待定')+'</text>'));
      assert.ok(card.includes('<title>'+q.wire+' · Ø '+land.diameter+' µm</title>'));
      if(q.pin==='4')assert.match(card,/<title>K4_TOP<\/title>/);
      if(q.wire==='B04B'&&mode==='edge'){
        assert.match(card,/边缘余量\s+-3\s+·\s+最小球间余量\s+22/);
        assert.match(card,/边缘余量\s+-6\.3109\s+·\s+最小球间余量\s+16/);
      }
    }
  }
});

test('双端缺值 · 已知端的余量可用，双端球径均缺时不推断净距或丢失投影',()=>{
  const p=sample('missing');
  for(const both of [false,true]){
    if(both)p.regions.balls=p.regions.balls.filter(r=>r.wire!=='B04B');
    const files=artifacts(p),report=reportOf(files),{die,landing,dual}=report;
    const q=wire(dual.rows),r=wire(records(files['dual-check.csv']));
    assert.deepEqual([q.dieStatus,q.landStatus,q.status],['unknown',both?'unknown':'ok','unknown']);
    assert.deepEqual([dual.summary.ok,dual.summary.unknowns,dual.summary.errors],[29,1,0]);
    assert.deepEqual([die.summary.measuredPairs,die.summary.unknownPairs],[406,29]);
    assert.equal(landing.summary.measuredPairs,both?406:435);
    assert.equal(report.bonding.summary.complete,30);
    assert.deepEqual([q.dieMargin,q.dieGapMargin,r.dieMargin,r.dieGapMargin],[null,null,'','']);
    assert.deepEqual([q.limiting,q.margin,r.margin],both?['',null,'']:['landGap',4,'4']);
    assert.deepEqual(wire(records(files['bonding.csv'])).issueCodes.split('|').sort(),
      both?['DIE_RULE_INCOMPLETE','LAND_RULE_INCOMPLETE']:['DIE_RULE_INCOMPLETE']);
  }
  wire(p.oa.wires).dy=35;
  p.regions.balls.push({wire:'B04B',diameter:28});
  const q=wire(reportOf(artifacts(p)).dual.rows);
  assert.deepEqual([q.dieStatus,q.landStatus,q.status,q.limiting],['unknown','error','error','landEdge']);
});

test('双端缺值 · 只缺一个裸片偏移时仍保留焊窗中心，不能用它补键合起点',()=>{
  for(const axis of ['dx','dy']){
    const p=sample('ok');
    wire(p.die)[axis]=null;
    const files=artifacts(p),report=reportOf(files);
    const b=wire(records(files['bonding.csv'])),w=wire(report.bonding.wires);
    assert.deepEqual([b.windowX_um,b.windowY_um,b.startX_um,b.startY_um,b.length2D_um,b.angle_deg],['-910','125','','','','']);
    assert.deepEqual([w.x1,w.y1,w.length,w.angle],[null,null,null,null]);
    assert.equal(report.bonding.summary.complete,29);
    assert.equal(wire(report.dual.rows).status,'unknown');
    assert.match(files['dual.svg'],/焊点位置待定/);
    assert.doesNotMatch(files['bonding.svg'],/B04B · W2[^<]+裸片焊点 -910, 125/);
  }
});

test('兼容 0.8 · 未启用裸片规则时仍导出 26 项和原逐线投影列',()=>{
  const p=regionExample(...source),old=artifacts(p),next=artifacts(sample('edge'));
  const report=reportOf(old);
  assert.equal(Object.keys(old).length,26);
  assert.deepEqual(Object.keys(next).filter(k=>!(k in old)).sort(),['die-check.csv','die.csv','dual-check.csv','dual.svg']);
  assert.ok(!Object.hasOwn(JSON.parse(old['project.json']),'die'));
  assert.ok(!Object.hasOwn(report,'die')&&!Object.hasOwn(report,'dual'));
  assert.equal(report.bonding.start,'explicit-wire');
  assert.doesNotMatch(old['bonding.csv'],/start[XY]_um/);
  assert.equal(next['bonding.csv'].split('\r\n')[0],old['bonding.csv'].split('\r\n')[0]+',startX_um,startY_um');
  assert.deepEqual(report.issues.map(i=>i.code),['LAND_KEEPOUT_EDGE']);
  for(const key of ['landing.csv','landing-check.csv','window-centers.csv','wires.csv','openings.csv'])
    assert.equal(next[key],old[key],key);
});
