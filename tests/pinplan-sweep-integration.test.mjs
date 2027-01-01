import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, realpathSync, rmSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { sweepExample } from '../tools/pinplan/examples.mjs';
import { normalizeProject } from '../tools/pinplan/inputs.mjs';
import { normalizeWireSweep,parseSweepCSV,sweepCSV } from '../tools/pinplan/sweep-input.mjs';
import { parseSpacingCSV,spacingCSV } from '../tools/pinplan/spacing-input.mjs';
import { inspectSpacing,sweepPair } from '../tools/pinplan/spacing-check.mjs';
import { sweepForFile,sweepCheckCSV,sweepPairsCSV } from '../tools/pinplan/sweep-output.mjs';
import { assessProject } from '../tools/pinplan/checks.mjs';
import { artifacts } from '../tools/pinplan/outputs.mjs';

const dir=fileURLToPath(new URL('../tools/pinplan/',import.meta.url));
const source=['bridge-multi.tsv','openings.csv'].map(f=>readFileSync(join(dir,'examples',f),'utf8'));
const sample=mode=>sweepExample(...source,mode);
const wire=(rows,id='B17A')=>rows.find(r=>r.wire===id);
const reportOf=files=>JSON.parse(files['report.json']);
const target=s=>s.pairs.find(p=>p.wireA==='B17A'&&p.wireB==='B17B');
const header='wire,maxSweep,source';
const row={wire:'B17a',maxSweep:2.5,source:'规范 A, "测试"  Rev 2'};
const empty={wire:row.wire,maxSweep:null,source:''};
const close=(a,b)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<1e-9,a+' ≠ '+b);
const fmt=v=>v==null?'—':String(+v.toFixed(4));
const fields=obj=>Object.fromEntries(Object.entries(obj).map(([k,v])=>[k,Array.isArray(v)?v.join('|'):String(v??'')]));
function records(csv){
  const [head,...lines]=csv.trimEnd().split(/\r?\n/),cols=head.split(',');
  assert.equal(new Set(cols).size,cols.length);
  return lines.map(line=>{
    const matches=[...(','+line).matchAll(/,(?:"((?:[^"]|"")*)"|([^",]*))(?=,|$)/g)];
    assert.equal(matches.map(m=>m[0]).join(''),','+line);
    assert.equal(matches.length,cols.length);
    return Object.fromEntries(matches.map(([,quoted,plain],i)=>[cols[i],plain??quoted.replaceAll('""','"')]));
  });
}

test('线扫输入 · 需要逐线线距，旧工程仍导出 40 项，空表单独启用且全部待定',()=>{
  const {wireSweep,...legacy}=sample(),{wireSpacing,...prior}=legacy;
  for(const rules of [[],wireSweep])assert.throws(()=>normalizeProject({...prior,wireSweep:rules}),/wireSpacing/);
  assert.throws(()=>normalizeProject({...legacy,wireSweep:null}),/数组/);
  const old=artifacts(legacy);
  assert.equal(Object.keys(old).length,40);
  assert.ok(!Object.hasOwn(reportOf(old),'sweep'));
  assert.ok(!Object.hasOwn(JSON.parse(old['project.json']),'wireSweep'));
  const emptyTable=reportOf(artifacts({...legacy,wireSweep:[]})).sweep;
  assert.deepEqual(emptyTable.rules,[]);
  assert.deepEqual([emptyTable.summary.unknowns,emptyTable.summary.unknownPairs],[30,435]);
});

test('线扫输入 · CSV 和 TSV 可回读中文表头、大小写不同的线号、带引号的来源和数值 0，空值保留',()=>{
  assert.deepEqual(normalizeWireSweep([{wire:row.wire}]),[empty]);
  assert.deepEqual(parseSweepCSV('wire\nB17a'),[empty]);
  assert.equal(sweepCSV([empty]),header+'\r\nB17a,,\r\n');
  assert.deepEqual(parseSweepCSV(header+'\nB17a,0,'),[{...empty,maxSweep:0}]);
  assert.deepEqual(parseSweepCSV('\uFEFF来源\t最大横向线扫量（μm）\t线号\n"规范 A, ""测试""  Rev 2"\t2.5µm\tB17a'),[row]);
  assert.equal(sweepCSV([row]),header+'\r\nB17a,2.5,"规范 A, ""测试""  Rev 2"\r\n');
  const rows=[row,{...row,wire:'B17A',maxSweep:1e-9},{...row,wire:'线1/A',maxSweep:1e7}];
  assert.deepEqual(parseSweepCSV(sweepCSV(rows)),rows);
  assert.throws(()=>parseSpacingCSV(sweepCSV(rows)),/未知列/);
  assert.throws(()=>parseSweepCSV(spacingCSV(sample().wireSpacing)),/列数|未知列/);
  for(const name of ['直径','最大线径','minGap','diePosition','landPosition'])
    assert.throws(()=>parseSweepCSV('线号,'+name+'\nB17A,2'),/未知列/);
});

test('线扫输入 · 拒绝负值、超额、重复线号、非法字段和可被解释为公式的来源',()=>{
  for(const v of [false,{},[],NaN,Infinity,-1,'1e-999','1e999','+1+2','1nm','1mm','1_000',10000001])
    assert.throws(()=>normalizeWireSweep([{...row,maxSweep:v}]),/maxSweep/);
  for(const s of ['=2+2','  +9','＠A','-3','＝1','A\r\nB','\u200B=1','来源\tA','A'.repeat(129),{},3])
    assert.throws(()=>sweepCSV([{...row,source:s}]),/source/);
  for(const v of [3,null,' B1','B1 ','A X','\u200DB1','@A','1,2','W'.repeat(129)])
    assert.throws(()=>normalizeWireSweep([{wire:v}]),/wire/);
  for(const v of [null,{},'A',new Array(1),[{}],[null],[{...row,pin:'1'}],[Object.create(row)]])
    assert.throws(()=>normalizeWireSweep(v));
  for(const s of ['','source','wire,线号','wire,max_sweep,最大线扫量','wire\nB1,2','wire,source\nB1,"＝1"',
    'wire\n"W','wire,source\nW,"2"0','wire,source\nW,"A\nB"','wire\nW\0','wire\n�','wire\nW\uFEFF1'])
    assert.throws(()=>parseSweepCSV(s),s);
  assert.throws(()=>parseSweepCSV('\n线号\nB17A\n\nB17A'),/第 5 行.*第 3 行.*重复/);
  const many=Array.from({length:4096},(_,i)=>({...row,wire:'W'+i}));
  assert.deepEqual(parseSweepCSV(sweepCSV(many)),many);
  assert.throws(()=>sweepCSV([...many,row]),/4096/);
  assert.throws(()=>parseSweepCSV('线'.repeat(Math.ceil(4*1024*1024/3))),/4 MiB/);
});

test('线扫导出 · 三组示例均可重建 44 项，逐线和逐对 CSV 与 JSON 一一对应，既有线距结果不变',()=>{
  for(const mode of ['edge','ok','missing']){
    const p=sample(mode),{wireSweep,...legacy}=p;
    wire(wireSweep,'B01').source=row.source;
    wireSweep.reverse();
    const original=structuredClone(p),files=artifacts(p),old=artifacts(legacy),report=reportOf(files);
    assert.equal(Object.keys(files).length,44);
    assert.deepEqual(Object.keys(files).filter(k=>!(k in old)).sort(),
      ['sweep-check.csv','sweep-pairs.csv','sweep.svg','wire-sweep.csv']);
    const restored=normalizeProject(JSON.parse(files['project.json']));
    assert.deepEqual(restored,original);
    assert.deepEqual(artifacts(restored),files);
    assert.deepEqual(parseSweepCSV(files['wire-sweep.csv']),wireSweep);
    assert.equal(report.tool,'PinPlan 2.7.0');
    assert.match(report.spacing.scope,/sweep/);
    const {units,rules,scope,...s}=report.sweep;
    assert.equal(units,'µm');assert.match(scope,/二维净距下界/);assert.match(scope,/三维/);
    assert.deepEqual(rules,wireSweep);
    const review=assessProject(p);
    assert.deepEqual(report.issues,review.issues);
    assert.deepEqual(s,sweepForFile(review.geometry.sweep));
    const rows=records(files['sweep-check.csv']),pairs=records(files['sweep-pairs.csv']);
    assert.equal(rows.length,30);
    assert.equal(new Set(rows.map(r=>r.wire)).size,30);
    assert.equal(pairs.length,435);
    let k=0;
    for(const [i,r] of s.rows.entries()){
      assert.equal(r.wire,report.bonding.wires[i].wire);
      assert.deepEqual(rows[i],fields(r));
      for(const other of s.rows.slice(i+1)){
        const {nx,ny,...pair}=s.pairs[k];
        assert.deepEqual([pair.wireA,pair.wireB],[r.wire,other.wire]);
        assert.deepEqual(pairs[k],fields(pair));
        const prior=report.spacing.pairs[k++];
        assert.deepEqual([pair.baseDistance,pair.baseGap,pair.required],[prior.distance,prior.gap,prior.required]);
      }
    }
    for(const key of ['spacing-check.csv','spacing-pairs.csv','wire-spacing.csv','spacing.svg','projection-check.csv','wires.csv'])
      assert.equal(files[key],old[key],key);
    assert.deepEqual(original,p);
  }
});

test('线扫示例 · 计入位置公差和两线最大横向偏移，B17A/B17B 产生一对新风险',()=>{
  const files=artifacts(sample()),report=reportOf(files),{rows,pairs,summary:s}=report.sweep;
  assert.deepEqual([report.spacing.summary.ok,report.projection.summary.ok,report.tolerance.summary.ok],[30,30,30]);
  assert.deepEqual([s.total,s.ok,s.errors,s.unknowns,s.pairs,s.checkedPairs,s.omittedPairs],[30,28,2,0,435,435,0]);
  assert.deepEqual([s.failedPairs,s.newFailures],[1,1]);
  assert.deepEqual(report.issues.map(i=>[i.code,i.wires]),[['SWEEP_GAP',['B17A','B17B']]]);
  const pair=target(report.sweep);
  assert.deepEqual(pairs.filter(r=>r.newRisk),[pair]);
  // The parallel lines differ by 46 µm in Y. Deduct both position radii,
  // both sweep bounds and both wire radii, each exactly once.
  const projected=46*740/Math.hypot(740,729.75);
  close(pair.baseDistance,projected-1);close(pair.distance,projected-5);
  close(pair.baseGap,projected-21);close(pair.gap,projected-25);
  close(pair.margin,projected-33);
  assert.deepEqual([pair.totalSweep,pair.required,pair.status],[4,8,'error']);
  for(const [id,peer] of [['B17A','B17B'],['B17B','B17A']]){
    const r=wire(rows,id);
    assert.deepEqual([r.nearest,r.peer,r.violations,r.maxSweep,r.required,r.status],[peer,peer,1,2,8,'error']);
    assert.deepEqual([r.gap,r.worstGap,r.margin],[pair.gap,pair.gap,pair.margin]);
    assert.equal(wire(records(files['bonding.csv']),id).issueCodes,'SWEEP_GAP');
  }
});

test('线扫缺值 · 仅 B17A 待定，相关 29 对保留原始净距，线扫后距离和余量均为空',()=>{
  const files=artifacts(sample('missing')),s=reportOf(files).sweep;
  assert.deepEqual([s.summary.ok,s.summary.errors,s.summary.unknowns,s.summary.checkedPairs,s.summary.unknownPairs],[29,0,1,406,29]);
  const a=wire(s.rows),q=wire(records(files['sweep-check.csv']));
  assert.deepEqual([a.status,a.maxSweep,a.nearest,a.peer,a.margin],['unknown',null,'','',null]);
  assert.deepEqual([q.maxSweep,q.baseGap,q.gap,q.worstGap,q.margin],['','','','','']);
  const pending=records(files['sweep-pairs.csv']).filter(r=>r.status==='unknown');
  assert.equal(pending.length,29);
  for(const pair of pending){
    assert.ok([pair.wireA,pair.wireB].includes('B17A'));
    assert.ok(+pair.baseDistance>0&&+pair.baseGap>0);
    assert.deepEqual([pair.totalSweep,pair.distance,pair.gap,pair.margin,pair.newRisk],['','','','','false']);
  }
});

test('线扫导出 · 仅稳定化派生距离和法向量，完整保留输入精度、阈值及判定',()=>{
  const p=sample(),rule=wire(p.wireSweep);
  rule.maxSweep=2.1234567890123;wire(p.wireSpacing).minGap=8.3234567890123;
  const g=assessProject(p).geometry.sweep,copy=structuredClone(g),report=reportOf(artifacts(p)).sweep;
  const raw=target(g),out=target(report);
  assert.equal(wire(report.rows).maxSweep,rule.maxSweep);
  assert.equal(out.required,wire(p.wireSpacing).minGap);
  assert.deepEqual([out.status,out.newRisk],[raw.status,raw.newRisk]);
  for(const key of ['baseDistance','totalSweep','distance','baseGap','gap','margin'])assert.equal(out[key],Number(raw[key].toFixed(10)));
  for(const key of ['nx','ny'])assert.equal(out[key],Number(raw[key].toFixed(12)));
  sweepCheckCSV(g);sweepPairsCSV(g);sweepForFile(g);
  assert.deepEqual(g,copy);
});

test('线扫导出 · 超过 8192 对后仍统计并能复查尾部风险',()=>{
  const wires=Array.from({length:130},(_,i)=>{
    const y=i===129?128*40+16:i*40;
    return {wire:'W'+i,pad:'P'+i,pin:String(i),x1:0,x2:100,y1:y,y2:y,length:100};
  });
  const wireSpacing=wires.map(({wire})=>({wire,diameter:10,minGap:4,source:''}));
  const wireSweep=wires.map(({wire},i)=>({wire,maxSweep:i>=128?2:0,source:''}));
  const g={wires,projection:{rows:wires.map(({wire})=>({wire,diePosition:0,landPosition:0}))}};
  g.spacing=inspectSpacing({wireSpacing,wireSweep},g,{eps:1e-7,emit:()=>{},pairRoom:()=>true,show:String});
  const s=sweepForFile(g.sweep),pairs=records(sweepPairsCSV(g.sweep));
  assert.deepEqual([s.summary.pairs,s.summary.checkedPairs,s.summary.failedPairs,s.summary.newFailures,s.summary.omittedPairs],[8385,8385,1,1,193]);
  assert.equal(s.pairs.length,8192);assert.equal(pairs.length,8192);
  assert.ok(pairs.every(q=>q.status==='ok'));
  assert.deepEqual([s.rows[129].peer,s.rows[129].margin,s.summary.minMargin],['W128',-2,-2]);
  const last=sweepPair(g,'W128','W129');
  assert.deepEqual([last.status,last.newRisk,last.baseGap,last.gap],['error',true,6,2]);
});

test('线扫 SVG · 每线展示同一对照线和四项净距数值，缺值时保留同脚线与待定标记',()=>{
  for(const mode of ['edge','ok','missing']){
    const files=artifacts(sample(mode)),s=reportOf(files).sweep,svg=files['sweep.svg'];
    assert.doesNotMatch(svg,/undefined|NaN|Infinity|<script/);
    const cards=svg.split('<g transform=').slice(1);
    assert.equal(cards.length,30);
    assert.equal(svg.match(/class="sweepDrawing"/g)?.length,30);
    for(const [i,r] of s.rows.entries()){
      const card=cards[i],peer=r.peer||'B17B';
      assert.ok(card.includes(r.wire+'  /  '+peer));
      assert.ok(card.includes('>'+({ok:'通过',error:'风险',unknown:'待定'})[r.status]+'<'));
      const q=s.pairs.find(t=>t.wireA===r.wire&&t.wireB===peer||t.wireB===r.wire&&t.wireA===peer);
      assert.ok(card.includes('线扫前 '+fmt(q.baseGap)+'     下界 '+fmt(q.gap)+'     要求 '+fmt(q.required)+'     余量 '+fmt(q.margin)+' µm'));
      assert.ok(card.includes('两线合计 '+fmt(q.totalSweep)+' µm'));
      if(r.status==='unknown')assert.match(card,/资料待补充/);
    }
  }
});

function fixture(t){
  const root=realpathSync(tmpdir()),work=mkdtempSync(join(root,'pinplan-sweep-'));
  t.after(()=>{
    assert.equal(realpathSync(work),work);assert.equal(dirname(work),root);
    rmSync(work,{recursive:true,force:true});
  });
  const put=(name,data)=>writeFileSync(join(work,name),data);
  const read=name=>readFileSync(join(work,name),'utf8');
  const run=(expected,...args)=>{
    const ret=spawnSync(process.execPath,[join(dir,'cli.mjs'),...args],{cwd:work,encoding:'utf8',timeout:30000});
    assert.ifError(ret.error);assert.equal(ret.status,expected,ret.stderr+ret.stdout);return ret;
  };
  return {run,put,read,work};
}

test('线扫 CLI · 缺少线距、非法输入、错误线号、重复或互斥参数均不写出目录',t=>{
  const {run,put,work}=fixture(t),help=run(0,'--help').stdout;
  assert.match(help,/--wire-sweep/);assert.match(help,/--fit-sweep/);
  const {wireSweep,...legacy}=sample(),{wireSpacing,...prior}=legacy;
  put('prior.json',JSON.stringify(prior));put('legacy.json',JSON.stringify(legacy));
  put('rules.csv',sweepCSV(wireSweep));
  put('bad.csv',Buffer.from([0xc3,0x28]));put('negative.csv','wire,maxSweep\nB17A,-1');
  const before=readdirSync(work);
  const check=(...args)=>run(1,'--project','legacy.json','--out','blocked',...args).stderr;
  assert.match(run(1,'--project','prior.json','--wire-sweep','rules.csv','--out','blocked').stderr,/--wire-spacing/);
  assert.match(check('--wire-sweep','bad.csv'),/UTF-8/);
  assert.match(check('--wire-sweep','negative.csv'),/maxSweep/);
  assert.match(check('--wire-sweep','rules.csv','--wire-sweep','rules.csv'),/重复/);
  assert.match(check('--fit-sweep','B17A'),/--wire-sweep/);
  assert.match(check('--wire-sweep','rules.csv','--fit-sweep','b17a'),/线号/);
  for(const other of ['--fit-landing','--fit-dual','--fit-tolerance','--fit-projection','--fit-spacing'])
    assert.match(check('--fit-sweep','B17A',other,'B17A'),/不能同时/);
  assert.deepEqual(readdirSync(work),before);
});

test('线扫 CLI · 同时加载线距和线扫，44 项导出可复查，调整和独立替换保留输入',t=>{
  const {put,read,run}=fixture(t),p=sample('edge'),{projection,wireSpacing,wireSweep,...prior}=p;
  const original=JSON.stringify(prior),csv='\uFEFF'+sweepCSV(wireSweep);
  put('prior.json',original);put('线径.csv',spacingCSV(wireSpacing));put('线扫 A.csv',csv);
  const args=['--project','prior.json','--projection','--wire-spacing','线径.csv'];
  assert.doesNotMatch(run(0,...args).stdout,/线扫联检/);
  const conflict=run(2,...args,'--wire-sweep','线扫 A.csv','--out','edge').stdout;
  assert.match(conflict,/线扫联检 · 通过 28\/30 · 风险 2 · 待定 0 · 线对覆盖 435\/435 对 · 风险线对 1 对 · 新增风险 1 对 · 净距下界 7\.752957/);
  for(const [name,data] of Object.entries(artifacts(p)))assert.ok(read('edge/'+name)===data,name);
  const fixed=run(0,'--project','edge/project.json','--fit-sweep','B17A','--out','fixed').stdout;
  assert.match(fixed,/已调整线扫落点 · B17A/);
  assert.match(fixed,/线扫联检 · 通过 30\/30 · 风险 0 · 待定 0 · 线对覆盖 435\/435 对/);
  assert.deepEqual(JSON.parse(read('fixed/project.json')),sample('ok'));
  assert.equal(read('fixed/wire-sweep.csv'),read('edge/wire-sweep.csv'));
  const missing=sample('missing').wireSweep;
  put('missing.csv',sweepCSV(missing));
  const partial=run(3,'--project','fixed/project.json','--wire-sweep','missing.csv','--out','partial').stdout;
  assert.match(partial,/线扫联检 · 通过 29\/30 · 风险 0 · 待定 1 · 线对覆盖 406\/435 对/);
  assert.deepEqual(JSON.parse(read('partial/project.json')),{...sample('ok'),wireSweep:missing});
  assert.equal(read('prior.json'),original);assert.equal(read('线扫 A.csv'),csv);
});
