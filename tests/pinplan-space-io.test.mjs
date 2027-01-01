import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, realpathSync, rmSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { spaceExample } from '../tools/pinplan/examples.mjs';
import { normalizeProject } from '../tools/pinplan/inputs.mjs';
import { normalizePackageSpace,parseSpaceCSV,spaceCSV } from '../tools/pinplan/space-input.mjs';
import { loopCSV,parseLoopCSV } from '../tools/pinplan/loop-input.mjs';
import { inspectSpace,spaceDetail } from '../tools/pinplan/space-check.mjs';
import { spaceForFile,spaceCheckCSV,spaceDetailsCSV } from '../tools/pinplan/space-output.mjs';
import { assessProject } from '../tools/pinplan/checks.mjs';
import { artifacts } from '../tools/pinplan/outputs.mjs';

const dir=fileURLToPath(new URL('../tools/pinplan/',import.meta.url));
const source=['bridge-multi.tsv','openings.csv'].map(f=>readFileSync(join(dir,'examples',f),'utf8'));
const sample=mode=>spaceExample(...source,mode);
const wire=(rows,id='B17B')=>rows.find(r=>r.wire===id);
const reportOf=files=>JSON.parse(files['report.json']);
const detail=(s,id,w='B17B')=>s.details.find(r=>r.wire===w&&r.id===id);
const header='id,kind,xMin,xMax,yMin,yMax,zMin,zMax,minGap,source';
const body={id:'Body',kind:'cavity',xMin:-100,xMax:100,yMin:-80,yMax:80,zMin:-20,minGap:0};
const lid={id:'Cap',kind:'lid',zMax:300,minGap:8};
const box={id:'K17',kind:'keepout',xMin:-30,xMax:10,yMin:0,yMax:20,zMin:50,zMax:80,minGap:2.5,source:'规范 A, "测试"  Rev 2'};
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


test('封装结构 · 依赖三维线弧，旧工程仍导出 48 项，可独立于二维线扫启用',()=>{
  const {packageSpace,...legacy}=sample(),{wireLoops,...prior}=legacy;
  assert.throws(()=>normalizeProject({...prior,packageSpace}),/wireLoops/);
  assert.throws(()=>normalizeProject({...legacy,packageSpace:null}),/数组/);
  assert.throws(()=>normalizeProject({...legacy,packageSpace:[]}),/cavity.*lid/);
  const old=artifacts(legacy);
  assert.equal(Object.keys(old).length,48);
  assert.ok(!Object.hasOwn(reportOf(old),'space'));
  assert.ok(!Object.hasOwn(JSON.parse(old['project.json']),'packageSpace'));
  const {wireSweep,...independent}=sample();
  assert.deepEqual(reportOf(artifacts(independent)).space,reportOf(artifacts(sample())).space);
});

test('结构输入 · 精确回读中文及英文表头、负坐标、空值、零值、来源引号和大小写不同的编号',()=>{
  const bare=parseSpaceCSV('id,kind\nC,cavity\nL,lid');
  assert.deepEqual(bare.map(r=>Object.values(r).slice(2)),Array.from({length:2},()=>[null,null,null,null,null,null,null,'']));
  const full=normalizePackageSpace([body,lid,box]);
  assert.deepEqual(parseSpaceCSV(spaceCSV(full)),full);
  assert.equal(spaceCSV(full),header+'\r\nBody,cavity,-100,100,-80,80,-20,,0,\r\nCap,lid,,,,,,300,8,\r\nK17,keepout,-30,10,0,20,50,80,2.5,"规范 A, ""测试""  Rev 2"\r\n');
  assert.deepEqual(parseSpaceCSV('\uFEFF结构编号\t类型\t最小X\tX上界\tY下限\tY最大值\tZ下限（μm）\tZ上限\t最小净距_um\t来源\n'+
    'Body\t腔体\t-100\t100\t-80\t80\t-20 µm\t\t0\t\nCap\tLID\t\t\t\t\t\t300\t8\t\n'+
    'K17\t禁入盒\t-30\t10\t0\t20\t50\t80\t2.5\t"规范 A, ""测试""  Rev 2"'),full);
  const rows=normalizePackageSpace([lid,body,{...box,id:'body'},{...box,id:'线1/A',xMin:-1e7,xMax:1e7}]);
  assert.deepEqual(parseSpaceCSV(spaceCSV(rows)),rows);
  assert.throws(()=>parseLoopCSV(spaceCSV(rows)),/未知列|列数/);
  assert.throws(()=>parseSpaceCSV(loopCSV(sample().wireLoops)),/未知列|列数/);
});

test('结构输入 · 一腔一盖、编号唯一，盖板只用 zMax，腔体不含顶面，已知边界严格递增',()=>{
  for(const rows of [[],[body],[lid],[box],[body,lid,{...body,id:'Body2'}],[lid,body,{...lid,id:'Cap2'}]])
    assert.throws(()=>normalizePackageSpace(rows),/cavity.*lid/);
  for(const k of ['xMin','xMax','yMin','yMax','zMin'])
    assert.throws(()=>normalizePackageSpace([body,{...lid,[k]:0}]),new RegExp(k));
  assert.throws(()=>normalizePackageSpace([{...body,zMax:0},lid]),/zMax/);
  for(const zMax of [-20,-21])assert.throws(()=>normalizePackageSpace([body,{...lid,zMax}]),/腔底/);
  for(const axis of ['x','y','z'])for(const delta of [0,1]){
    const wrong={...box,[axis+'Min']:box[axis+'Max']+delta};
    assert.throws(()=>spaceCSV([body,lid,wrong]),new RegExp(axis+'Min.*'+axis+'Max'));
  }
  for(const kind of [null,'','BOX','LID','keepOut','底板','lid ',0,{},['cavity']])
    assert.throws(()=>normalizePackageSpace([body,lid,{...box,kind}]),/kind/);
  assert.throws(()=>parseSpaceCSV('id,kind\nC,cavity\n\nL,lid\nC,keepout'),/第 5 行.*第 2 行.*重复/);
  assert.throws(()=>parseSpaceCSV('id,kind,zMin,Z下限\nC,cavity,0,0'),/重复表头/);
  assert.throws(()=>parseSpaceCSV('id,kind_um\nC,cavity'),/未知列/);
});

test('结构输入 · 数值、来源、标识、文件编码及容量边界与其他逐线规则一致',()=>{
  for(const key of ['xMin','xMax','yMin','yMax','zMin','zMax','minGap']){
    const bad=[false,{},[],NaN,Infinity,'1e-999','1e999','+1+2','1nm','1mm','1_000',10000001,-10000001];
    if(key==='minGap')bad.push(-1);
    for(const v of bad)assert.throws(()=>normalizePackageSpace([body,lid,{...box,[key]:v}]),new RegExp(key));
  }
  for(const s of ['=2+2','  +9','＠A','-3','＝1','A\r\nB','\u200B=1','来源\tA','A'.repeat(129),{},3])
    assert.throws(()=>spaceCSV([body,lid,{...box,source:s}]),/source/);
  for(const id of [3,null,' Body','C ','A X','\u200DK1','@A','1,2','W'.repeat(129)])
    assert.throws(()=>normalizePackageSpace([body,lid,{...box,id}]),/id/);
  for(const entry of [null,{},[],{...box,wire:'B01'},Object.create(box)])
    assert.throws(()=>normalizePackageSpace([body,lid,entry]));
  for(const text of ['','kind','id,id','wire,kind','id,kind,source\nC,cavity,"＝1"','id,kind\nC,cavity,2',
    'id,kind\nC,"lid','id,kind\nX,\0','id,kind\nX,�','id,kind,source\nC,cavity,"A\nB"'])
    assert.throws(()=>parseSpaceCSV(text),text);
  const many=normalizePackageSpace([body,lid,...Array.from({length:254},(_,i)=>({...box,id:'R'+i}))]);
  assert.deepEqual(parseSpaceCSV(spaceCSV(many)),many);
  assert.throws(()=>spaceCSV([...many,box]),/256/);
  assert.throws(()=>parseSpaceCSV(spaceCSV(many)+'N,keepout,0,1,0,1,0,1,0,T'),/256/);
  assert.throws(()=>parseSpaceCSV('线'.repeat(Math.ceil(4*1024*1024/3))),/4 MiB/);
});

test('封装结构导出 · 三组示例均可重建 52 项，30 根线和 90 项三维净空明细与 JSON 逐字段对应',()=>{
  for(const mode of ['edge','ok','missing']){
    const p=sample(mode),{packageSpace,...legacy}=p;
    packageSpace[0].source=box.source;
    packageSpace.reverse();
    const original=structuredClone(p),files=artifacts(p),old=artifacts(legacy),report=reportOf(files);
    assert.equal(Object.keys(files).length,52);
    assert.deepEqual(Object.keys(files).filter(k=>!(k in old)).sort(),
      ['package-space.csv','space-check.csv','space-details.csv','space.svg']);
    const restored=normalizeProject(JSON.parse(files['project.json']));
    assert.deepEqual(restored,original);
    assert.deepEqual(artifacts(restored),files);
    assert.deepEqual(parseSpaceCSV(files['package-space.csv']),packageSpace);
    assert.equal(report.tool,'PinPlan 2.7.0');
    assert.match(report.loops.scope,/space/);
    const {units,scope,...s}=report.space;
    assert.equal(units,'µm');assert.match(scope,/腔体/);assert.match(scope,/禁入盒/);
    assert.deepEqual(s.rules,packageSpace);
    const review=assessProject(p);
    assert.deepEqual(report.issues,review.issues);
    assert.deepEqual(s,spaceForFile(review.geometry.space));
    const rows=records(files['space-check.csv']),details=records(files['space-details.csv']);
    assert.equal(rows.length,30);
    assert.equal(new Set(rows.map(r=>r.wire)).size,30);
    assert.equal(details.length,90);
    let k=0;
    for(const [i,r] of s.rows.entries()){
      const {path}=report.loops.rows[i];
      assert.equal(r.wire,report.bonding.wires[i].wire);
      assert.deepEqual(rows[i],fields(r));
      for(const rule of packageSpace){
        const d=s.details[k];
        assert.deepEqual([d.wire,d.id,d.kind,d.required],[r.wire,rule.id,rule.kind,rule.minGap]);
        assert.deepEqual(details[k++],fields({...d,point:d.point?.join(' '),boundary:d.boundary?.join(' ')}));
        if(d.distance===null)continue;
        close(Math.abs(d.distance),distance(d.point,d.boundary));
        close(d.gap,d.distance-r.diameter/2);close(d.margin,d.gap-rule.minGap);
        const j=d.segment;
        assert.ok(Number.isInteger(j)&&j>=1&&j<path.length);
        close(distance(path[j-1],d.point)+distance(d.point,path[j]),distance(path[j-1],path[j]));
      }
    }
    for(const key of ['loop-check.csv','loop-pairs.csv','wire-loops.csv','sweep-check.csv','spacing-check.csv','projection-check.csv','wires.csv'])
      assert.equal(files[key],old[key],key);
    assert.deepEqual(original,p);
  }
});

test('结构示例 · 线弧已合格时仍能独立检出 B17B 与盖板及禁入盒的两项冲突',()=>{
  const files=artifacts(sample()),report=reportOf(files),s=report.space;
  assert.deepEqual([report.loops.summary.ok,report.sweep.summary.ok,report.spacing.summary.ok],[30,30,30]);
  const {total,ok,errors,unknowns,structures,checks,checked,failed,unknown,omitted}=s.summary;
  assert.deepEqual([total,ok,errors,unknowns,structures,checks,checked,failed,unknown,omitted],[30,29,1,0,3,90,90,2,0,0]);
  assert.deepEqual(report.issues.map(i=>[i.code,i.wires]),[['SPACE_LID',['B17B']],['SPACE_KEEPOUT',['B17B']]]);
  const top=detail(s,'LID'),rib=detail(s,'K17'),r=wire(s.rows);
  assert.deepEqual([top.face,top.distance,top.gap,top.margin],['zMax',14,4,-8]);
  assert.deepEqual([rib.face,rib.segment,r.nearest,r.peer,r.violations],['box',2,'K17','K17',2]);
  close(rib.distance,5.5602931753);close(rib.gap,-4.4397068247);close(rib.margin,-12.4397068247);
  assert.equal(wire(records(files['bonding.csv'])).issueCodes,'SPACE_LID|SPACE_KEEPOUT');
  const fixed=reportOf(artifacts(sample('ok'))).space;
  assert.equal(fixed.summary.ok,30);
  close(detail(fixed,'K17').gap,16.9120381714);
  assert.equal(detail(fixed,'LID').gap,34);
});

test('结构缺值 · 仅禁入盒 zMin 待定，涉及它的 30 项不填净距或最近点，其他 60 项照常计算',()=>{
  const files=artifacts(sample('missing')),s=reportOf(files).space;
  assert.deepEqual([s.summary.ok,s.summary.errors,s.summary.unknowns,s.summary.checked,s.summary.unknown],[0,0,30,60,30]);
  const pending=records(files['space-details.csv']).filter(r=>r.status==='unknown');
  assert.equal(pending.length,30);
  for(const d of pending){
    assert.deepEqual([d.id,d.required],['K17','8']);
    for(const k of ['point','boundary','segment','face','distance','gap','margin'])assert.equal(d[k],'');
  }
  assert.equal(wire(s.rows).peer,'LID');
  assert.equal(detail(s,'LID').gap,34);
});

test('结构导出 · 仅稳定化派生距离和对应点，完整保留输入精度、阈值及判定',()=>{
  const p=sample(),rule=p.packageSpace[2];
  rule.zMin=234.1234567890123;rule.minGap=8.3234567890123;
  const g=assessProject(p).geometry.space,copy=structuredClone(g),report=reportOf(artifacts(p)).space;
  const raw=detail(g,'K17'),out=detail(report,'K17');
  assert.deepEqual(report.rules[2],rule);
  assert.equal(out.required,rule.minGap);
  assert.equal(out.status,raw.status);
  for(const k of ['distance','gap','margin'])assert.equal(out[k],Number(raw[k].toFixed(10)));
  for(const k of ['point','boundary'])assert.deepEqual(out[k],raw[k].map(x=>Number(x.toFixed(10))));
  spaceCheckCSV(g);spaceDetailsCSV(g);spaceForFile(g);
  assert.deepEqual(g,copy);
});

test('结构明细 · 超过 8192 项后仍统计并能复查尾部冲突和最近点',()=>{
  const wires=Array.from({length:33},(_,i)=>({wire:'W'+i,pad:'P'+i,pin:String(i),x1:0,x2:100,y1:40*i,y2:40*i}));
  const loops={rows:wires.map(w=>({...w,dieZ:0,landZ:0,path:[[0,w.y1,0],[50,w.y1,10],[100,w.y1,0]]}))};
  const g={wires,loops,spacing:{rows:wires.map(({wire})=>({wire,diameter:10,minGap:4}))}};
  const packageSpace=normalizePackageSpace([{...body,xMin:-2000,xMax:2000,yMin:-2000,yMax:2000},lid,
    ...Array.from({length:253},(_,i)=>({...box,id:'K'+i,xMin:400,xMax:500})),
    {...box,id:'last',xMin:50,xMax:51,yMin:1280,yMax:1281,zMin:10,zMax:15}]);
  g.space=inspectSpace({packageSpace},g,{eps:1e-7,emit:()=>{},pairRoom:()=>true,show:String});
  const s=spaceForFile(g.space),details=records(spaceDetailsCSV(g.space));
  assert.deepEqual([s.summary.checks,s.summary.checked,s.summary.failed,s.summary.omitted],[8448,8448,1,256]);
  assert.equal(s.details.length,8192);assert.equal(details.length,8192);
  assert.ok(details.every(q=>q.status==='ok'));
  assert.deepEqual([s.rows[32].peer,s.rows[32].margin,s.summary.minMargin],['last',-7.5,-7.5]);
  const last=spaceDetail(g,'W32','last');
  assert.deepEqual([last.status,last.distance,last.gap],['error',0,-5]);
  assert.deepEqual(last.point,last.boundary);
});

test('结构 SVG · 每线含结构编号和净空余量，缺失资料时优先显示未核对项',()=>{
  for(const mode of ['edge','ok','missing']){
    const files=artifacts(sample(mode)),s=reportOf(files).space,svg=files['space.svg'];
    assert.doesNotMatch(svg,/undefined|NaN|Infinity|<script/);
    const cards=svg.split('<g transform=').slice(1);
    assert.equal(cards.length,30);
    assert.equal(svg.match(/class="spaceDrawing"/g)?.length,30);
    for(const [i,r] of s.rows.entries()){
      const card=cards[i],id=r.status==='unknown'?'K17':r.peer,d=detail(s,id,r.wire);
      assert.ok(card.includes(r.wire+' / '+id));
      assert.ok(card.includes('>'+({ok:'通过',error:'冲突',unknown:'待定'})[r.status]+'<'));
      assert.ok(card.includes('最大线径 '+fmt(r.diameter)+'     净空要求 '+fmt(d.required)+'     余量 '+fmt(d.margin)+' µm'));
      if(r.status==='unknown')assert.match(card,/净空待核对/);
    }
  }
});

function fixture(t){
  const root=realpathSync(tmpdir()),work=mkdtempSync(join(root,'pinplan-space-'));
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


test('结构 CLI · 缺少线弧、非法输入、重复参数或资料不全时拒绝调整，不写出目录',t=>{
  const {run,put,work}=fixture(t),help=run(0,'--help').stdout;
  assert.match(help,/--package-space/);assert.match(help,/--fit-loop/);
  const {packageSpace,...legacy}=sample(),{wireLoops,...prior}=legacy;
  put('prior.json',JSON.stringify(prior));put('legacy.json',JSON.stringify(legacy));
  put('rules.csv',spaceCSV(packageSpace));put('partial.csv',spaceCSV(sample('missing').packageSpace));
  put('bad.csv',Buffer.from([0xc3,0x28]));put('wrong.csv','id,kind\nC,cavity');
  const before=readdirSync(work);
  const check=(...args)=>run(1,'--project','legacy.json','--out','blocked',...args).stderr;
  assert.match(run(1,'--project','prior.json','--package-space','rules.csv','--out','blocked').stderr,/--wire-loops/);
  assert.match(check('--package-space','bad.csv'),/UTF-8/);
  assert.match(check('--package-space','wrong.csv'),/cavity.*lid/);
  assert.match(check('--package-space','rules.csv','--package-space','rules.csv'),/重复/);
  assert.match(check('--package-space','partial.csv','--fit-loop','B17B'),/未核对/);
  assert.deepEqual(readdirSync(work),before);
});

test('结构 CLI · 同时导入线弧和结构，52 项输出可回读，调整和独立替换保留输入',t=>{
  const {put,read,run}=fixture(t),p=sample('edge'),{wireLoops,packageSpace,...prior}=p;
  const original=JSON.stringify(prior),csv='\uFEFF'+spaceCSV(packageSpace);
  put('prior.json',original);put('线弧.csv',loopCSV(wireLoops));put('结构 A.csv',csv);
  const args=['--project','prior.json','--wire-loops','线弧.csv'];
  assert.doesNotMatch(run(0,...args).stdout,/封装结构 ·/);
  const conflict=run(2,...args,'--package-space','结构 A.csv','--out','edge').stdout;
  assert.match(conflict,/封装结构 · 通过 29\/30 · 冲突 1 · 待定 0 · 结构 3 项 · 核对覆盖 90\/90 项 · 超限 2 项/);
  for(const [name,data] of Object.entries(artifacts(p)))assert.ok(read('edge/'+name)===data,name);
  const fixed=run(0,'--project','edge/project.json','--fit-loop','B17B','--out','fixed').stdout;
  assert.match(fixed,/已调整三维线弧 · B17B/);
  assert.match(fixed,/封装结构 · 通过 30\/30 · 冲突 0 · 待定 0 · 结构 3 项 · 核对覆盖 90\/90 项/);
  assert.deepEqual(JSON.parse(read('fixed/project.json')),sample('ok'));
  assert.equal(read('fixed/package-space.csv'),read('edge/package-space.csv'));
  const missing=sample('missing').packageSpace;
  put('missing.csv',spaceCSV(missing));
  const partial=run(3,'--project','fixed/project.json','--package-space','missing.csv','--out','partial').stdout;
  assert.match(partial,/封装结构 · 通过 0\/30 · 冲突 0 · 待定 30 · 结构 3 项 · 核对覆盖 60\/90 项/);
  assert.deepEqual(JSON.parse(read('partial/project.json')),{...sample('ok'),packageSpace:missing});
  assert.equal(read('prior.json'),original);assert.equal(read('结构 A.csv'),csv);
});
