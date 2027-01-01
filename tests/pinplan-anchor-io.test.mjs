import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, realpathSync, rmSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { reachExample } from '../tools/pinplan/examples.mjs';
import { normalizeProject } from '../tools/pinplan/inputs.mjs';
import { assessProject } from '../tools/pinplan/checks.mjs';
import { artifacts } from '../tools/pinplan/outputs.mjs';
import { normalizeAnchors,parseAnchorsCSV,anchorsCSV } from '../tools/pinplan/anchor-input.mjs';
import { anchorStudy,anchorCSV,anchorJSON } from '../tools/pinplan/anchor-output.mjs';
import { anchorPairFrame } from '../tools/pinplan/anchor-pair.mjs';
import { anchorSpaceFrame } from '../tools/pinplan/anchor-space.mjs';

const dir=fileURLToPath(new URL('../tools/pinplan/',import.meta.url));
const source=['bridge-multi.tsv','openings.csv'].map(f=>readFileSync(join(dir,'examples',f),'utf8'));
const rules={dieZ:8,landZ:6,source:'规范 A, 第 "1" 版'};
function sample(mode='before'){
  const p=reachExample(...source,'ok');
  p.anchors={...rules};
  if(mode!=='before')p.wireLoops.find(t=>t.wire==='B17A').points[0][2]-=10;
  if(mode==='missing'||mode==='mixed')p.tolerances.find(t=>t.wire==='B17B').landPosition=null;
  if(mode==='height'||mode==='mixed')p.wireLoops[0].maxHeight=165;
  if(mode==='unresolved')p.packageSpace.find(t=>t.id==='CAV').xMax=1685.5-1e-8;
  if(mode==='unknownZ')p.anchors.landZ=null;
  return normalizeProject(p);
}
const geometry=p=>assessProject(p).geometry;
const report=f=>JSON.parse(f['report.json']);
const proof=f=>JSON.parse(f['anchor-proof.json']);
const close=(a,b)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<1e-7,a+' ≠ '+b);
function records(csv){
  const [header,...lines]=csv.trimEnd().split(/\r?\n/),cols=header.split(',');
  assert.equal(new Set(cols).size,cols.length);
  return lines.map(line=>{
    const matches=[...(','+line).matchAll(/,(?:"((?:[^"]|"")*)"|([^",]*))(?=,|$)/g)];
    assert.equal(matches.map(m=>m[0]).join(''),','+line);
    assert.equal(matches.length,cols.length);
    return Object.fromEntries(matches.map(([,quoted,plain],i)=>[cols[i],plain??quoted.replaceAll('""','"')]));
  });
}

test('双端公差表 · 每端独立保留未知值、零、单位、中文表头和引用来源',()=>{
  assert.equal(anchorsCSV(rules),'dieZ,landZ,source\r\n8,6,"规范 A, 第 ""1"" 版"\r\n');
  assert.deepEqual(parseAnchorsCSV(anchorsCSV(rules)),rules);
  const known={dieZ:0,landZ:null,source:'试验'};
  assert.deepEqual(parseAnchorsCSV('\uFEFF封装端高度偏差(µm)\t裸片端Z\t来源\r\n\t0 微米\t试验\r\n'),known);
  assert.deepEqual(normalizeAnchors({dieZ:'0',source:'试验'}),known);
  assert.deepEqual(normalizeAnchors({}),{dieZ:null,landZ:null,source:''});
  assert.deepEqual(parseAnchorsCSV('dieZ\n8.5e-2 um'),{dieZ:.085,landZ:null,source:''});
  for(const x of [null,[],false,{wire:'B01'},{dieZ:-1},{landZ:1e8},{landZ:NaN},{dieZ:true},{source:'＝1'}])
    assert.throws(()=>normalizeAnchors(x));
  for(const csv of ['dieZ,landZ\n','wire,dieZ\nB01,1','dieZ,裸片端Z\n1,1','dieZ\n1\n2','dieZ,landZ\n-1,2','dieZ,source\n0,=x'])
    assert.throws(()=>parseAnchorsCSV(csv));
});

test('双端定位联检 · 启用须有完整依赖，关闭时保留原工程导出',()=>{
  const {anchors,...plain}=sample(),{assembly,...prior}=plain;
  assert.throws(()=>normalizeProject({...prior,anchors}),/assembly/);
  assert.throws(()=>normalizeProject({...plain,projection:false,anchors}),/projection/);
  assert.throws(()=>anchorStudy(geometry(prior),anchors),/assembly/);
  for(const verifySpace of [false,true]){
    const f=artifacts(plain,{verifySpace}),r=report(f);
    assert.equal(Object.keys(f).length,verifySpace?58:56);
    assert.ok(!Object.keys(f).some(k=>k.startsWith('anchor')));
    assert.ok(!Object.hasOwn(r,'anchorProof')&&!Object.hasOwn(r,'baseSummary'));
    assert.deepEqual(JSON.parse(f['project.json']),plain);
  }
});

test('双端定位联检 · 线对和结构按装配顺序全量输出，端点状态和旧筛查分别留证',()=>{
  const p=sample(),saved=structuredClone(p),g=geometry(p),f=artifacts(p),s=proof(f),r=report(f);
  assert.deepEqual(p,saved);assert.deepEqual(JSON.parse(f['project.json']),p);
  assert.equal(Object.keys(f).length,59);
  assert.equal(s.tool,'PinPlan 2.7.0');assert.equal(r.tool,s.tool);assert.equal(s.units,'µm');
  assert.deepEqual(r.anchorProof,s.summary);assert.deepEqual(s.summary.heightSummary,s.heights.summary);
  assert.deepEqual(s.rules,p.anchors);assert.deepEqual(parseAnchorsCSV(f['anchors.csv']),p.anchors);
  assert.deepEqual(s.assembly,p.assembly);assert.equal(s.positions.length,30);
  assert.equal(s.summary.total,555);assert.equal(s.summary.pairs,435);assert.equal(s.summary.structures,120);
  assert.equal(s.summary.certified,554);assert.equal(s.summary.witness,1);assert.equal(s.summary.unresolved+s.summary.unknown,0);
  assert.equal(s.summary.heightSummary.certified,30);assert.equal(s.heights.rows.length,30);
  assert.equal(r.baseSummary.errors,0);assert.equal(r.summary.errors,1);assert.equal(r.summary.unknowns,0);
  assert.deepEqual(s.rows.map(t=>[t.wire,t.peer,t.kind]),[
    ...g.assembly.pairs.map(t=>[t.wireA,t.wireB,'pair']),...g.assembly.details.map(t=>[t.wire,t.id,t.kind])]);
  const bad=s.rows.find(t=>t.status==='witness');
  assert.deepEqual([bad.wire,bad.peer],['B17A','B17B']);
  close(bad.margin,-.59134748868);assert.ok(bad.fixed>bad.required&&bad.upper<bad.required);
  const ext=artifacts(p,{verifySpace:true});assert.equal(Object.keys(ext).length,61);
  for(const key of ['anchor-proof.csv','anchor-proof.json','anchors.csv'])assert.equal(ext[key],f[key]);
  assert.equal(report(ext).structureProof.certified,120);
});

test('双端定位联检 · CSV 和 JSON 无舍入回读，重放全表最近点和净距',()=>{
  const p=sample(),g=geometry(p),s=anchorStudy(g,p.anchors),rows=records(anchorCSV(s));
  assert.equal(rows.length,555);
  for(const [i,t] of JSON.parse(anchorJSON(s)).rows.entries()){
    const raw=rows[i];
    for(const [key,v] of Object.entries(raw)){
      const expected=t[key];
      assert.equal(v,Array.isArray(expected)?expected.join(' '):String(expected??''),i+' '+key);
    }
    const pair=t.kind==='pair',d=(pair?anchorPairFrame:anchorSpaceFrame)(g,t).detail;
    close(d.gap,t.upper);assert.ok(t.lower<=t.upper);close(t.margin,t.upper-t.required);
    assert.deepEqual(pair?d.pointA:d.point,t.point);assert.deepEqual(pair?d.pointB:d.boundary,t.boundary);
  }
});

test('双端定位联检 · 只缺一端水平偏差时保留盖板及弧高，有关项留空',()=>{
  const f=artifacts(sample('missing')),s=proof(f),r=report(f);
  assert.equal(s.summary.unknown,32);assert.equal(s.summary.certified,523);assert.equal(s.summary.heightSummary.certified,30);
  assert.equal(s.rows.filter(t=>t.status==='unknown'&&t.kind==='pair').length,29);
  assert.equal(s.rows.find(t=>t.wire==='B17B'&&t.peer==='LID').status,'certified');
  const csv=records(f['anchor-proof.csv']);
  for(const [i,t] of s.rows.entries())if(t.status==='unknown'){
    assert.ok(t.wire==='B17B'||t.peer==='B17B');assert.ok(Number.isFinite(t.fixed));
    for(const key of ['upper','lower','margin','dieShift','landShift','point','boundary']){
      assert.equal(t[key],null);assert.equal(csv[i][key],'');
    }
  }
  assert.equal(r.summary.unknowns,r.baseSummary.unknowns+32);
  const z=report(artifacts(sample('unknownZ')));
  assert.equal(z.anchorProof.unknown,555);assert.equal(z.anchorProof.heightSummary.unknown,30);
  assert.equal(z.anchorProof.minMargin,null);assert.equal(z.anchorProof.heightSummary.minMargin,null);
  assert.equal(z.summary.unknowns,585);assert.equal(z.summary.errors,0);
});

test('双端定位联检 · 区间未决、单独弧高超限及超限与缺失并存的计数互不抵消',()=>{
  const t=report(artifacts(sample('unresolved'))),h=report(artifacts(sample('height'))),m=report(artifacts(sample('mixed')));
  assert.equal(t.baseSummary.errors+t.baseSummary.unknowns,0);assert.equal(t.anchorProof.unresolved,9);
  assert.equal(t.summary.unknowns,9);assert.equal(t.summary.errors,0);
  assert.equal(h.anchorProof.certified,555);assert.equal(h.anchorProof.heightSummary.witness,1);
  assert.equal(h.baseSummary.errors,0);assert.equal(h.summary.errors,1);close(h.anchorProof.heightSummary.minMargin,-3.5);
  assert.equal(m.summary.errors,1);assert.equal(m.summary.unknowns,m.baseSummary.unknowns+32);
});

test('双端定位联检 · 超限或乱序的批次拒绝出具局部结论',()=>{
  const g=geometry(sample()),tot=g.assembly.summary;
  tot.omittedPairs=1;assert.throws(()=>anchorStudy(g,rules),/8192/);tot.omittedPairs=0;
  tot.pairs=8192;assert.throws(()=>anchorStudy(g,rules),/8192/);tot.pairs=435;
  const last=g.assembly.details.pop();assert.throws(()=>anchorStudy(g,rules),/完整/);g.assembly.details.push(last);
  g.assembly.pairs.reverse();assert.throws(()=>anchorStudy(g,rules),/顺序/);g.assembly.pairs.reverse();
  g.assembly.details.reverse();assert.throws(()=>anchorStudy(g,rules),/顺序/);g.assembly.details.reverse();
  for(const r of g.loops.rows)r.path=Array(18).fill(r.path[0]);
  assert.throws(()=>anchorStudy(g,rules),/100000/);
});

test('双端定位联检 · CSV 拒绝伪装公式、无效坐标和非有限值',()=>{
  const csv=(key,value)=>anchorCSV({rows:[{[key]:value}]});
  for(const key of ['wire','peer','kind','status','face'])for(const x of [' =1','＋1','＠x','a\nb'])
    assert.throws(()=>csv(key,x),/无效文本/);
  for(const key of ['dieShift','landShift','otherDieShift','otherLandShift','point','boundary','shift'])
    for(const x of [[0,0],[0,,0],[0,NaN,0],false])assert.throws(()=>csv(key,x),/三个/);
  assert.throws(()=>csv('fixed',Infinity),/有限数值/);
  assert.match(csv('dieShift',[-1,0,.25]),/"-1 0 0.25"/);
});

function fixture(t){
  const root=realpathSync(tmpdir()),work=mkdtempSync(join(root,'pinplan-anchor-'));
  t.after(()=>{
    assert.equal(realpathSync(work),work);assert.equal(dirname(work),root);
    rmSync(work,{recursive:true,force:true});
  });
  const put=(name,data)=>writeFileSync(join(work,name),data);
  const read=name=>readFileSync(join(work,name),'utf8');
  function run(expected,...args){
    const ret=spawnSync(process.execPath,[join(dir,'cli.mjs'),...args],{cwd:work,encoding:'utf8',timeout:45000});
    assert.ifError(ret.error);assert.equal(ret.status,expected,ret.stderr+ret.stdout);return ret;
  }
  return {run,put,read,work};
}

test('双端定位 CLI · 逐表导入、仅打印、自动调整和双重复核导出一致',t=>{
  const {run,put,read,work}=fixture(t),p=sample(),{anchors,...plain}=p;
  put('base.json',JSON.stringify(plain));put('anchors.csv','\uFEFF'+anchorsCSV(anchors));
  const args=['--project','base.json','--anchors','anchors.csv'];
  const list=readdirSync(work);
  const output=run(2,...args).stdout;assert.deepEqual(readdirSync(work),list);
  assert.match(output,/双端定位联检 · 共 555 项 · 线对 435 对 · 结构 120 项 · 已证满足 554 项 · 可达超限 1 项/);
  assert.match(output,/B17A \/ B17B/);
  const before=run(2,...args,'--out','before').stdout;
  assert.equal(before.slice(0,before.lastIndexOf('已写入 ')),output);
  assert.equal(readdirSync(join(work,'before')).length,59);
  const after=run(0,'--project','before/project.json','--fit-anchor','B17A','--verify-space','--out','after').stdout;
  assert.match(after,/中间点 ΔZ -10 µm/);assert.match(after,/已证满足 555 项/);
  assert.equal(readdirSync(join(work,'after')).length,61);
  const expected=sample('after'),files=artifacts(expected,{verifySpace:true});
  for(const name of ['project.json','anchors.csv','anchor-proof.json','anchor-proof.csv','report.json'])
    assert.equal(read('after/'+name),files[name],name);
  assert.equal(read('base.json'),JSON.stringify(plain));assert.equal(read('anchors.csv'),'\uFEFF'+anchorsCSV(anchors));
});

test('双端定位 CLI · 未决和未知退出 3，弧高超限优先退出 2',t=>{
  const {put,run}=fixture(t);
  for(const [mode,exit,re] of [['height',2,/弧高 B01/],['mixed',2,/冲突或风险 1 · 待定 35/],
    ['unresolved',3,/区间未决 9 项/],['unknownZ',3,/冲突或风险 0 · 待定 585/]]){
    put(mode+'.json',JSON.stringify(sample(mode)));
    assert.match(run(exit,'--project',mode+'.json').stdout,re);
  }
});

test('双端定位 CLI · 缺依赖、重复开关、冲突操作、无解待核均不创建输出目录',t=>{
  const {put,run,work}=fixture(t),{anchors,...plain}=sample(),{assembly,...prior}=plain;
  put('prior.json',JSON.stringify(prior));put('base.json',JSON.stringify(plain));put('missing.json',JSON.stringify(sample('missing')));
  put('anchors.csv',anchorsCSV(anchors));
  const list=readdirSync(work);
  const bad=(input,...args)=>run(1,'--project',input,'--out','blocked',...args).stderr;
  assert.match(bad('prior.json','--anchors','anchors.csv'),/--assembly/);
  assert.match(bad('base.json','--anchors','anchors.csv','--anchors','anchors.csv'),/重复/);
  assert.match(bad('base.json','--fit-anchor','B17A'),/--anchors/);
  assert.match(bad('base.json','--fit-anchor','B17A','--fit-loop','B17B'),/不能同时/);
  assert.match(bad('base.json','--fit-anchor','B17A','--suggest'),/不能同时/);
  assert.match(bad('missing.json','--fit-anchor','B17A'),/待核|补齐/);
  assert.deepEqual(readdirSync(work),list);
});
