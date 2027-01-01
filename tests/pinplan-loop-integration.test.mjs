import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, realpathSync, rmSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { loopExample } from '../tools/pinplan/examples.mjs';
import { normalizeProject } from '../tools/pinplan/inputs.mjs';
import { normalizeWireLoops,parseLoopCSV,loopCSV } from '../tools/pinplan/loop-input.mjs';
import { spacingCSV } from '../tools/pinplan/spacing-input.mjs';
import { parseSweepCSV,sweepCSV } from '../tools/pinplan/sweep-input.mjs';
import { inspectLoops,loopPair } from '../tools/pinplan/loop-check.mjs';
import { loopForFile,loopCheckCSV,loopPairsCSV } from '../tools/pinplan/loop-output.mjs';
import { assessProject } from '../tools/pinplan/checks.mjs';
import { artifacts } from '../tools/pinplan/outputs.mjs';

const dir=fileURLToPath(new URL('../tools/pinplan/',import.meta.url));
const source=['bridge-multi.tsv','openings.csv'].map(f=>readFileSync(join(dir,'examples',f),'utf8'));
const sample=mode=>loopExample(...source,mode);
const wire=(rows,id='B17A')=>rows.find(r=>r.wire===id);
const reportOf=files=>JSON.parse(files['report.json']);
const target=s=>s.pairs.find(p=>p.wireA==='B17A'&&p.wireB==='B17B');
const header='wire,dieZ,landZ,minHeight,maxHeight,points,source';
const row={wire:'B17a',dieZ:-80,landZ:0,minHeight:0,maxHeight:180,
  points:[[1280,-1062.125,280],[1450,-1160,170]],source:'线弧 A, "测试"  Rev 2'};
const empty={wire:row.wire,dieZ:null,landZ:null,minHeight:null,maxHeight:null,points:null,source:''};
const close=(a,b)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<1e-8,a+' ≠ '+b);
const fmt=v=>v==null?'—':String(+v.toFixed(4));
const distance=(p,q)=>Math.hypot(...p.map((x,i)=>x-q[i]));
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


test('三维线弧 · 依赖线距，独立于线扫，旧版工程仍导出 40 或 44 项',()=>{
  const {wireLoops,...legacy}=sample(),{wireSweep,...base}=legacy,{wireSpacing,...prior}=base;
  for(const rules of [[],wireLoops])assert.throws(()=>normalizeProject({...prior,wireLoops:rules}),/wireSpacing/);
  assert.throws(()=>normalizeProject({...base,wireLoops:null}),/数组/);
  for(const [p,n] of [[base,40],[legacy,44]]){
    const files=artifacts(p);
    assert.equal(Object.keys(files).length,n);
    assert.ok(!Object.hasOwn(reportOf(files),'loops'));
    assert.ok(!Object.hasOwn(JSON.parse(files['project.json']),'wireLoops'));
    const next=artifacts({...p,wireLoops});
    assert.equal(Object.keys(next).length,n+4);
    assert.deepEqual(Object.keys(next).filter(k=>!(k in files)).sort(),
      ['loop-check.csv','loop-pairs.csv','loops.svg','wire-loops.csv']);
  }
  assert.deepEqual(reportOf(artifacts({...base,wireLoops})).loops,reportOf(artifacts(sample())).loops);
  const missing=reportOf(artifacts({...base,wireLoops:[]})).loops;
  assert.deepEqual([missing.summary.unknowns,missing.summary.unknownPairs],[30,435]);
});

test('线弧输入 · 空白不补零，支持负 Z、中文表头、UTF-8 BOM、TSV 及 CSV 引号',()=>{
  assert.deepEqual(normalizeWireLoops([{wire:row.wire}]),[empty]);
  assert.deepEqual(parseLoopCSV('wire\nB17a'),[empty]);
  assert.equal(loopCSV([empty]),header+'\r\nB17a,,,,,,\r\n');
  assert.deepEqual(parseLoopCSV('wire,points\nB17a,  '),[empty]);
  assert.deepEqual(parseLoopCSV('\uFEFF来源\t控制点（μm）\t线号\t裸片端 Z\t封装端 Z\t弧高上限\t弧高下限\n'+
    '"线弧 A, ""测试""  Rev 2"\t1280  -1062.125 280 | 1450 -1160 170\tB17a\t-80µm\t0\t180\t0'),[row]);
  assert.equal(loopCSV([row]),header+'\r\nB17a,-80,0,0,180,1280 -1062.125 280|1450 -1160 170,"线弧 A, ""测试""  Rev 2"\r\n');
  const points=Array.from({length:16},(_,i)=>[-1e7+i,1e-8*i,1e7-i]);
  const rows=[row,{...row,wire:'B17A',landZ:-1e7,dieZ:1e7,points},{...row,wire:'线1/A',points:[[0,0,-1]]}];
  const saved=structuredClone(rows);
  assert.deepEqual(parseLoopCSV(loopCSV(rows)),rows);
  normalizeWireLoops(rows)[1].points[0][0]=42;
  assert.deepEqual(rows,saved);
  assert.throws(()=>parseSweepCSV(loopCSV(rows)),/未知列|列数/);
  assert.throws(()=>parseLoopCSV(sweepCSV(sample().wireSweep)),/未知列/);
});

test('线弧输入 · 拒绝空数组、错误维数、超过 16 点、数值越界、错误限值、重复线和危险来源',()=>{
  for(const points of [[],[[]],[[0,0]],[[1,2,3,4]],'0 0 0',new Array(1),[new Array(3)],Array(17).fill([1,2,3])])
    assert.throws(()=>normalizeWireLoops([{...row,points}]),/points/);
  for(const x of [null,'',' ',undefined,NaN,Infinity,-10000001,1e8,'1e-999','1e999','1nm','1+3',{},[],false])
    assert.throws(()=>normalizeWireLoops([{...row,points:[[x,1,2]]}]),/points/);
  for(const key of ['dieZ','landZ','minHeight','maxHeight']){
    const bad=[false,{},[],NaN,Infinity,'1e-999','1e999','+1+2','1nm','1mm','1_000',10000001,-10000001];
    if(key.endsWith('Height'))bad.push(-1);
    for(const v of bad)assert.throws(()=>normalizeWireLoops([{...row,[key]:v}]),new RegExp(key));
  }
  assert.throws(()=>normalizeWireLoops([{...row,minHeight:181}]),/minHeight.*maxHeight/);
  assert.deepEqual(normalizeWireLoops([{...empty,minHeight:0,maxHeight:0}])[0].minHeight,0);
  for(const s of ['=2+2','  +9','＠A','-3','＝1','A\r\nB','\u200B=1','来源\tA','A'.repeat(129),{},3])
    assert.throws(()=>loopCSV([{...row,source:s}]),/source/);
  for(const v of [3,null,' B1','B1 ','A X','\u200DB1','@A','1,2','W'.repeat(129)])
    assert.throws(()=>normalizeWireLoops([{wire:v}]),/wire/);
  for(const s of ['','source','wire,线号','wire,min_height,弧高下限','wire\nB1,2','wire,source\nB1,"＝1"',
    'wire\n"W','wire,source\nW,"2"0','wire,source\nW,"A\nB"','wire\nW\0','wire\n�','wire\nW\uFEFF1'])
    assert.throws(()=>parseLoopCSV(s),s);
  for(const points of ['1 2','1 2 3|','|1 2 3','1 2 3||4 5 6','0 0 =5','1 2 3 4','x y z','1 2 \uFEFF3'])
    assert.throws(()=>parseLoopCSV('wire,points\nB17A,'+points));
  assert.throws(()=>parseLoopCSV('\n线号\nB17A\n\nB17A'),/第 5 行.*第 3 行.*重复/);
  const many=Array.from({length:4096},(_,i)=>({...row,wire:'W'+i}));
  assert.deepEqual(parseLoopCSV(loopCSV(many)),many);
  assert.throws(()=>loopCSV([...many,row]),/4096/);
  assert.throws(()=>parseLoopCSV('线'.repeat(Math.ceil(4*1024*1024/3))),/4 MiB/);
});

test('线弧导出 · 三组示例均可重建 48 项，全部 30 行线弧和 435 对最近点与 JSON 对应',()=>{
  for(const mode of ['edge','ok','missing']){
    const p=sample(mode),{wireLoops,...legacy}=p;
    wire(wireLoops,'B01').source=row.source;
    wireLoops.reverse();
    const original=structuredClone(p),files=artifacts(p),old=artifacts(legacy),report=reportOf(files);
    assert.equal(Object.keys(files).length,48);
    const restored=normalizeProject(JSON.parse(files['project.json']));
    assert.deepEqual(restored,original);
    assert.deepEqual(artifacts(restored),files);
    assert.deepEqual(parseLoopCSV(files['wire-loops.csv']),wireLoops);
    assert.equal(report.tool,'PinPlan 2.7.0');
    assert.match(report.spacing.scope,/loops/);
    assert.match(report.projection.scope,/loops/);
    const {units,rules,scope,...s}=report.loops;
    assert.equal(units,'µm');assert.match(scope,/较高端点/);assert.match(scope,/不叠加/);
    assert.deepEqual(rules,wireLoops);
    const review=assessProject(p);
    assert.deepEqual(report.issues,review.issues);
    assert.deepEqual(s,loopForFile(review.geometry.loops));
    const rows=records(files['loop-check.csv']),pairs=records(files['loop-pairs.csv']);
    assert.equal(rows.length,30);
    assert.equal(new Set(rows.map(r=>r.wire)).size,30);
    assert.equal(pairs.length,435);
    let k=0;
    for(const [i,r] of s.rows.entries()){
      assert.equal(r.wire,report.bonding.wires[i].wire);
      assert.deepEqual(rows[i],fields({...r,path:r.path?.map(v=>v.join(' ')).join('|')}));
      if(r.path){
        assert.deepEqual(r.path.slice(1,-1),wire(wireLoops,r.wire).points);
        close(r.length,r.path.slice(1).reduce((sum,v,j)=>sum+distance(r.path[j],v),0));
      }
      for(const other of s.rows.slice(i+1)){
        const q=s.pairs[k];
        assert.deepEqual([q.wireA,q.wireB],[r.wire,other.wire]);
        assert.deepEqual(pairs[k++],fields({...q,pointA:q.pointA?.join(' '),pointB:q.pointB?.join(' ')}));
        if(q.distance==null)continue;
        close(q.distance,distance(q.pointA,q.pointB));
        for(const [path,v,j] of [[r.path,q.pointA,q.segmentA],[other.path,q.pointB,q.segmentB]]){
          assert.ok(Number.isInteger(j)&&j>=1&&j<path.length);
          close(distance(path[j-1],v)+distance(v,path[j]),distance(path[j-1],path[j]));
        }
      }
    }
    for(const key of ['sweep-check.csv','sweep-pairs.csv','wire-sweep.csv','spacing-check.csv','spacing-pairs.csv','projection-check.csv','wires.csv'])
      assert.equal(files[key],old[key],key);
    assert.deepEqual(original,p);
  }
});

test('线弧示例 · 二维检查全部通过，三维最近点位于两线段内部，另有 B17A 弧高超限',()=>{
  const files=artifacts(sample()),report=reportOf(files),{rows,summary:s}=report.loops;
  assert.deepEqual([report.sweep.summary.ok,report.spacing.summary.ok,report.projection.summary.ok],[30,30,30]);
  assert.deepEqual([s.total,s.ok,s.errors,s.unknowns,s.pairs,s.checkedPairs,s.omittedPairs],[30,28,2,0,435,435,0]);
  assert.deepEqual([s.failedPairs,s.heightErrors,s.maxHeight,s.minHeightMargin],[1,1,200,-20]);
  assert.deepEqual(report.issues.map(i=>[i.code,i.wires]),[['LOOP_HEIGHT_HIGH',['B17A']],['LOOP_GAP',['B17A','B17B']]]);
  const q=target(report.loops),a=wire(rows),b=wire(rows,'B17B');
  assert.deepEqual([q.segmentA,q.segmentB,q.required,q.status],[2,1,8,'error']);
  assert.deepEqual([a.peer,b.peer,a.height,a.heightMargin],['B17B','B17A',200,-20]);
  close(q.distance,23.5402448041);close(q.gap,3.5402448041);close(q.margin,-4.4597551959);
  for(const [r,pt] of [[a,q.pointA],[b,q.pointB]]){
    assert.ok(r.path.every(v=>distance(v,pt)>1));
    assert.deepEqual([r.violations,r.gap,r.worstGap,r.margin],[1,q.gap,q.gap,q.margin]);
    assert.equal(wire(records(files['bonding.csv']),r.wire).issueCodes,r.codes.join('|'));
  }
});

test('线弧缺值 · 仅 B17A 待定，涉及它的 29 对不得填入净距、最近点或段号',()=>{
  const files=artifacts(sample('missing')),s=reportOf(files).loops;
  assert.deepEqual([s.summary.ok,s.summary.errors,s.summary.unknowns,s.summary.checkedPairs,s.summary.unknownPairs],[29,0,1,406,29]);
  const a=wire(s.rows),q=wire(records(files['loop-check.csv']));
  assert.deepEqual([a.status,a.path,a.nearest,a.peer,a.margin],['unknown',null,'','',null]);
  assert.deepEqual([q.path,q.height,q.length,q.heightMargin,q.gap,q.worstGap,q.margin],['','','','','','','']);
  const pending=records(files['loop-pairs.csv']).filter(r=>r.status==='unknown');
  assert.equal(pending.length,29);
  for(const pair of pending){
    assert.ok([pair.wireA,pair.wireB].includes('B17A'));
    for(const k of ['pointA','pointB','segmentA','segmentB','distance','gap','margin'])assert.equal(pair[k],'');
  }
});

test('线弧导出 · 仅稳定化派生距离和最近点，完整保留输入精度、阈值及判定',()=>{
  const p=sample(),rule=wire(p.wireLoops);
  rule.points[0][2]=280.1234567890123;rule.minHeight=100.1234567890123;
  wire(p.wireSpacing).minGap=8.3234567890123;
  const g=assessProject(p).geometry.loops,copy=structuredClone(g),report=reportOf(artifacts(p)).loops;
  const raw=target(g),out=target(report);
  assert.deepEqual(wire(report.rows).path[1],rule.points[0]);
  assert.equal(wire(report.rows).minHeight,rule.minHeight);
  assert.equal(out.required,wire(p.wireSpacing).minGap);
  assert.equal(out.status,raw.status);
  for(const k of ['distance','gap','margin'])assert.equal(out[k],Number(raw[k].toFixed(10)));
  for(const k of ['pointA','pointB'])assert.deepEqual(out[k],raw[k].map(x=>Number(x.toFixed(10))));
  loopCheckCSV(g);loopPairsCSV(g);loopForFile(g);
  assert.deepEqual(g,copy);
});

test('线弧导出 · 超过 8192 对后仍统计并复查尾部冲突及最近点',()=>{
  const wires=Array.from({length:130},(_,i)=>{
    const y=i===129?128*40+12:i*40;
    return {wire:'W'+i,pad:'P'+i,pin:String(i),x1:0,x2:100,y1:y,y2:y};
  });
  const wireLoops=wires.map(({wire,y1})=>({wire,dieZ:0,landZ:0,minHeight:0,maxHeight:20,points:[[50,y1,10]],source:''}));
  const g={wires,spacing:{rows:wires.map(({wire})=>({wire,diameter:10,minGap:4}))}};
  g.loops=inspectLoops({wireLoops},g,{eps:1e-7,emit:()=>{},pairRoom:()=>true,show:String});
  const s=loopForFile(g.loops),pairs=records(loopPairsCSV(g.loops));
  assert.deepEqual([s.summary.pairs,s.summary.checkedPairs,s.summary.failedPairs,s.summary.omittedPairs],[8385,8385,1,193]);
  assert.equal(s.pairs.length,8192);assert.equal(pairs.length,8192);
  assert.ok(pairs.every(q=>q.status==='ok'));
  assert.deepEqual([s.rows[129].peer,s.rows[129].margin,s.summary.minMargin],['W128',-2,-2]);
  const last=loopPair(g,'W128','W129');
  assert.deepEqual([last.status,last.distance,last.gap],['error',12,2]);
  close(distance(last.pointA,last.pointB),12);
});

test('线弧 SVG · 逐线显示最紧邻线、弧高及净距余量，缺失路径不画最近点',()=>{
  for(const mode of ['edge','ok','missing']){
    const files=artifacts(sample(mode)),s=reportOf(files).loops,svg=files['loops.svg'];
    assert.doesNotMatch(svg,/undefined|NaN|Infinity|<script/);
    const cards=svg.split('<g transform=').slice(1);
    assert.equal(cards.length,30);
    assert.equal(svg.match(/class="loopDrawing"/g)?.length,30);
    for(const [i,r] of s.rows.entries()){
      const card=cards[i],peer=r.peer||'B17B';
      assert.ok(card.includes(r.wire+'  /  '+peer));
      assert.ok(card.includes('>'+({ok:'通过',error:'冲突',unknown:'待定'})[r.status]+'<'));
      const q=s.pairs.find(t=>t.wireA===r.wire&&t.wireB===peer||t.wireB===r.wire&&t.wireA===peer);
      assert.ok(card.includes('线长 '+fmt(r.length)+'     弧高余量 '+fmt(r.heightMargin)+'     净距要求 '+fmt(q.required)+'     净距余量 '+fmt(q.margin)+' µm'));
      assert.equal(card.includes('class="loopWitness"'),q.distance!==null);
      if(r.status==='unknown')assert.match(card,/部分路径待补充/);
    }
  }
});

function fixture(t){
  const root=realpathSync(tmpdir()),work=mkdtempSync(join(root,'pinplan-loop-'));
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


test('线弧 CLI · 缺少线距、非法输入、错误线号、重复或互斥参数均不写出目录',t=>{
  const {run,put,work}=fixture(t),help=run(0,'--help').stdout;
  assert.match(help,/--wire-loops/);assert.match(help,/--fit-loop/);
  const {wireLoops,...legacy}=sample(),{wireSpacing,wireSweep,...prior}=legacy;
  put('prior.json',JSON.stringify(prior));put('legacy.json',JSON.stringify(legacy));
  put('rules.csv',loopCSV(wireLoops));
  put('bad.csv',Buffer.from([0xc3,0x28]));put('wrong.csv','wire,points\nB17A,0 1');
  const before=readdirSync(work);
  const check=(...args)=>run(1,'--project','legacy.json','--out','blocked',...args).stderr;
  assert.match(run(1,'--project','prior.json','--wire-loops','rules.csv','--out','blocked').stderr,/--wire-spacing/);
  assert.match(check('--wire-loops','bad.csv'),/UTF-8/);
  assert.match(check('--wire-loops','wrong.csv'),/points/);
  assert.match(check('--wire-loops','rules.csv','--wire-loops','rules.csv'),/重复/);
  assert.match(check('--fit-loop','B17A'),/--wire-loops/);
  assert.match(check('--wire-loops','rules.csv','--fit-loop','b17a'),/线号/);
  for(const other of ['--fit-landing','--fit-dual','--fit-tolerance','--fit-projection','--fit-spacing','--fit-sweep'])
    assert.match(check('--fit-loop','B17A',other,'B17A'),/不能同时/);
  assert.deepEqual(readdirSync(work),before);
});

test('线弧 CLI · 可分别启用线距、线扫和线弧，48 项输出可回读，调整与独立替换保留输入',t=>{
  const {put,read,run}=fixture(t),p=sample('edge'),{projection,wireSpacing,wireSweep,wireLoops,...prior}=p;
  const original=JSON.stringify(prior),csv='\uFEFF'+loopCSV(wireLoops);
  put('prior.json',original);put('线径.csv',spacingCSV(wireSpacing));put('线扫.csv',sweepCSV(wireSweep));put('线弧 A.csv',csv);
  const args=['--project','prior.json','--projection','--wire-spacing','线径.csv'];
  assert.doesNotMatch(run(0,...args).stdout,/三维线弧 ·/);
  const independent=run(2,...args,'--wire-loops','线弧 A.csv').stdout;
  assert.match(independent,/三维线弧 · 通过 28\/30/);assert.doesNotMatch(independent,/线扫联检/);
  const conflict=run(2,...args,'--wire-sweep','线扫.csv','--wire-loops','线弧 A.csv','--out','edge').stdout;
  assert.match(conflict,/三维线弧 · 通过 28\/30 · 冲突 2 · 待定 0 · 弧高超限 1 · 线对覆盖 435\/435 对 · 冲突线对 1 对/);
  assert.match(conflict,/最小空间净距 3\.5402448/);
  for(const [name,data] of Object.entries(artifacts(p)))assert.ok(read('edge/'+name)===data,name);
  const fixed=run(0,'--project','edge/project.json','--fit-loop','B17A','--out','fixed').stdout;
  assert.match(fixed,/已调整三维线弧 · B17A/);
  assert.match(fixed,/三维线弧 · 通过 30\/30 · 冲突 0 · 待定 0 · 弧高超限 0 · 线对覆盖 435\/435 对/);
  assert.deepEqual(JSON.parse(read('fixed/project.json')),sample('ok'));
  assert.equal(read('fixed/wire-sweep.csv'),read('edge/wire-sweep.csv'));
  const missing=sample('missing').wireLoops;
  put('missing.csv',loopCSV(missing));
  const partial=run(3,'--project','fixed/project.json','--wire-loops','missing.csv','--out','partial').stdout;
  assert.match(partial,/三维线弧 · 通过 29\/30 · 冲突 0 · 待定 1 · 弧高超限 0 · 线对覆盖 406\/435 对/);
  assert.deepEqual(JSON.parse(read('partial/project.json')),{...sample('ok'),wireLoops:missing});
  assert.equal(read('prior.json'),original);assert.equal(read('线弧 A.csv'),csv);
});
