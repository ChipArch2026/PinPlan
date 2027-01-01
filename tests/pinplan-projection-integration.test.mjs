import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, realpathSync, rmSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { projectionExample,toleranceExample } from '../tools/pinplan/examples.mjs';
import { normalizeProject } from '../tools/pinplan/inputs.mjs';
import { toleranceCSV } from '../tools/pinplan/tolerance-input.mjs';
import { assessProject } from '../tools/pinplan/checks.mjs';
import { projectionCSV } from '../tools/pinplan/projection-output.mjs';
import { artifacts } from '../tools/pinplan/outputs.mjs';

const dir=fileURLToPath(new URL('../tools/pinplan/',import.meta.url));
const source=['bridge-multi.tsv','openings.csv'].map(f=>readFileSync(join(dir,'examples',f),'utf8'));
const sample=mode=>projectionExample(...source,mode);
const wire=(rows,id='B08')=>rows.find(r=>r.wire===id);
const reportOf=files=>JSON.parse(files['report.json']);
const header='wire,pad,pin,diePosition,landPosition,length,angle,minLength,maxLength,minAngle,maxAngle,lengthMargin,angleMargin,minOutward,crossings,possibleCrossings,firstRisk,status,codes';
const close=(a,b)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<1e-8,a+' ≠ '+b);
// The synthetic wire, pin and PAD names have no embedded commas or quotes.
function records(csv){
  const [head,...lines]=csv.trimEnd().split(/\r?\n/),cols=head.split(',');
  return lines.map(line=>{
    const cells=line.split(',').map(s=>s.replace(/^"(.*)"$/,'$1'));
    assert.equal(cells.length,cols.length);
    return Object.fromEntries(cols.map((k,i)=>[k,cells[i]]));
  });
}

test('投影开关 · 仅接受布尔值，开启需公差表，关闭与未提供行为相同',()=>{
  const legacy=toleranceExample(...source,'ok'),{tolerances,...dual}=legacy;
  for(const v of [0,1,'true','false','',null,undefined,{},[],new Boolean(true)])
    assert.throws(()=>normalizeProject({...legacy,projection:v}),/projection.*布尔/);
  assert.throws(()=>normalizeProject({...dual,projection:true}),/tolerances/);
  for(const p of [dual,legacy,{name:'empty',ports:[],pins:[]}])
    assert.deepEqual(normalizeProject({...p,projection:false}),p);
  assert.deepEqual(normalizeProject({...legacy,projection:true}),{...legacy,projection:true});
  assert.deepEqual(normalizeProject({...dual,projection:true,tolerances:[]}).tolerances,[]);
  const old=artifacts(legacy);
  assert.equal(Object.keys(old).length,34);
  assert.deepEqual(artifacts({...legacy,projection:false}),old);
  assert.ok(!Object.hasOwn(reportOf(old),'projection'));
  assert.ok(!Object.hasOwn(JSON.parse(old['project.json']),'projection'));
  assert.match(reportOf(old).tolerance.scope,/仅核对标称投影/);
  assert.equal(projectionCSV({rows:[]}),header+'\r\n');
});

test('投影导出 · 三种状态均可重建 36 项，逐线表和报告保留标称值、范围、余量与风险编号',()=>{
  for(const mode of ['edge','ok','missing']){
    const p=sample(mode),original=structuredClone(p),{projection,...legacy}=p;
    assert.equal(projection,true);
    const files=artifacts(p),old=artifacts(legacy),report=reportOf(files);
    assert.equal(Object.keys(files).length,36);
    assert.deepEqual(Object.keys(files).filter(k=>!(k in old)).sort(),['projection-check.csv','projection.svg']);
    const restored=normalizeProject(JSON.parse(files['project.json']));
    assert.deepEqual(restored,p);
    assert.deepEqual(artifacts(restored),files);
    assert.equal(report.tool,'PinPlan 2.7.0');
    assert.doesNotMatch(report.tolerance.scope,/仅核对标称投影/);
    const {units,scope,limits,rows,summary}=report.projection;
    assert.equal(units,'µm, degrees');
    assert.deepEqual(limits,{maxLength:p.asic.maxLength,maxAngle:p.asic.maxAngle});
    assert.match(scope,/二维/);assert.match(scope,/三维/);
    const review=assessProject(p);
    assert.deepEqual(report.issues,review.issues);
    const actual=structuredClone(review.geometry.projection);
    for(const entry of [...actual.rows,actual.summary])for(const field of ['angle','minAngle','maxAngle','angleMargin','minAngleMargin'])
      if(Number.isFinite(entry[field]))entry[field]=Number(entry[field].toFixed(12));
    assert.deepEqual({rows,summary},actual);
    const csv=files['projection-check.csv'],table=records(csv);
    assert.equal(csv.split('\r\n')[0],header);
    assert.equal(table.length,30);
    assert.equal(new Set(table.map(q=>q.wire)).size,30);
    assert.equal(rows.length,30);
    for(const r of rows){
      const q=wire(table,r.wire),b=wire(report.bonding.wires,r.wire),rule=wire(p.tolerances,r.wire);
      assert.deepEqual([r.pad,r.pin,r.diePosition,r.landPosition],[b.pad,b.pin,rule.diePosition,rule.landPosition]);
      assert.equal(r.length,b.length);close(r.angle,b.angle);
      assert.equal(r.crossings,b.crossings);
      assert.deepEqual(q,Object.fromEntries(Object.entries(r).map(([k,v])=>[k,Array.isArray(v)?v.join('|'):String(v??'')])));
    }
    assert.deepEqual(report.bonding.wires,reportOf(old).bonding.wires);
    for(const key of ['wires.csv','die.csv','tolerances.csv','dual-check.csv','tolerance-ends.csv'])assert.equal(files[key],old[key],key);
    assert.deepEqual(p,original);
  }
});

test('投影导出 · 浏览器与命令行角度末位差异不应改变文件或内部数据',()=>{
  const left=assessProject(sample('ok')).geometry.projection,right=structuredClone(left);
  const a=wire(left.rows,'B25'),b=wire(right.rows,'B25');
  a.angle=44.79630839668566;b.angle=44.79630839668567;
  a.maxAngle=44.851177513864634;b.maxAngle=44.85117751386464;
  a.angleMargin=45-a.maxAngle;b.angleMargin=45-b.maxAngle;
  const snapshot=structuredClone(left);
  assert.notDeepEqual(left,right);
  assert.equal(projectionCSV(left),projectionCSV(right));
  assert.deepEqual(left,snapshot);
});

test('投影示例 · 仅 B08 的最坏线长、偏角超限，标称投影和双端净距全部通过',()=>{
  const p=sample('edge'),files=artifacts(p),report=reportOf(files),{rows,summary:s}=report.projection;
  const r=wire(rows),b=wire(report.bonding.wires);
  assert.deepEqual([report.dual.summary.ok,report.tolerance.summary.ok,report.bonding.summary.crossings],[30,30,0]);
  assert.deepEqual([s.total,s.ok,s.errors,s.unknowns,s.complete],[30,29,1,0,30]);
  assert.deepEqual([s.pairs,s.checkedPairs,s.unknownPairs,s.possibleCrossings],[435,435,0,0]);
  assert.deepEqual([r.diePosition,r.landPosition,r.crossings,r.possibleCrossings,r.firstRisk,r.status],[3,4,0,0,'','error']);
  const codes=['PROJ_ANGLE','PROJ_LENGTH'];
  assert.deepEqual(report.issues.map(i=>i.code).sort(),codes);
  for(const i of report.issues)assert.deepEqual(i.wires,['B08']);
  assert.deepEqual([...r.codes].sort(),codes);
  assert.deepEqual(wire(records(files['bonding.csv'])).issueCodes.split('|').sort(),codes);
  // B08 is on the west side. The two independent position disks give
  // a relative endpoint disk of radius 7 µm around the nominal segment.
  const x=b.x1-b.x2,y=Math.abs(b.y2-b.y1),length=Math.hypot(x,y);
  const angle=Math.atan2(y,x)*180/Math.PI,swing=Math.asin(7/length)*180/Math.PI;
  close(r.length,length);close(r.angle,angle);close(r.minOutward,x-7);
  close(r.minLength,length-7);close(r.maxLength,length+7);
  close(r.minAngle,angle-swing);close(r.maxAngle,angle+swing);
  close(r.lengthMargin,1047-length-7);close(r.angleMargin,45-angle-swing);
  assert.ok(r.length<1047&&r.lengthMargin<0&&r.angle<45&&r.angleMargin<0);
  close(s.longest,r.maxLength);close(s.maxAngle,r.maxAngle);
  close(s.minLengthMargin,r.lengthMargin);close(s.minAngleMargin,r.angleMargin);
});

test('投影待定 · 缺一个中心位移时不填零，保留标称投影和其余 406 对',()=>{
  const files=artifacts(sample('missing')),report=reportOf(files),{rows,summary:s}=report.projection;
  const r=wire(rows),q=wire(records(files['projection-check.csv']));
  assert.deepEqual([s.ok,s.errors,s.unknowns,s.pairs,s.checkedPairs,s.unknownPairs],[29,0,1,435,406,29]);
  assert.equal(report.tolerance.summary.unknowns,1);
  assert.deepEqual([r.status,r.diePosition,r.landPosition],['unknown',null,4]);
  assert.ok(r.length>0&&r.angle>0);
  for(const k of ['diePosition','minLength','maxLength','minAngle','maxAngle','lengthMargin','angleMargin','minOutward']){
    assert.equal(r[k],null,k);assert.equal(q[k],'',k);
  }
});

test('投影 SVG · 三种状态的逐线分图、位移包络和线号与报告一致',()=>{
  for(const mode of ['edge','ok','missing']){
    const files=artifacts(sample(mode)),svg=files['projection.svg'],report=reportOf(files);
    assert.doesNotMatch(svg,/NaN|Infinity|undefined|data-a=|data-id=/);
    assert.match(svg,/长度上限 1047 µm，偏角上限 45°/);
    assert.equal(svg.match(/class="projDrawing"/g)?.length,30);
    const cards=svg.split('<g transform="translate(').slice(1);
    assert.equal(cards.length,30);
    for(const r of report.projection.rows){
      const state={ok:'通过',error:'冲突',unknown:'待定'}[r.status];
      const own=cards.filter(s=>s.includes('aria-label="键合线 '+r.wire+' · 顶视投影 · '+state+'"'));
      assert.equal(own.length,1,r.wire);
      const [card]=own;
      assert.ok(card.includes(r.pad+'  →  '+r.pin+' 号脚'));
      if(r.diePosition===null){
        assert.match(card,/位移待定/);
        assert.doesNotMatch(card,/class="projHull"/);
      }else{
        const hull=card.match(/<g class="projHull"[^>]*>(.*?)<\/g>/)?.[1];
        assert.ok(hull,r.wire);
        const radii=[...hull.matchAll(/<circle [^>]* r="([^"]+)"/g)].map(m=>Number(m[1]));
        assert.equal(radii.length,2);
        assert.ok(radii.every(v=>v>0));
        assert.ok(Math.abs(radii[0]*r.landPosition-radii[1]*r.diePosition)<.005);
      }
    }
  }
});

test('新增接触按线对去重 · 风险邻线相互定位，标称已交叉的线对不再计为新增',()=>{
  const p=sample('ok');
  for(const id of ['B04A','B04B'])wire(p.tolerances,id).diePosition=23;
  // Their nominal die-side centres are 46 µm apart. The endpoint disks touch.
  const files=artifacts(p),report=reportOf(files),q=records(files['projection-check.csv']);
  assert.equal(report.bonding.summary.crossings,0);
  assert.equal(report.projection.summary.possibleCrossings,1);
  for(const [id,peer] of [['B04A','B04B'],['B04B','B04A']]){
    const r=wire(report.projection.rows,id),csv=wire(q,id);
    assert.deepEqual([r.crossings,r.possibleCrossings,r.firstRisk],[0,1,peer]);
    assert.deepEqual([csv.crossings,csv.possibleCrossings,csv.firstRisk],['0','1',peer]);
    assert.ok(files['projection.svg'].includes('风险邻线 '+peer));
  }
  const a=wire(p.oa.wires,'B04A'),b=wire(p.oa.wires,'B04B');
  [a.dy,b.dy]=[b.dy,a.dy];
  const crossed=reportOf(artifacts(p));
  assert.equal(crossed.bonding.summary.crossings,1);
  assert.equal(crossed.projection.summary.possibleCrossings,0);
  for(const r of crossed.projection.rows.filter(q=>q.pin==='4'))
    assert.deepEqual([r.crossings,r.possibleCrossings,r.firstRisk],[1,0,'']);
});

function fixture(t){
  const root=realpathSync(tmpdir()),work=mkdtempSync(join(root,'pinplan-projection-'));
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

test('投影 CLI · 开关和四种互斥调整参数校验，失败不写出目录',t=>{
  const {run,put,work}=fixture(t),help=run(0,'--help').stdout;
  assert.match(help,/--projection/);assert.match(help,/--fit-projection/);
  const {projection,...legacy}=sample(),{tolerances,...dual}=legacy;
  put('prior.json',JSON.stringify(dual));put('legacy.json',JSON.stringify(legacy));
  const before=readdirSync(work);
  const fail=(...args)=>run(1,'--project','legacy.json','--out','blocked',...args).stderr;
  assert.match(run(1,'--project','prior.json','--projection','--out','blocked').stderr,/--tolerances/);
  assert.match(fail('--projection','--projection'),/重复/);
  assert.match(fail('--fit-projection','B08'),/--projection/);
  assert.match(fail('--projection','--fit-projection','b08'),/线号|逐线/);
  for(const other of ['--fit-landing','--fit-dual','--fit-tolerance'])
    assert.match(fail('--projection','--fit-projection','B08',other,'B08'),/不能同时/);
  assert.deepEqual(readdirSync(work),before);
});

test('投影 CLI · 旧工程附加公差并启用、调整、缺值以及新增可能交叉的统计与退出码',t=>{
  const {run,put,read}=fixture(t),p=sample('edge'),{projection,tolerances,...base}=p;
  const original=JSON.stringify(base);
  put('base.json',original);put('bounds.csv',toleranceCSV(tolerances));
  const args=['--project','base.json','--tolerances','bounds.csv'];
  assert.doesNotMatch(run(0,...args).stdout,/投影联检/);
  const edge=run(2,...args,'--projection','--out','edge').stdout;
  assert.match(edge,/投影联检 · 通过 29\/30 · 冲突 1 · 待定 0 · 新增可能交叉或接触 0 对 · 线对覆盖 435\/435 对/);
  const expected=artifacts(p);
  for(const [name,text] of Object.entries(expected))assert.equal(read('edge/'+name),text,name);
  const fixed=run(0,'--project','edge/project.json','--fit-projection','B08','--out','fixed').stdout;
  assert.match(fixed,/已调整投影落点 · B08/);
  assert.match(fixed,/投影联检 · 通过 30\/30 · 冲突 0 · 待定 0/);
  const next=JSON.parse(read('fixed/project.json')),wanted=structuredClone(p);
  wire(wanted.oa.wires).dy=12.75;
  assert.deepEqual(next,wanted);
  assert.deepEqual(next,sample('ok'));
  put('missing.json',JSON.stringify(sample('missing')));
  assert.match(run(3,'--project','missing.json').stdout,/投影联检 · 通过 29\/30 · 冲突 0 · 待定 1 .*线对覆盖 406\/435 对/);
  for(const id of ['B04A','B04B'])wire(next.tolerances,id).diePosition=23;
  put('touch.json',JSON.stringify(next));
  assert.match(run(2,'--project','touch.json').stdout,/新增可能交叉或接触 1 对 · 线对覆盖 435\/435 对/);
  assert.equal(read('base.json'),original);
});
