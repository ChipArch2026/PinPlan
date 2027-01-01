import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, realpathSync, rmSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { assemblyExample } from '../tools/pinplan/examples.mjs';
import { normalizeProject } from '../tools/pinplan/inputs.mjs';
import { normalizeAssembly,parseAssemblyCSV,assemblyCSV } from '../tools/pinplan/assembly-input.mjs';
import { spaceCSV,parseSpaceCSV } from '../tools/pinplan/space-input.mjs';
import { assemblyForFile,assemblyCheckCSV,assemblyDetailsCSV,assemblyPairsCSV } from '../tools/pinplan/assembly-output.mjs';
import { assessProject } from '../tools/pinplan/checks.mjs';
import { artifacts } from '../tools/pinplan/outputs.mjs';

const dir=fileURLToPath(new URL('../tools/pinplan/',import.meta.url));
const source=['bridge-multi.tsv','openings.csv'].map(f=>readFileSync(join(dir,'examples',f),'utf8'));
const sample=mode=>assemblyExample(...source,mode);
const reportOf=files=>JSON.parse(files['report.json']);
const wire=(rows,id='B17B')=>rows.find(r=>r.wire===id);
const target=s=>s.pairs.find(p=>p.wireA==='B17A'&&p.wireB==='B17B');
const detail=(s,id,w='B17B')=>s.details.find(r=>r.wire===w&&r.id===id);
const close=(a,b)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<1e-8,a+' ≠ '+b);
const header='xy,lidZ,loopZ,source';
const blank={xy:null,lidZ:null,loopZ:null,source:''};
const zero={xy:0,lidZ:0,loopZ:0,source:''};
const example={xy:5,lidZ:8,loopZ:.5,source:'规范 A, "测试"  Rev 2'};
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


test('装配公差输入 · 需要封装结构，不启用仍导出 52 项，空对象使全部装配检查待定',()=>{
  const {assembly,...legacy}=sample(),{packageSpace,...prior}=legacy;
  assert.throws(()=>normalizeProject({...prior,assembly}),/packageSpace/);
  assert.throws(()=>normalizeProject({...legacy,assembly:null}),/对象/);
  const old=artifacts(legacy);
  assert.equal(Object.keys(old).length,52);
  assert.ok(!Object.hasOwn(reportOf(old),'assembly'));
  assert.ok(!Object.hasOwn(JSON.parse(old['project.json']),'assembly'));
  const empty=reportOf(artifacts({...legacy,assembly:{}})).assembly;
  assert.deepEqual(empty.rules,blank);
  assert.deepEqual([empty.summary.unknowns,empty.summary.checkedHeights,empty.summary.checked,empty.summary.checkedPairs],[30,0,0,0]);
  assert.deepEqual([empty.summary.minHeightMargin,empty.summary.minMargin,empty.summary.minPairMargin],[null,null,null]);
});

test('装配公差输入 · 工程单行 CSV 和 TSV 可回读中文、BOM、重排字段、单位、带逗号和引号的来源',()=>{
  assert.deepEqual(normalizeAssembly({}),blank);
  assert.deepEqual(parseAssemblyCSV(header+'\n,,,'),blank);
  assert.deepEqual(parseAssemblyCSV('xy,loopZ\n0,'),{...blank,xy:0});
  assert.equal(assemblyCSV(blank),header+'\r\n,,,\r\n');
  assert.equal(assemblyCSV(example),header+'\r\n5,8,0.5,"规范 A, ""测试""  Rev 2"\r\n');
  assert.deepEqual(parseAssemblyCSV('\uFEFF来源\t中间点Z公差（μm）\t结构XY定位公差_um\t盖板高度偏差\n'+
    '"规范 A, ""测试""  Rev 2"\t.5µm\t+5.0\t8 微米'),example);
  assert.deepEqual(normalizeAssembly({xy:'0',lidZ:'-0',loopZ:'0e2'}),zero);
  assert.deepEqual(parseAssemblyCSV(assemblyCSV({xy:1e-7,lidZ:1e7,loopZ:0})),{xy:1e-7,lidZ:1e7,loopZ:0,source:''});
  assert.throws(()=>parseAssemblyCSV(spaceCSV(sample().packageSpace)),/未知列|列数/);
  assert.throws(()=>parseSpaceCSV(assemblyCSV(example)),/未知列/);
});

test('装配公差输入 · 仅允许一个对象或一行资料，拒绝无效公差、标识列、重复列和不安全来源',()=>{
  for(const key of ['xy','lidZ','loopZ']){
    for(const v of [-1,false,{},[],NaN,Infinity,'1e-999','1e999','+1+2','1nm','1mm','1_000',10000001,'1\t0'])
      assert.throws(()=>normalizeAssembly({...example,[key]:v}),new RegExp(key));
  }
  for(const s of ['=2+2','  +9','＠A','-3','＝1','A\r\nB','\u200B=1','来源\tA','A'.repeat(129),{},3])
    assert.throws(()=>assemblyCSV({...example,source:s}),/source/);
  for(const raw of [null,undefined,1,'',false,[],[example],{...example,wire:'B17B'},{...example,id:'K17'},{...example,extra:0}])
    assert.throws(()=>normalizeAssembly(raw));
  for(const text of ['','xy','xy,xy','xy,结构XY','id,xy\nR,2','wire,loopZ\nB,1','xy,lidZ\n5','xy\n1,2',
    'xy,source\n0,"＝1"','xy,source\n1,"A\nB"','xy,source\n1,"A"x','xy\n"\0"','xy\n�','xy\n1\uFEFF2'])
    assert.throws(()=>parseAssemblyCSV(text),text);
  assert.throws(()=>parseAssemblyCSV(header+'\n1,2,3,T\n\n4,5,6,U'),/第 4 行.*1 行/);
  assert.throws(()=>parseAssemblyCSV('线'.repeat(Math.ceil(4*1024*1024/3))),/4 MiB/);
});

test('装配导出 · 三组示例均可重建 56 项，30 根线、120 项结构和 435 对线间净距逐字段对应 JSON',()=>{
  for(const mode of ['edge','ok','missing']){
    const p=sample(mode),{assembly,...legacy}=p;
    p.assembly.source=example.source;
    const saved=structuredClone(p),files=artifacts(p),old=artifacts(legacy),report=reportOf(files);
    assert.equal(Object.keys(files).length,56);
    assert.deepEqual(Object.keys(files).filter(k=>!(k in old)).sort(),
      ['assembly-check.csv','assembly-details.csv','assembly-pairs.csv','assembly.csv']);
    const restored=normalizeProject(JSON.parse(files['project.json']));
    assert.deepEqual(restored,saved);
    assert.deepEqual(artifacts(restored),files);
    assert.deepEqual(parseAssemblyCSV(files['assembly.csv']),assembly);
    assert.equal(report.tool,'PinPlan 2.7.0');
    assert.match(report.loops.scope,/assembly/);assert.match(report.space.scope,/assembly/);
    const {units,scope,...s}=report.assembly;
    assert.equal(units,'µm');assert.match(scope,/保守下界/);assert.match(scope,/风险/);
    assert.deepEqual(s.rules,assembly);
    const review=assessProject(p);
    assert.deepEqual(report.issues,review.issues);
    assert.deepEqual(s,assemblyForFile(review.geometry.assembly));
    const rows=records(files['assembly-check.csv']),details=records(files['assembly-details.csv']),pairs=records(files['assembly-pairs.csv']);
    assert.deepEqual([rows.length,details.length,pairs.length],[30,120,435]);
    let j=0,k=0;
    for(const [i,r] of s.rows.entries()){
      const loop=report.loops.rows[i];
      assert.deepEqual([r.wire,r.height,r.minHeight,r.maxHeight],[loop.wire,loop.height,loop.minHeight,loop.maxHeight]);
      assert.deepEqual(rows[i],fields(r));
      for(const rule of p.packageSpace){
        const d=s.details[j];
        assert.deepEqual([d.wire,d.id,d.kind,d.required,d.nominal],[r.wire,rule.id,rule.kind,rule.minGap,report.space.details[j].gap]);
        assert.deepEqual(details[j++],fields(d));
        if(d.gap!==null)close(d.margin,d.gap-d.required);
      }
      for(const other of s.rows.slice(i+1)){
        const q=s.pairs[k],base=report.loops.pairs[k];
        assert.deepEqual([q.wireA,q.wireB,q.required,q.nominal],[r.wire,other.wire,base.required,base.gap]);
        assert.deepEqual(pairs[k++],fields(q));
        close(q.margin,q.gap-q.required);
      }
    }
    for(const key of ['space-check.csv','space-details.csv','package-space.csv','loop-check.csv','loop-pairs.csv','wire-loops.csv','projection-check.csv','wires.csv'])
      assert.equal(files[key],old[key],key);
    assert.deepEqual(p,saved);
  }
});

test('装配示例 · 标称全部通过，B17A/B17B 一对下界不足，调整后线间和结构下界均足够',()=>{
  for(const mode of ['edge','ok']){
    const files=artifacts(sample(mode)),report=reportOf(files),s=report.assembly,b=wire(s.rows),q=target(s),risk=mode==='edge';
    assert.deepEqual([report.loops.summary.ok,report.space.summary.ok,report.sweep.summary.ok],[30,30,30]);
    const t=s.summary;
    assert.deepEqual([t.total,t.ok,t.errors,t.unknowns],[30,risk?28:30,risk?2:0,0]);
    assert.deepEqual([t.checkedHeights,t.checked,t.checkedPairs,t.failedHeights,t.failed,t.failedPairs],[30,120,435,0,0,risk?1:0]);
    assert.deepEqual(report.issues.map(i=>[i.code,i.wires]),risk?[['ASSEMBLY_PAIR',['B17A','B17B']]]:[]);
    assert.deepEqual([b.peer,b.structure,b.heightStatus],['B17A','R17','ok']);
    close(b.low,b.height-.5);close(b.high,b.height+.5);
    close(b.heightMargin,Math.min(b.low-b.minHeight,b.maxHeight-b.high));
    close(q.nominal,risk?8.9150391373:9.5109960467);
    close(q.gap,q.nominal-1);close(q.margin,q.gap-8);
    close(b.pairMargin,q.margin);
    close(detail(s,'CAV').gap,45);
    close(detail(s,'LID').gap,detail(s,'LID').nominal-8.5);
    for(const id of ['R17','P17'])close(detail(s,id).gap,detail(s,id).nominal-Math.hypot(5,.5));
    close(b.spaceMargin,detail(s,'R17').margin);
    assert.equal(wire(records(files['bonding.csv'])).issueCodes,risk?'ASSEMBLY_PAIR':'');
  }
});

test('装配缺值 · 缺 xy、盖板高度或中间点偏差时分别保留可计算项和标称净距',()=>{
  for(const [key,covered,heights,pairs] of [['xy',30,30,435],['lidZ',90,30,435],['loopZ',0,0,0]]){
    const p=sample('ok');p.assembly[key]=null;
    const files=artifacts(p),s=reportOf(files).assembly,t=s.summary;
    assert.deepEqual([t.ok,t.errors,t.unknowns,t.checked,t.unknown,t.checkedHeights,t.checkedPairs,t.unknownPairs],[0,0,30,covered,120-covered,heights,pairs,435-pairs]);
    const missing=records(files['assembly-details.csv']).filter(d=>d.status==='unknown');
    assert.equal(missing.length,t.unknown);
    for(const d of missing){
      assert.ok(d.nominal!==''&&d.required!=='');
      assert.deepEqual([d.gap,d.margin],['','']);
      if(key!=='loopZ')assert.equal(d.kind==='lid',key==='lidZ');
    }
    if(key==='loopZ'){
      const b=wire(records(files['assembly-check.csv']));
      assert.deepEqual([b.height,b.low,b.high,b.heightMargin,b.pairMargin,b.spaceMargin],['174.375','','','','','']);
      for(const q of records(files['assembly-pairs.csv'])){
        assert.ok(q.nominal!==''&&q.required!=='');
        assert.deepEqual([q.gap,q.margin,q.status],['','','unknown']);
      }
    }
    assert.ok(s.rows.every(r=>r.codes.includes('ASSEMBLY_INCOMPLETE')));
  }
});

test('装配零值 · 明确为零时全部回到标称净距、弧高及原判定',()=>{
  const p=sample('edge');p.assembly={...zero};
  const report=reportOf(artifacts(p)),s=report.assembly;
  assert.deepEqual([s.summary.ok,s.summary.checked,s.summary.checkedPairs],[30,120,435]);
  for(const r of s.rows)assert.deepEqual([r.low,r.high],[r.height,r.height]);
  for(const q of [...s.pairs,...s.details])assert.equal(q.gap,q.nominal);
  assert.deepEqual(report.issues,[]);
});

test('装配精度 · 仅在写文件时稳定化派生距离，公差和限值保留原始精度，内部几何不变',()=>{
  const p=sample();p.assembly.xy=5.12345678901234;p.assembly.loopZ=.543210987654321;
  p.packageSpace.find(t=>t.id==='R17').minGap=8.12345678901234;
  wire(p.wireLoops).maxHeight=240.1234567890123;
  const g=assessProject(p).geometry.assembly,saved=structuredClone(g),report=reportOf(artifacts(p)).assembly;
  assert.deepEqual(report.rules,p.assembly);
  assert.equal(wire(report.rows).maxHeight,wire(p.wireLoops).maxHeight);
  assert.equal(detail(report,'R17').required,p.packageSpace.find(t=>t.id==='R17').minGap);
  for(const [raw,out,keys] of [[wire(g.rows),wire(report.rows),['height','low','high','heightMargin','pairMargin','spaceMargin']],
    [target(g),target(report),['nominal','gap','margin']],[detail(g,'R17'),detail(report,'R17'),['nominal','gap','margin']]])
    for(const k of keys)assert.equal(out[k],Number(raw[k].toFixed(10)));
  assemblyCheckCSV(g);assemblyDetailsCSV(g);assemblyPairsCSV(g);assemblyForFile(g);
  assert.deepEqual(g,saved);
});

function fixture(t){
  const root=realpathSync(tmpdir()),work=mkdtempSync(join(root,'pinplan-assembly-'));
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


test('装配 CLI · 缺少结构、非法 UTF-8、多行数据和重复参数时均不创建结果目录',t=>{
  const {run,put,work}=fixture(t),help=run(0,'--help').stdout;
  assert.match(help,/--assembly/);assert.match(help,/xy,lidZ,loopZ,source/);
  const {assembly,...legacy}=sample(),{packageSpace,...prior}=legacy;
  put('prior.json',JSON.stringify(prior));put('legacy.json',JSON.stringify(legacy));
  put('rules.csv',assemblyCSV(assembly));put('bad.csv',Buffer.from([0xc3,0x28]));
  put('extra.csv',header+'\n1,2,3,A\n4,5,6,B');put('invalid.csv',header+'\n-1,2,3,A');
  const before=readdirSync(work);
  const check=(...args)=>run(1,'--project','legacy.json','--out','blocked',...args).stderr;
  assert.match(run(1,'--project','prior.json','--assembly','rules.csv','--out','blocked').stderr,/--package-space/);
  assert.match(check('--assembly','bad.csv'),/UTF-8/);
  assert.match(check('--assembly','extra.csv'),/1 行/);
  assert.match(check('--assembly','invalid.csv'),/xy/);
  assert.match(check('--assembly','rules.csv','--assembly','rules.csv'),/重复/);
  assert.deepEqual(readdirSync(work),before);
});

test('装配 CLI · 单独加载结构和公差与完整工程一致，调整及替换后分别返回 0 和 3',t=>{
  const {put,read,run}=fixture(t),p=sample(),{assembly,packageSpace,...prior}=p;
  const original=JSON.stringify(prior),csv='\uFEFF'+assemblyCSV(assembly);
  put('prior.json',original);put('结构.csv',spaceCSV(packageSpace));put('装配 A.csv',csv);
  const args=['--project','prior.json','--package-space','结构.csv'];
  assert.doesNotMatch(run(0,...args).stdout,/装配公差 ·/);
  const conflict=run(2,...args,'--assembly','装配 A.csv','--out','edge').stdout;
  assert.match(conflict,/装配公差 · 通过 28\/30 · 风险 2 · 待定 0/);
  assert.match(conflict,/弧高覆盖 30\/30 条 · 弧高风险 0 条 · 结构覆盖 120\/120 项 · 结构风险 0 项 · 线对覆盖 435\/435 对 · 风险线对 1 对/);
  assert.match(conflict,/\[风险\] ASSEMBLY_PAIR/);
  assert.doesNotMatch(conflict,/\[冲突\] ASSEMBLY_/);
  for(const [name,data] of Object.entries(artifacts(p)))assert.ok(read('edge/'+name)===data,name);
  const fixed=run(0,'--project','edge/project.json','--fit-loop','B17B','--out','fixed').stdout;
  assert.match(fixed,/已调整三维线弧 · B17B/);
  assert.match(fixed,/装配公差 · 通过 30\/30 · 风险 0 · 待定 0/);
  assert.deepEqual(JSON.parse(read('fixed/project.json')),sample('ok'));
  assert.equal(read('fixed/assembly.csv'),read('edge/assembly.csv'));
  const missing=sample('missing').assembly;
  put('missing.csv',assemblyCSV(missing));
  const partial=run(3,'--project','fixed/project.json','--assembly','missing.csv','--out','partial').stdout;
  assert.match(partial,/装配公差 · 通过 0\/30 · 风险 0 · 待定 30/);
  assert.match(partial,/结构覆盖 30\/120 项/);
  assert.deepEqual(JSON.parse(read('partial/project.json')),{...sample('ok'),assembly:missing});
  assert.equal(read('prior.json'),original);assert.equal(read('装配 A.csv'),csv);
});
