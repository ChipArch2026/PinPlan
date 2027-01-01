import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, realpathSync, rmSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { reachExample } from '../tools/pinplan/examples.mjs';
import { normalizeProject } from '../tools/pinplan/inputs.mjs';
import { assemblyCSV } from '../tools/pinplan/assembly-input.mjs';
import { structureStudy,structureCSV,structureJSON } from '../tools/pinplan/structure-output.mjs';
import { structureProof } from '../tools/pinplan/structure-proof.mjs';
import { spaceDetail } from '../tools/pinplan/space-check.mjs';
import { assessProject } from '../tools/pinplan/checks.mjs';
import { artifacts } from '../tools/pinplan/outputs.mjs';

const dir=fileURLToPath(new URL('../tools/pinplan/',import.meta.url));
const source=['bridge-multi.tsv','openings.csv'].map(f=>readFileSync(join(dir,'examples',f),'utf8'));
const sample=mode=>reachExample(...source,mode);
const geometry=p=>assessProject(p).geometry;
const reportOf=files=>JSON.parse(files['report.json']);
const detail=(s,id,wire='B17B')=>s.rows.find(r=>r.wire===wire&&r.id===id);
const close=(a,b)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<1e-8,a+' ≠ '+b);
const distance=(p,q)=>Math.hypot(...p.map((x,i)=>x-q[i]));
const header='wire,id,kind,nominal,budget,required,lower,upper,margin,status,shift,wireShift,segment,point,boundary,face';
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


test('结构复核开关 · 必须显式启用并已有装配公差，未开启时保持 52 或 56 个文件',()=>{
  const p=sample(),{assembly,...prior}=p;
  for(const [input,n] of [[prior,52],[p,56]]){
    const files=artifacts(input);
    assert.deepEqual(artifacts(input,{verifySpace:false}),files);
    assert.equal(Object.keys(files).length,n);
    assert.ok(!Object.hasOwn(reportOf(files),'structureProof'));
    assert.ok(!Object.keys(files).some(k=>k.startsWith('structure-proof.')));
  }
  for(const verifySpace of [0,1,'true',null,{},[]])
    assert.throws(()=>artifacts(p,{verifySpace}),/布尔/);
  assert.throws(()=>artifacts(prior,{verifySpace:true}),/assembly/);
  assert.throws(()=>structureStudy(geometry(prior)),/assembly/);
  assert.throws(()=>normalizeProject({...p,verifySpace:true}),/未知/);
});

test('批量导出 · 三组示例只增两份文件，保留原报告判断、项目输入和装配明细顺序',()=>{
  for(const mode of ['edge','ok','missing']){
    const p=sample(mode),saved=structuredClone(p);
    const plain=artifacts(p),files=artifacts(p,{verifySpace:true}),report=reportOf(files);
    assert.equal(Object.keys(files).length,58);
    assert.deepEqual(Object.keys(files).filter(k=>!(k in plain)).sort(),['structure-proof.csv','structure-proof.json']);
    assert.equal(report.tool,'PinPlan 2.7.0');
    const {structureProof:summary,...same}=report;
    assert.deepEqual(same,reportOf(plain));
    for(const name of Object.keys(plain))if(name!=='report.json')assert.ok(files[name]===plain[name],name);
    const g=geometry(p),savedGeometry=structuredClone(g),s=structureStudy(g);
    assert.deepEqual(s.summary,summary);assert.deepEqual(s.rules,p.assembly);
    assert.equal(s.units,'µm');assert.match(s.scope,/可达/);
    assert.equal(files['structure-proof.json'],structureJSON(s));
    assert.deepEqual(JSON.parse(files['structure-proof.json']),s);
    assert.equal(files['structure-proof.csv'],structureCSV(s));
    assert.equal(files['structure-proof.csv'].split('\r\n')[0],header);
    const csv=records(files['structure-proof.csv']);
    assert.equal(csv.length,120);assert.equal(s.rows.length,120);
    const expected={total:120,certified:0,witness:0,unresolved:0,unknown:0,minMargin:null};
    for(const [i,r] of s.rows.entries()){
      const d=g.assembly.details[i];
      assert.deepEqual([r.wire,r.id,r.kind],[d.wire,d.id,d.kind]);
      assert.deepEqual(r,structureProof(g,d.wire,d.id));
      assert.deepEqual(csv[i],fields({...r,shift:r.shift?.join(' '),point:r.point?.join(' '),boundary:r.boundary?.join(' ')}));
      assert.ok(['certified','witness','unresolved','unknown'].includes(r.status));
      expected[r.status]++;
      if(Number.isFinite(r.margin))expected.minMargin=Math.min(expected.minMargin??Infinity,r.margin);
      if(r.status==='unknown'){
        for(const k of ['shift','wireShift','point','boundary','segment','lower','upper','margin'])
          assert.equal(csv[i][k],'',k);
      }else{
        assert.ok(r.lower<=r.upper+1e-7);
        close(r.margin,r.upper-r.required);
        assert.equal(r.required,d.required);
        close(r.nominal,d.nominal);close(r.budget,d.gap);
        if(r.status==='certified')assert.ok(r.lower+1e-7>=r.required);
        if(r.status==='witness')assert.ok(r.upper<r.required);
      }
    }
    assert.deepEqual(summary,expected);
    assert.deepEqual(g,savedGeometry);assert.deepEqual(p,saved);
  }
});

test('复核结论 · 同一根线两处原始风险分别存在超限样本和已证满足，复核不撤销原告警',()=>{
  const f=artifacts(sample(),{verifySpace:true}),report=reportOf(f),s=JSON.parse(f['structure-proof.json']);
  assert.deepEqual([report.assembly.summary.failed,report.summary.errors],[2,2]);
  assert.deepEqual(report.issues.map(r=>r.code),['ASSEMBLY_SPACE','ASSEMBLY_SPACE']);
  const a=detail(s,'R17'),b=detail(s,'P17');
  assert.deepEqual([a.status,a.required,b.status,b.required],['witness',11,'certified',13]);
  assert.ok(a.budget<a.required&&b.budget<b.required);
  close(a.upper,10.09279307947);close(b.upper,13.4505034164);
  const fixed=structureStudy(geometry(sample('ok')));
  assert.equal(fixed.summary.certified,120);
  close(detail(fixed,'R17').upper,14.26174117);close(detail(fixed,'P17').upper,17.59438691);
  const missing=structureStudy(geometry(sample('missing')));
  assert.deepEqual([missing.summary.certified,missing.summary.unknown],[30,90]);
  assert.ok(missing.rows.every(r=>r.status===(r.kind==='lid'?'certified':'unknown')));
});

// Replay exported displacements with the nominal closest-point calculation.
// The witness must be feasible even after a JSON round trip.
function replay(g,row){
  const {wire,id,shift:[dx,dy,dz],wireShift}=row;
  const r=structuredClone(g.space.rules.find(t=>t.id===id));
  const line=structuredClone(g.loops.rows.find(t=>t.wire===wire));
  for(const [axis,d] of [['x',dx],['y',dy],['z',dz]])for(const suffix of ['Min','Max']){
    const k=axis+suffix;
    if(r[k]!=null)r[k]+=d;
  }
  if(r.points)r.points=r.points.map(([x,y])=>[x+dx,y+dy]);
  for(let i=1;i<line.path.length-1;i++)line.path[i][2]+=wireShift;
  const local={...g,space:{...g.space,rules:[r]},loops:{...g.loops,rows:[line]}};
  const fixed=spaceDetail(local,wire,id);
  close(fixed.gap,row.upper);
  const j=row.segment;
  assert.ok(Number.isInteger(j)&&j>=1&&j<line.path.length);
  close(distance(line.path[j-1],row.point)+distance(row.point,line.path[j]),distance(line.path[j-1],line.path[j]));
  close(distance(row.point,row.boundary),Math.abs(fixed.distance));
}

test('原始数值回读 · 偏移可回放，点位和上下界无输出舍入，装配来源仅保留在 JSON',()=>{
  const p=sample();
  p.assembly.source='工艺 A, "测试"  Rev 2';
  p.assembly.xy=5.12345678901234;
  const g=geometry(p),s=structureStudy(g),raw=structureJSON(s),json=JSON.parse(raw);
  assert.equal(json.rules.xy,p.assembly.xy);assert.equal(json.rules.source,p.assembly.source);
  assert.ok(!structureCSV(s).includes(p.assembly.source));
  for(const r of json.rows){
    assert.ok(Math.hypot(r.shift[0],r.shift[1])<=p.assembly.xy+1e-7);
    assert.ok(Math.abs(r.shift[2])<=p.assembly.lidZ+1e-7);
    assert.ok(Math.abs(r.wireShift)<=p.assembly.loopZ+1e-7);
    if(r.kind==='lid')assert.deepEqual(r.shift.slice(0,2),[0,0]);
    else assert.equal(r.shift[2],0);
    replay(g,r);
  }
});

test('CSV 安全 · 拒绝伪装公式、无效数字和伪造向量，允许真实负坐标',()=>{
  const row=detail(structureStudy(geometry(sample())),'R17');
  const write=patch=>structureCSV({rows:[{...row,...patch}]});
  for(const value of ['=1+1','\t+1','  -9','＠A','＝1','A\r\nB','\u200B=1']){
    for(const key of ['wire','id','kind','status','face','upper'])assert.throws(()=>write({[key]:value}),/CSV/);
  }
  for(const v of [[1,2],['=1',0,1],[0,NaN,1],new Array(3),'=1'])assert.throws(()=>write({point:v}),/CSV/);
  assert.equal(records(write({point:[-1,-2,-3]}))[0].point,'-1 -2 -3');
});

test('完整性 · 拒绝截断、乱序和计算量过大的批量请求，保留按线号和结构编号回查',()=>{
  const p=sample(),g=geometry(p);
  const q=structuredClone(g);q.assembly.summary.omitted=1;
  assert.throws(()=>structureStudy(q),/8192.*逐项/);
  const short=structuredClone(g);short.assembly.details.pop();
  assert.throws(()=>structureStudy(short),/完整/);
  const reordered=structuredClone(g);reordered.assembly.details.reverse();
  assert.throws(()=>structureStudy(reordered),/顺序/);
  const huge=structuredClone(g);huge.assembly.summary.checks=8193;
  assert.throws(()=>structureStudy(huge),/8192/);
  assert.equal(structureProof(huge,'B17B','R17').status,'witness');
  const many=overBudget();
  assert.throws(()=>artifacts(many,{verifySpace:true}),/100000.*逐项/);
  assert.equal(Object.keys(artifacts(many)).length,56);
});
function overBudget(){
  const p=sample();
  const points=Array.from({length:64},(_,i)=>[100*Math.cos(2*Math.PI*i/64),100*Math.sin(2*Math.PI*i/64)]);
  for(let i=0;i<27;i++)p.packageSpace.push({id:'Extra'+i,kind:'prism',points,zMin:0,zMax:10,minGap:1});
  return normalizeProject(p);
}

test('限值落在证明上下界之间时保留未决，整表缺值时最小样本余量留空',()=>{
  const p=sample(),seed=detail(structureStudy(geometry(p)),'P17');
  const rule=p.packageSpace.find(t=>t.id==='P17');
  assert.ok(seed.lower<seed.upper);
  rule.minGap=(seed.lower+seed.upper)/2;
  const s=structureStudy(geometry(p)),r=detail(s,'P17');
  assert.equal(r.status,'unresolved');
  assert.equal(s.summary.unresolved,1);
  assert.equal(s.summary.unknown,0);
  assert.ok(r.lower<r.required&&r.required<r.upper);
  const csv=records(structureCSV(s)).find(t=>t.wire===r.wire&&t.id===r.id);
  assert.equal(csv.status,'unresolved');
  assert.equal(Number(csv.lower),r.lower);assert.equal(Number(csv.upper),r.upper);
  p.assembly={xy:null,lidZ:null,loopZ:null,source:''};
  const empty=structureStudy(geometry(p));
  assert.deepEqual(empty.summary,{total:120,certified:0,witness:0,unresolved:0,unknown:120,minMargin:null});
});

function fixture(t){
  const root=realpathSync(tmpdir()),work=mkdtempSync(join(root,'pinplan-structure-'));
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


test('结构复核 CLI · 缺少装配规则、重复开关或工作量超限时拒绝导出，不创建残缺目录',t=>{
  const {run,put,work}=fixture(t),help=run(0,'--help').stdout;
  assert.match(help,/--verify-space/);assert.match(help,/structure-proof\.csv/);
  const {assembly,...prior}=sample();
  put('prior.json',JSON.stringify(prior));put('heavy.json',JSON.stringify(overBudget()));
  const before=readdirSync(work);
  const check=(name,...args)=>run(1,'--project',name,'--out','blocked','--verify-space',...args).stderr;
  assert.match(check('prior.json'),/--assembly/);
  assert.match(check('prior.json','--verify-space'),/重复/);
  assert.match(check('heavy.json'),/100000.*逐项/);
  assert.deepEqual(readdirSync(work),before);
});

test('结构复核 CLI · 仅打印和写出 58 项时结论一致，三状态沿用原检查退出码 2、0、3',t=>{
  const {put,read,run,work}=fixture(t),p=sample(),{assembly,...prior}=p;
  const original=JSON.stringify(prior),csv='\uFEFF'+assemblyCSV(assembly);
  put('base.json',original);put('reach.csv',csv);
  const args=['--project','base.json','--assembly','reach.csv'];
  const before=readdirSync(work);
  assert.doesNotMatch(run(2,...args).stdout,/结构复核 ·/);
  const display=run(2,...args,'--verify-space').stdout;
  assert.deepEqual(readdirSync(work),before);
  const edge=run(2,...args,'--verify-space','--out','edge').stdout;
  assert.match(edge,/结构复核 · 共 120 项 · 已证满足 119 项 · 超限样本 1 项 · 未决 0 项 · 资料不足 0 项/);
  assert.match(edge,/结构复核不改变原装配筛查结果和退出码/);
  assert.equal(edge.slice(0,edge.lastIndexOf('已写入 ')),display);
  const fixed=run(0,'--project','edge/project.json','--verify-space','--fit-loop','B17B','--out','ok').stdout;
  assert.match(fixed,/已证满足 120 项 · 超限样本 0 项/);
  put('missing.json',JSON.stringify(sample('missing')));
  const missing=run(3,'--project','missing.json','--verify-space','--out','missing').stdout;
  assert.match(missing,/已证满足 30 项 · 超限样本 0 项 · 未决 0 项 · 资料不足 90 项/);
  for(const mode of ['edge','ok','missing']){
    const files=artifacts(sample(mode),{verifySpace:true});
    assert.equal(readdirSync(join(work,mode)).length,58);
    for(const [name,data] of Object.entries(files)){
      const actual=read(mode+'/'+name);
      if(actual===data)continue;
      const lines=actual.split('\n'),expected=data.split('\n'),index=expected.findIndex((line,i)=>line!==lines[i]);
      assert.equal(lines[index],expected[index],mode+'/'+name+' line '+(index+1));
      assert.fail(mode+'/'+name+' unexpected trailing content');
    }
  }
  assert.equal(read('base.json'),original);assert.equal(read('reach.csv'),csv);
});

test('原保守风险仍决定退出码 · 即使逐项 120 项均已证满足也不撤销原筛查提示',t=>{
  const {put,read,run}=fixture(t),p=sample();
  p.packageSpace.find(r=>r.id==='R17').minGap=9;
  put('conservative.json',JSON.stringify(p));
  const args=['--project','conservative.json'];
  const ordinary=run(2,...args,'--out','ordinary').stdout;
  const proof=run(2,...args,'--verify-space','--out','with-proof').stdout;
  for(const result of [ordinary,proof])assert.equal(result.match(/\[风险\] ASSEMBLY_SPACE/g)?.length,2);
  assert.match(proof,/已证满足 120 项 · 超限样本 0 项/);
  const {structureProof,...same}=JSON.parse(read('with-proof/report.json'));
  assert.equal(structureProof.certified,120);
  assert.deepEqual(same,JSON.parse(read('ordinary/report.json')));
});
