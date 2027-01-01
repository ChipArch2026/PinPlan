import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, realpathSync, rmSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { landingExample, multiExample } from '../tools/pinplan/examples.mjs';
import { assessProject } from '../tools/pinplan/checks.mjs';
import { normalizeProject } from '../tools/pinplan/inputs.mjs';
import { parseLandingCSV, landingCSV } from '../tools/pinplan/landing-input.mjs';
import { landingDrawing } from '../tools/pinplan/landing-output.mjs';
import { fitLanding } from '../tools/pinplan/landing-plan.mjs';
import { artifacts } from '../tools/pinplan/outputs.mjs';

const cwd=fileURLToPath(new URL('../tools/pinplan/',import.meta.url));
const file=name=>readFileSync(join(cwd,'examples',name),'utf8');
const source=[file('bridge-multi.tsv'),file('openings.csv')];
const sample=mode=>landingExample(...source,mode);
const line=(rows,key='B04B')=>rows.find(r=>r.wire===key);
const rule=(p,pin='4')=>p.landing.find(r=>r.pin===pin);
const audit=p=>assessProject(p).geometry.landing;
// These fixture values do not contain commas or embedded quotes.
function table(text){
  const [header,...body]=text.trim().split(/\r?\n/),keys=header.split(',');
  return body.map(s=>{
    const values=s.split(',').map(v=>v.replace(/^"(.*)"$/,'$1'));
    assert.equal(values.length,keys.length);
    return Object.fromEntries(keys.map((key,i)=>[key,values[i]]));
  });
}

test('落点样例 · 仅 B04B 上边净距不足，其余 29 根通过，投影完整且没有交叉',()=>{
  const p=sample(),{issues,geometry:g}=assessProject(p);
  assert.equal(p.landing.length,26);
  assert.deepEqual([g.summary.complete,g.summary.crossings],[30,0]);
  assert.equal(issues.length,1);assert.equal(issues[0].code,'LAND_EDGE');
  assert.deepEqual([issues[0].wires,issues[0].pads,issues[0].pins,issues[0].ports],[['B04B'],['PAD_4'],['4'],['VDD18']]);
  const {rows,summary:s}=g.landing,r=line(rows);
  assert.deepEqual([s.total,s.ok,s.errors,s.unknowns,s.minMargin],[30,29,1,0,-5]);
  assert.deepEqual([r.cx,r.cy,r.x,r.y],[-1650,206.25,-1650,241.25]);
  assert.deepEqual([r.left,r.right,r.bottom,r.top],[28,28,75,5]);
  assert.deepEqual([r.edge,r.minEdge,r.margin,r.gap,r.nearest],[5,10,-5,26,'B04A']);
  assert.equal(line(rows,'B04A').status,'ok');
  assert.equal(r.gap,Math.abs(35-(-23))-32);
  assert.equal(s.minGap,14); // Other parallel leads already have this gap.
});

test('同脚对称候选 · 只改 B04B 的 dy，审计前后与输入快照互不污染',()=>{
  const p=sample(),original=structuredClone(p),expected=structuredClone(p);
  line(expected.oa.wires).dy=23;
  const {project,before,after,review,method}=fitLanding(p,'B04B');
  assert.equal(method,'同脚对称');
  assert.deepEqual(p,original);assert.deepEqual(project,expected);
  assert.deepEqual(before,line(audit(p).rows));assert.deepEqual(after,line(audit(project).rows));
  assert.deepEqual([before.edge,after.edge,before.gap,after.gap],[5,17,26,14]);
  assert.deepEqual([after.y,after.margin,after.gapMargin,after.status],[229.25,7,4,'ok']);
  assert.deepEqual(review.issues,[]);
  assert.equal(review.geometry.landing.summary.ok,30);
  assert.equal(review.geometry.landing.summary.minMargin,7);
  assert.equal(line(review.geometry.landing.rows,'B04A').gap,14);
  rule(project).minEdge=999;project.asic.leads[0].x=0;line(project.oa.wires).dy=0;
  assert.deepEqual(p,original);
  assert.deepEqual(fitLanding(p,'B04B').project,expected);
});

test('落点候选 · 同脚球间距限制挡住对称点和中心后，允许边界仍须通过完整复核',()=>{
  const p=sample();rule(p).minGap=20;
  const {method,after,review,project}=fitLanding(p,'B04B');
  assert.equal(method,'移至允许边界');assert.equal(line(project.oa.wires).dy,30);
  assert.deepEqual([after.margin,after.gap,after.gapMargin],[0,21,1]);assert.deepEqual(review.issues,[]);
  const impossible=sample();rule(impossible).minGap=22;
  const original=structuredClone(impossible);
  assert.throws(()=>fitLanding(impossible,'B04B'),/未找到/);assert.deepEqual(impossible,original);
});

test('落点候选 · 单线采用区域中心，其他脚已存在的问题仍保留且不会掩盖',()=>{
  const p=sample();line(p.oa.wires,'B01').dy=35;
  const {method,after,review}=fitLanding(p,'B01');
  assert.equal(method,'区域中心');assert.equal(after.y,after.cy);assert.equal(after.x,after.cx);
  assert.equal(after.status,'ok');assert.equal(review.geometry.landing.summary.errors,1);
  assert.deepEqual(review.issues.map(i=>i.wires),[['B04B']]);
  assert.equal(line(p.oa.wires,'B01').dy,35);
});

test('落点候选 · 拒绝无效线号、缺参数、不可容纳的区域、未启用规则和无冲突线',()=>{
  const p=sample();
  for(const id of ['','B99','4','B04A','b04b',null])assert.throws(()=>fitLanding(p,id));
  assert.throws(()=>fitLanding(sample('missing'),'B04B'),/完整/);
  assert.throws(()=>fitLanding(multiExample(...source),'B04B'),/线号|规则/);
  for(const k of ['dx','dy','width','height','diameter','minEdge','minGap']){
    const q=sample();rule(q)[k]=null;
    assert.throws(()=>fitLanding(q,'B04B'),/完整/);
  }
  const q=sample();rule(q).height=50;
  assert.throws(()=>fitLanding(q,'B04B'),/无法容纳/);
  assert.throws(()=>fitLanding(fitLanding(p,'B04B').project,'B04B'),/没有可调整/);
});

test('落点导出 · 23 个文件可回读，报告、两份明细及每脚 SVG 一致标识违规与修复结果',()=>{
  const input=sample();
  for(const p of [input,fitLanding(input,'B04B').project]){
    const files=artifacts(p),report=JSON.parse(files['report.json']);
    assert.equal(Object.keys(files).length,23);
    assert.deepEqual(normalizeProject(JSON.parse(files['project.json'])),p);
    assert.deepEqual(parseLandingCSV(files['landing.csv']),p.landing);
    const {rules,units,rows,summary}=report.landing;
    assert.equal(units,'µm');assert.deepEqual(rules,p.landing);
    assert.deepEqual({rows,summary},audit(p));
    const data=table(files['landing-check.csv']),bonding=table(files['bonding.csv']);
    assert.equal(data.length,30);assert.equal(new Set(data.map(q=>q.wire)).size,30);
    for(const r of rows){
      const q=line(data,r.wire),b=line(bonding,r.wire);
      assert.equal(q.wire,b.wire);assert.equal(q.pin,b.pin);assert.equal(q.pad,b.pad);
      assert.equal(q.x,b.leadX_um);assert.equal(q.y,b.leadY_um);
      assert.equal(q.codes,b.issueCodes);assert.equal(q.status,r.status);
      for(const [k,v] of Object.entries(q))assert.equal(v,Array.isArray(r[k])?r[k].join('|'):String(r[k]??''),r.wire+' '+k);
    }
    const svg=files['landing.svg'];
    assert.equal((svg.match(/class="landDrawing"/g)||[]).length,26);
    assert.ok(!/NaN|Infinity|undefined|data-a=/.test(svg));
    assert.match(svg,/脚 4\s+·\s+B04[AB]/);
    assert.match(svg,summary.errors?/边缘净距 5\s+·\s+边缘余量 -5/:/边缘净距 17\s+·\s+边缘余量 7/);
    const detail=landingDrawing(rows.filter(r=>r.pin==='4'),line(rows),true);
    assert.match(detail,/data-id="B04A"/);assert.match(detail,/data-id="B04B"/);
  }
});

test('候选前后按线号跨副本高亮，球间冲突用两个圆的边界标注',()=>{
  const p=sample(),group=audit(p).rows.filter(r=>r.pin==='4');
  const cloned=structuredClone(line(group));
  const svg=landingDrawing(group,cloned);
  assert.doesNotMatch(svg,/球心坐标待定/);assert.match(svg,/>B04B<\/text>/);
  line(p.oa.wires).dy=12;
  const r=audit(p),data=r.rows.filter(t=>t.pin==='4');
  assert.match(landingDrawing(data,line(data)),/球距 3</);
  assert.deepEqual([r.summary.measuredPairs,r.summary.ruledPairs,r.summary.unknownPairs],[435,435,0]);
  rule(p).minGap=null;
  const s=audit(p).summary;
  assert.deepEqual([s.pairs,s.measuredPairs,s.ruledPairs,s.unknownPairs],[435,435,378,57]);
});

test('缺规则样例 · 4 号脚双线均待定且不虚构落点余量，旧工程仍导出 20 项',()=>{
  const p=sample('missing'),files=artifacts(p),report=JSON.parse(files['report.json']);
  assert.equal(report.landing.rules.length,25);
  const {pairs,measuredPairs,ruledPairs,unknownPairs}=report.landing.summary;
  assert.deepEqual([pairs,measuredPairs,ruledPairs,unknownPairs],[435,378,378,57]);
  assert.deepEqual(report.issues.map(i=>i.code),['LAND_RULE_MISSING','LAND_RULE_MISSING']);
  assert.deepEqual(report.issues.flatMap(i=>i.wires).sort(),['B04A','B04B']);
  assert.equal(report.landing.summary.unknowns,2);assert.equal(report.landing.summary.ok,28);
  assert.equal(report.bonding.summary.complete,30);
  for(const id of ['B04A','B04B']){
    const r=line(report.landing.rows,id),q=line(table(files['landing-check.csv']),id);
    assert.equal(r.status,'unknown');assert.equal(q.status,'unknown');
    for(const k of ['cx','cy','diameter','edge','margin','gap','minGap']){
      assert.equal(r[k],null);assert.equal(q[k],'');
    }
  }
  assert.match(files['landing.svg'],/暂时无法绘制可用区域/);
  const old=artifacts(multiExample(...source));
  assert.equal(Object.keys(old).length,20);
  assert.deepEqual(Object.keys(files).filter(k=>!(k in old)).sort(),['landing-check.csv','landing.csv','landing.svg']);
  assert.ok(!Object.hasOwn(JSON.parse(old['report.json']),'landing'));
  assert.ok(!Object.hasOwn(JSON.parse(old['project.json']),'landing'));
});

function workspace(t){
  const root=realpathSync(tmpdir()),dir=mkdtempSync(join(root,'pinplan-landing-integration-'));
  t.after(()=>{assert.equal(realpathSync(dir),dir);assert.equal(dirname(dir),root);rmSync(dir,{recursive:true,force:true})});
  const put=(name,data)=>writeFileSync(join(dir,name),data);
  const run=(status,...args)=>{
    const ret=spawnSync(process.execPath,[join(cwd,'cli.mjs'),...args],{cwd:dir,encoding:'utf8',timeout:15000});
    assert.ifError(ret.error);assert.equal(ret.status,status,ret.stderr+ret.stdout);return ret;
  };
  function verify(folder,p){
    const files=artifacts(p),target=join(dir,folder);
    assert.equal(Object.keys(files).length,23);
    assert.deepEqual(readdirSync(target).sort(),Object.keys(files).sort());
    for(const [name,text] of Object.entries(files))
      assert.ok(readFileSync(join(target,name),'utf8')===text,folder+'/'+name+' 与直接计算不一致');
  }
  return {dir,put,run,verify};
}

test('落点命令行 · 完整工程和 0.6 工程附加规则产生相同 23 项输出，单线调整可重读',t=>{
  const {put,run,verify}=workspace(t),p=sample(),{landing,...base}=p;
  put('new.json',JSON.stringify(p));put('old.json',JSON.stringify(base));put('landing.csv',landingCSV(landing));
  const supplied=['--project','old.json','--landing','landing.csv'];
  run(2,'--project','new.json','--out','embedded');verify('embedded',p);
  run(2,...supplied,'--out','imported');verify('imported',p);
  const next=fitLanding(p,'B04B').project;
  const fixed=run(0,...supplied,'--fit-landing','B04B','--out','fixed');
  assert.match(fixed.stdout,/已调整封装落点 · B04B/);verify('fixed',next);
  run(0,'--project','fixed/project.json','--out','again');verify('again',next);
});

test('落点命令行 · 缺少 4 号脚定义时退出 3，明确拒绝无规则候选且不写目录',t=>{
  const {dir,put,run,verify}=workspace(t),p=sample('missing');
  put('missing.json',JSON.stringify(p));
  const args=['--project','missing.json'];
  const pending=run(3,...args,'--out','review');verify('review',p);
  assert.match(pending.stdout,/封装落点 · 通过 28\/30 · 冲突 0 · 待定 2/);
  assert.match(run(1,...args,'--fit-landing','B04B','--out','blocked').stderr,/完整/);
  assert.ok(!readdirSync(dir).includes('blocked'));
});
