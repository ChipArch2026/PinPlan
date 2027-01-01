import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { toleranceExample,dualExample } from '../tools/pinplan/examples.mjs';
import { normalizeProject } from '../tools/pinplan/inputs.mjs';
import { parseToleranceCSV } from '../tools/pinplan/tolerance-input.mjs';
import { assessProject } from '../tools/pinplan/checks.mjs';
import { artifacts } from '../tools/pinplan/outputs.mjs';

const source=['bridge-multi.tsv','openings.csv'].map(f=>readFileSync(new URL('../tools/pinplan/examples/'+f,import.meta.url),'utf8'));
const sample=mode=>toleranceExample(...source,mode);
const wire=(rows,id='B04B')=>rows.find(r=>r.wire===id);
const reportOf=files=>JSON.parse(files['report.json']);
const value=v=>Array.isArray(v)?v.join('|'):String(v??'');

// Independently decode the output tables, including escaped source text.
function records(csv){
  const [header,...lines]=csv.trimEnd().split(/\r?\n/),cols=header.split(',');
  assert.equal(new Set(cols).size,cols.length);
  return lines.map(line=>{
    const matches=[...(','+line).matchAll(/,(?:"((?:[^"]|"")*)"|([^",]*))(?=,|$)/g)];
    assert.equal(matches.map(m=>m[0]).join(''),','+line);
    assert.equal(matches.length,cols.length);
    return Object.fromEntries(matches.map(([,text,plain],i)=>[cols[i],plain??text.replaceAll('""','"')]));
  });
}

test('公差导出 · 三种状态都能重建 34 项，逐线表和 60 条分端明细与报告逐字段对应',()=>{
  for(const mode of ['edge','ok','missing']){
    const p=sample(mode),original=structuredClone(p),files=artifacts(p),report=reportOf(files);
    assert.equal(Object.keys(files).length,34);
    const restored=normalizeProject(JSON.parse(files['project.json']));
    assert.deepEqual(restored,original);
    assert.deepEqual(artifacts(restored),files);
    assert.deepEqual(parseToleranceCSV(files['tolerances.csv']),p.tolerances);
    const {units,rules,scope,...t}=report.tolerance;
    assert.equal(units,'µm');
    assert.deepEqual(rules,p.tolerances);
    const review=assessProject(p);
    assert.deepEqual(t,review.geometry.tolerance);
    assert.deepEqual(report.issues,review.issues);
    const checks=records(files['tolerance-check.csv']),ends=records(files['tolerance-ends.csv']);
    assert.equal(checks.length,30);
    assert.equal(new Set(checks.map(r=>r.wire)).size,30);
    assert.equal(ends.length,60);
    assert.equal(new Set(ends.map(r=>r.side+' '+r.wire)).size,60);
    for(const row of t.rows){
      assert.deepEqual(wire(checks,row.wire),Object.fromEntries(Object.entries(row).map(([k,v])=>[k,value(v)])));
      for(const side of ['die','landing']){
        const q=ends.find(r=>r.side===side&&r.wire===row.wire),r=wire(t[side].rows,row.wire);
        assert.deepEqual([q.pad,q.pin,q.windowId,q.source],[row.pad,row.pin,row.windowId,wire(rules,row.wire).source]);
        const record={side,...r,windowId:row.windowId};
        for(const [k,v] of Object.entries(q))assert.equal(v,value(record[k]),row.wire+' '+side+' '+k);
        for(const k of ['position','diameterPlus','allowance','maxDiameter','margin','nominalEdge','nominalGap','codes'])
          assert.ok(Object.hasOwn(q,k),k);
      }
    }
    assert.deepEqual(p,original);
  }
});

test('限值来源 · 保留中文、内部空格、逗号、引号和空来源，分端表按线号回查',()=>{
  const p=sample('ok'),note='封装资料  Rev 2, "核准"（第 3 页）';
  wire(p.tolerances).source=note;
  wire(p.tolerances,'B04A').source='';
  p.tolerances.reverse();
  const files=artifacts(p),report=reportOf(files);
  assert.deepEqual(parseToleranceCSV(files['tolerances.csv']),p.tolerances);
  assert.deepEqual(report.tolerance.rules,p.tolerances);
  const ends=records(files['tolerance-ends.csv']);
  for(const [id,s] of [['B04B',note],['B04A','']]){
    assert.deepEqual(ends.filter(q=>q.wire===id).map(q=>q.source),[s,s]);
    for(const side of ['die','landing'])assert.equal(wire(report.tolerance[side].rows,id).source,s);
  }
  wire(p.tolerances).source='  ＝1+1';
  assert.throws(()=>artifacts(p),/source/);
});

test('最坏余量 · 标称两端通过的 B04B 在两端各报一项，联检仅新增一条冲突线',()=>{
  const p=sample('edge'),files=artifacts(p),report=reportOf(files),t=report.tolerance;
  const nominal=wire(report.dual.rows),worst=wire(t.rows),d=wire(t.die.rows),l=wire(t.landing.rows);
  assert.deepEqual([report.dual.summary.ok,nominal.status,nominal.margin],[30,'ok',.5]);
  assert.deepEqual([t.summary.ok,t.summary.errors,t.summary.newErrors,t.summary.unknowns],[29,1,1,0]);
  assert.deepEqual([worst.nominalStatus,worst.nominalMargin,worst.status,worst.limiting],['ok',.5,'error','landEdge']);
  assert.deepEqual([d.position,d.diameterPlus,d.maxDiameter,d.allowance,d.nominalEdge,d.edge,d.margin],[1,1,21,1.5,4.5,3,-1]);
  assert.deepEqual([l.position,l.diameterPlus,l.maxDiameter,l.allowance,l.margin.toFixed(4)],[1,2,30,2,'-1.3827']);
  assert.equal(worst.margin,l.margin);
  assert.equal(t.summary.minMargin,l.margin);
  const codes=['TOL_DIE_EDGE','TOL_LAND_KEEPOUT_EDGE'];
  assert.deepEqual(report.issues.map(i=>i.code).sort(),codes);
  assert.deepEqual(wire(records(files['bonding.csv'])).issueCodes.split('|').sort(),codes);
  const {tolerances,...old}=p,before=artifacts(old);
  assert.deepEqual(report.bonding.wires,reportOf(before).bonding.wires);
  for(const key of ['dual-check.csv','die-check.csv','landing-check.csv','wires.csv','dual.svg'])
    assert.equal(files[key],before[key],key);
});

test('公差 SVG · 每线双端各有同心包络，半径比例按位移和直径增量验算，缺值不画包络',()=>{
  for(const mode of ['edge','ok','missing']){
    const files=artifacts(sample(mode)),t=reportOf(files).tolerance,svg=files['tolerance.svg'];
    assert.match(svg,/最坏净距联检/);
    assert.doesNotMatch(svg,/NaN|Infinity|undefined|data-a=|data-id=/);
    assert.doesNotMatch(files['dual.svg'],/tolEnvelope/);
    const cards=svg.split('<g transform="translate(').slice(1);
    assert.equal(cards.length,30);
    assert.equal(svg.match(/class="tolEnvelope"/g)?.length,mode==='missing'?59:60);
    const ids=[...svg.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
    assert.equal(ids.length,new Set(ids).size);
    for(const [,id] of svg.matchAll(/url\(#([^)]+)\)/g))assert.ok(ids.includes(id),id);
    for(const q of t.rows){
      const card=cards.find(s=>s.includes('aria-label="'+q.wire+' · '+q.pad+' · '+q.windowId+' 裸片焊点"'));
      assert.ok(card.includes('aria-label="封装脚 '+q.pin+' · '+q.wire+' · '));
      assert.ok(card.includes('>'+({ok:'通过',unknown:'待定',error:'冲突'}[q.status])+'</text>'));
      const pictures=card.split('<svg ').slice(1);
      assert.equal(pictures.length,2);
      for(const [i,side] of ['die','landing'].entries()){
        const r=wire(t[side].rows,q.wire);
        const circles=[...pictures[i].matchAll(/<circle\b([^>]*?)\/>/g)].map(m=>
          Object.fromEntries([...m[1].matchAll(/(\w+)="([^"]+)"/g)].map(([,k,v])=>[k,v])));
        const outer=circles.find(c=>c.class==='tolEnvelope'),inner=circles.find(c=>!c.class);
        assert.ok(inner);
        if(r.allowance===null){assert.equal(outer,undefined);continue}
        assert.deepEqual([outer.cx,outer.cy],[inner.cx,inner.cy]);
        const ratio=(r.diameter+r.diameterPlus+2*r.position)/r.diameter;
        assert.ok(Math.abs(outer.r/inner.r-ratio)<1e-5,q.wire+' '+side);
      }
    }
  }
});

test('公差待定 · 裸片缺一项上限不借用封装端结果，保留标称边距和 406 对可核对数据',()=>{
  const files=artifacts(sample('missing')),t=reportOf(files).tolerance;
  const ends=records(files['tolerance-ends.csv']),d=wire(ends.filter(r=>r.side==='die'));
  const row=wire(records(files['tolerance-check.csv']));
  assert.deepEqual([t.die.summary.ruledPairs,t.landing.summary.ruledPairs,t.die.summary.unknownPairs],[406,435,29]);
  assert.deepEqual([t.summary.errors,t.summary.unknowns,t.summary.newErrors],[0,1,0]);
  assert.deepEqual([d.nominalStatus,d.nominalEdge,d.maxDiameter,d.status],['ok','6','21','unknown']);
  for(const k of ['position','allowance','edge','margin','gap','worstGapMargin'])assert.equal(d[k],'',k);
  assert.deepEqual([row.dieStatus,row.landStatus,row.status,row.limiting,row.margin],['unknown','ok','unknown','landGap','1']);
});

test('兼容 0.9 · 旧工程保持 30 项，附加公差保留各自标称偏移，只统计新发生的冲突',()=>{
  const original=sample('edge'),full=artifacts(original),{tolerances,...sameNominal}=original;
  for(const p of [sameNominal,dualExample(...source)]){
    const old=artifacts(p),legacy=reportOf(old);
    assert.equal(Object.keys(old).length,30);
    assert.ok(!Object.hasOwn(legacy,'tolerance'));
    assert.ok(!Object.hasOwn(JSON.parse(old['project.json']),'tolerances'));
    assert.deepEqual(Object.keys(full).filter(k=>!(k in old)).sort(),
      ['tolerance-check.csv','tolerance-ends.csv','tolerance.svg','tolerances.csv']);
    const merged=artifacts({...p,tolerances:parseToleranceCSV(full['tolerances.csv'])}),report=reportOf(merged);
    assert.deepEqual(JSON.parse(merged['project.json']),{...p,tolerances});
    assert.deepEqual(report.dual,legacy.dual);
    assert.deepEqual(report.bonding.wires,legacy.bonding.wires);
    if(p===sameNominal)assert.deepEqual(merged,full);
    else{
      assert.deepEqual([wire(p.die).dy,wire(p.oa.wires).dy],[5,35]);
      assert.deepEqual([report.dual.summary.errors,report.tolerance.summary.errors,report.tolerance.summary.newErrors],[1,1,0]);
    }
  }
});
