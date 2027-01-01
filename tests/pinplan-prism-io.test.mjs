import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, realpathSync, rmSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { prismExample,spaceExample } from '../tools/pinplan/examples.mjs';
import { normalizeProject } from '../tools/pinplan/inputs.mjs';
import { normalizePackageSpace,parseSpaceCSV,spaceCSV } from '../tools/pinplan/space-input.mjs';
import { normalizeRegions } from '../tools/pinplan/region-input.mjs';
import { spaceForFile } from '../tools/pinplan/space-output.mjs';
import { assessProject } from '../tools/pinplan/checks.mjs';
import { artifacts } from '../tools/pinplan/outputs.mjs';

const dir=fileURLToPath(new URL('../tools/pinplan/',import.meta.url));
const source=['bridge-multi.tsv','openings.csv'].map(f=>readFileSync(join(dir,'examples',f),'utf8'));
const sample=mode=>prismExample(...source,mode);
const reportOf=files=>JSON.parse(files['report.json']);
const originalHeader='id,kind,xMin,xMax,yMin,yMax,zMin,zMax,minGap,source';
const header=originalHeader.replace('source','angle,points,source');
const base=[{id:'C',kind:'cavity',xMin:-100,xMax:100,yMin:-80,yMax:80,zMin:-20,minGap:0},
  {id:'L',kind:'lid',zMax:300,minGap:8}];
const rect={id:'R',kind:'rotated',xMin:-30,xMax:10,yMin:0,yMax:20,zMin:50,zMax:80,minGap:2.5,angle:-22.5};
const shape=[[-4,-3],[6,-3],[6,5],[2,5],[2,1],[-4,1]];
const poly={id:'P',kind:'prism',zMin:-5,zMax:10,minGap:0,points:shape,source:'规范 A, "测试"  Rev 2'};
const normalized=r=>normalizePackageSpace([...base,r]).at(-1);
const csvRow=(line,cols='id,kind,angle,points')=>parseSpaceCSV(cols+'\nC,cavity,,\nL,lid,,\n'+line).at(-1);
const ring=n=>Array.from({length:n},(_,i)=>[Math.cos(2*Math.PI*i/n),Math.sin(2*Math.PI*i/n)]);
const close=(a,b)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<1e-8,a+' ≠ '+b);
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


test('结构表兼容 · 旧工程和旧表保留 1.5 的字段与顺序，移除最后一个扩展类型后恢复旧列',()=>{
  const legacy=spaceExample(...source,'ok'),old=legacy.packageSpace,files=artifacts(legacy);
  assert.equal(Object.keys(files).length,52);
  assert.equal(files['package-space.csv'].split('\r\n')[0],originalHeader);
  assert.deepEqual(normalizeProject(JSON.parse(files['project.json'])),legacy);
  assert.deepEqual(parseSpaceCSV(files['package-space.csv']),old);
  for(const r of old)assert.deepEqual(Object.keys(r),originalHeader.split(','));
  const wide=normalizePackageSpace(old.map(r=>({...r,angle:null,points:null})));
  assert.deepEqual(wide,old);
  const extended=normalizePackageSpace([...old,rect,poly]);
  assert.deepEqual(extended.slice(0,3),old);
  assert.equal(spaceCSV(extended.slice(0,3)),files['package-space.csv']);
  assert.equal(spaceCSV(extended).split('\r\n')[0],header);
  assert.ok(!Object.hasOwn(extended.at(-2),'points'));
  assert.ok(!Object.hasOwn(extended.at(-1),'angle'));
  assert.deepEqual(Object.values(extended.at(-1)).slice(2,6),[null,null,null,null]);
});

test('旋转盒与棱柱输入 · 支持中文表头、角度单位、BOM、TSV、带引号的来源和数值字符串',()=>{
  const canonical=normalizePackageSpace([...base,rect,poly]);
  const converted=normalizePackageSpace([...base,{...rect,angle:'-22.5°'},
    {...poly,points:poly.points.map(p=>p.map(String))}]);
  assert.deepEqual(converted,canonical);
  assert.deepEqual(parseSpaceCSV(spaceCSV(canonical)),canonical);
  assert.equal(spaceCSV(canonical).split('\r\n')[3],'R,rotated,-30,10,0,20,50,80,2.5,-22.5,,');
  assert.equal(spaceCSV(canonical).split('\r\n')[4],'P,prism,,,,,-5,10,0,,-4 -3|6 -3|6 5|2 5|2 1|-4 1,"规范 A, ""测试""  Rev 2"');
  const csv='\uFEFF结构编号\t类型\t最小X\tX上界\tY下限\tY最大值\tZ下限（μm）\tZ上限\t最小净距_um\t旋转角度（°）\t顶点（微米）\t来源\n'+
    'C\t腔体\t-100\t100\t-80\t80\t-20 µm\t\t0\t\t\t\nL\tLID\t\t\t\t\t\t300\t8\t\t\t\n'+
    'R\t旋转禁入盒\t-30\t10\t0\t20\t50\t80\t2.5\t-22.5 deg\t\t\n'+
    'P\t多边形棱柱\t\t\t\t\t-5\t10\t0\t\t-4 -3 | 6 -3 | 6 5|2 5|2 1|-4 1\t"规范 A, ""测试""  Rev 2"';
  assert.deepEqual(parseSpaceCSV(csv),canonical);
  const copy=structuredClone(poly),saved=structuredClone(copy);
  const r=normalized(copy);
  r.points[0][0]=42;
  assert.deepEqual(copy,saved);
});

test('旋转角度 · 零是已知，含正负 360° 边界，拒绝角度外的单位、越界及无效数值',()=>{
  for(const [input,want] of [['-360°',-360],['+360 DEG',360],['0',0],['-0',0],['-1.5e2度',-150],[0,0],[360,360],[-360,-360]]){
    assert.equal(normalized({...rect,angle:input}).angle,want);
    assert.equal(csvRow('R,rotated,'+input+',','id,kind,angle_deg,points').angle,want);
  }
  for(const v of [360.00001,-361,'2 µm','1e-999','1e999','+1+2','1rad','0x10','1_000','1\t0','\u200B0',true,{},[],NaN,Infinity])
    assert.throws(()=>normalized({...rect,angle:v}),/angle/);
  assert.throws(()=>csvRow('R,rotated,15,','id,kind,angle_um,points'),/未知列/);
  assert.throws(()=>csvRow('R,rotated,15,','id,kind,angle,角度'),/重复表头/);
});

test('缺值与不适用字段 · 未知角度和整组未知顶点保留 null，禁止跨类型混用',()=>{
  for(const [kind,k] of [['rotated','angle'],['prism','points']]){
    const empty=normalized({id:'U',kind});
    assert.equal(empty[k],null);
    assert.equal(empty.minGap,null);
    assert.equal(empty.zMin,null);assert.equal(empty.zMax,null);
    assert.deepEqual(csvRow('U,'+kind+',,'),empty);
    assert.deepEqual(parseSpaceCSV('id,kind\nC,cavity\nL,lid\nU,'+kind).at(-1),empty);
    assert.equal(spaceCSV([...base,empty]).split('\r\n')[0],header);
  }
  for(const k of ['xMin','xMax','yMin','yMax','angle'])
    assert.throws(()=>normalized({...poly,[k]:0}),new RegExp(k));
  assert.throws(()=>normalized({...rect,points:shape}),/points/);
  for(const kind of ['cavity','lid','keepout'])for(const [key,v] of [['angle',0],['points',shape]])
    assert.throws(()=>normalized({id:'X',kind,[key]:v}),new RegExp(key));
  assert.throws(()=>csvRow('P,prism,0,0 0|1 0|0 1'),/angle/);
  assert.throws(()=>csvRow('R,rotated,,0 0|1 0|0 1'),/points/);
  for(const row of [rect,poly]){
    assert.throws(()=>normalized({...row,zMax:row.zMin}),/zMin.*zMax/);
    assert.throws(()=>normalized({...row,minGap:-1}),/minGap/);
    assert.throws(()=>normalized({...row,source:'＝1'}),/source/);
    assert.throws(()=>normalized({...row,angleRad:0}),/未知字段/);
  }
});

test('绝对顶点 · 任意绕向的凹多边形、同向共线和一次显式闭合可规范化，限制为 3 至 64 个顶点',()=>{
  const many=ring(64),collinear=[[0,0],[1,0],[2,0],[0,1]];
  for(const points of [[[0,0],[2,0],[0,1]],shape,shape.toReversed(),many,collinear,
    shape.map(([x,y])=>[9999999+x*.0001,9999999+y*.0001])]){
    const closed=[...points,points[0]];
    const normalizedRow=normalized({...poly,points:closed});
    assert.deepEqual(normalizedRow.points,points);
    assert.deepEqual(closed.at(-1),points[0]);
    assert.deepEqual(parseSpaceCSV(spaceCSV([...base,normalizedRow])).at(-1),normalizedRow);
  }
  const tooMany=ring(65);
  for(const points of [tooMany,[...tooMany,tooMany[0]]])assert.throws(()=>normalized({...poly,points}),/64/);
  // Region contours keep their own 128-vertex limit and required angle.
  assert.equal(normalizeRegions({keepouts:[{pin:'1',id:'K',points:ring(128)}]}).keepouts[0].points.length,128);
  assert.throws(()=>normalizeRegions({keepouts:[{pin:'1',id:'K',points:ring(129)}]}),/128/);
  assert.throws(()=>normalizeRegions({shapes:[{pin:'1',angle:null,points:[]}]}),/angle/);
});

test('绝对顶点 · 拒绝退化、自交、自接触、重复顶点、折返边、越界和部分缺值',()=>{
  for(const points of [[],{},'0 0|1 0|0 1',new Array(3),[[0,0],[1,1]],[[0,0],[2,0],[0,1,2]],
    [[0,0],[4,0],[1,0],[1,1]],[[0,0],[4,4],[0,4],[4,0]],[[0,0],[4,0],[4,4],[2,0],[0,4]],
    [[0,0],[2,2],[4,4]],[[0,0],[4,0],[4,4],[4,4],[0,4]],[[0,0],[4,0],[4,4],[0,0],[0,4]],
    [[0,0],[1,0],[1,1],[0,0],[0,0]],[[0,0],[0,1e-9],[2,2]],[[0,0],[3,0],[3,1e-9],[0,1e-9]]])
    assert.throws(()=>normalized({...poly,points}),/points/);
  for(const v of [null,undefined,'',' ',false,'1nm','1e-999','1e999',NaN,Infinity,10000001,-10000001,'=1+1',[],{}])
    assert.throws(()=>normalized({...poly,points:[[v,0],[4,0],[0,4]]}),/points/);
  for(const v of ['0 0|1 0|0 1|','0 0||1 0|0 1','0 0|1 0|0','0 0 0|1 0|0 1','0 0|1 0|0 1\u200B','0 0|2 2|0 2|2 0'])
    assert.throws(()=>csvRow('P,prism,,'+v));
});

test('扩展结构导出 · 三组示例均可重建原 52 项，30 根线和 120 项结构明细与 JSON 逐字段对应',()=>{
  for(const mode of ['edge','ok','missing']){
    const p=sample(mode),{packageSpace,...legacy}=p;
    packageSpace.find(r=>r.kind==='prism').source=poly.source;
    packageSpace.reverse();
    const original=structuredClone(p),files=artifacts(p),old=artifacts(legacy),report=reportOf(files);
    assert.equal(Object.keys(files).length,52);
    const restored=normalizeProject(JSON.parse(files['project.json']));
    assert.deepEqual(restored,original);
    assert.deepEqual(artifacts(restored),files);
    assert.deepEqual(parseSpaceCSV(files['package-space.csv']),packageSpace);
    assert.equal(files['package-space.csv'].split('\r\n')[0],header);
    assert.equal(report.tool,'PinPlan 2.7.0');
    const {units,scope,...s}=report.space;
    assert.equal(units,'µm');assert.match(scope,/旋转/);assert.match(scope,/棱柱/);
    assert.deepEqual(s.rules,packageSpace);
    const review=assessProject(p);
    assert.deepEqual(report.issues,review.issues);
    assert.deepEqual(s,spaceForFile(review.geometry.space));
    const rows=records(files['space-check.csv']),details=records(files['space-details.csv']);
    assert.equal(rows.length,30);
    assert.equal(new Set(rows.map(r=>r.wire)).size,30);
    assert.equal(details.length,120);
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
    const svg=files['space.svg'];
    assert.doesNotMatch(svg,/undefined|NaN|Infinity|<script/);
    assert.equal(svg.match(/class="spaceDrawing"/g)?.length,30);
    assert.ok(svg.includes(mode==='missing'?'B17B / P17':'B17B / R17'));
    for(const key of ['loop-check.csv','loop-pairs.csv','wire-loops.csv','sweep-check.csv','spacing-check.csv','projection-check.csv','wires.csv'])
      assert.equal(files[key],old[key],key);
    assert.deepEqual(original,p);
  }
});

test('旋转盒与凹棱柱 · 同一线两段分别接近两个侧面，调整前后输出保留段号、边号和余量',()=>{
  for(const mode of ['edge','ok']){
    const files=artifacts(sample(mode)),report=reportOf(files),s=report.space,conflict=mode==='edge';
    assert.deepEqual([report.loops.summary.ok,report.sweep.summary.ok,report.spacing.summary.ok],[30,30,30]);
    assert.deepEqual([s.summary.structures,s.summary.checked,s.summary.failed,s.summary.errors],[4,120,conflict?2:0,conflict?1:0]);
    const r=s.rows.find(t=>t.wire==='B17B');
    assert.deepEqual(r.codes,conflict?['SPACE_ROTATED','SPACE_PRISM']:[]);
    assert.equal(records(files['bonding.csv']).find(t=>t.wire===r.wire).issueCodes,r.codes.join('|'));
    for(const [id,segment,before,after] of [['R17',2,-1.6617992536,20.1145388829],['P17',1,1.9054756547,23.3691868130]]){
      const d=s.details.find(t=>t.wire===r.wire&&t.id===id);
      assert.deepEqual([d.segment,d.face,d.required],[segment,'side:3',8]);
      close(d.gap,conflict?before:after);
      close(d.margin,d.gap-8);
      assert.equal(d.status,conflict?'error':'ok');
    }
  }
});

test('结构缺值 · 缺少旋转角度或整组顶点时只有相关 30 项待定，不填虚构坐标与距离',()=>{
  for(const [id,key] of [['R17','angle'],['P17','points']]){
    const p=sample('ok');
    p.packageSpace.find(t=>t.id===id)[key]=null;
    const files=artifacts(p),s=reportOf(files).space;
    assert.deepEqual([s.summary.ok,s.summary.errors,s.summary.unknowns,s.summary.checked,s.summary.unknown],[0,0,30,90,30]);
    const unknown=records(files['space-details.csv']).filter(d=>d.status==='unknown');
    assert.equal(unknown.length,30);
    for(const d of unknown){
      assert.deepEqual([d.id,d.required],[id,'8']);
      for(const k of ['point','boundary','segment','face','distance','gap','margin'])assert.equal(d[k],'');
    }
    assert.equal(parseSpaceCSV(files['package-space.csv']).find(t=>t.id===id)[key],null);
  }
});

test('导出精度 · 角度、绝对顶点和原限值保留输入精度，导出过程不改原工程',()=>{
  const p=sample(),r=p.packageSpace.find(t=>t.kind==='rotated'),q=p.packageSpace.find(t=>t.kind==='prism');
  r.angle=-30.12345678901234;r.minGap=8.12345678901234;q.points[0][0]=1165.1234567890123;
  const saved=structuredClone(p),files=artifacts(p);
  assert.deepEqual(parseSpaceCSV(files['package-space.csv']),p.packageSpace);
  assert.deepEqual(reportOf(files).space.rules,p.packageSpace);
  assert.deepEqual(p,saved);
});

function fixture(t){
  const root=realpathSync(tmpdir()),work=mkdtempSync(join(root,'pinplan-prism-'));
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


test('扩展结构 CLI · 非法角度、自交或混用字段均须报错，拒绝在限值不全时调整',t=>{
  const {run,put,work}=fixture(t),help=run(0,'--help').stdout;
  assert.match(help,/rotated/);assert.match(help,/prism/);assert.match(help,/angle,points/);
  const {packageSpace,...legacy}=sample();
  put('prior.json',JSON.stringify(legacy));
  put('bad-angle.csv','id,kind,angle\nC,cavity,\nL,lid,\nR,rotated,-361');
  put('bad-poly.csv','id,kind,points\nC,cavity,\nL,lid,\nP,prism,0 0|2 2|0 2|2 0');
  put('mixed.csv','id,kind,xMin\nC,cavity,\nL,lid,\nP,prism,0');
  packageSpace.find(r=>r.kind==='prism').points=null;
  put('partial.csv',spaceCSV(packageSpace));
  const before=readdirSync(work);
  const check=(name,...args)=>run(1,'--project','prior.json','--package-space',name,'--out','blocked',...args).stderr;
  assert.match(check('bad-angle.csv'),/angle/);
  assert.match(check('bad-poly.csv'),/自交/);
  assert.match(check('mixed.csv'),/xMin/);
  assert.match(check('partial.csv','--fit-loop','B17B'),/未核对/);
  assert.deepEqual(readdirSync(work),before);
});

test('扩展结构 CLI · 单独加载结构表与完整工程一致，调整和独立替换保留输入及既有导出数量',t=>{
  const {put,read,run}=fixture(t),p=sample('edge'),{packageSpace,...prior}=p;
  const original=JSON.stringify(prior),csv='\uFEFF'+spaceCSV(packageSpace);
  put('prior.json',original);put('结构 A.csv',csv);
  const conflict=run(2,'--project','prior.json','--package-space','结构 A.csv','--out','edge').stdout;
  assert.match(conflict,/核对覆盖 120\/120 项 · 超限 2 项/);
  assert.match(conflict,/SPACE_ROTATED/);assert.match(conflict,/SPACE_PRISM/);
  for(const [name,data] of Object.entries(artifacts(p)))assert.ok(read('edge/'+name)===data,name);
  const fixed=run(0,'--project','edge/project.json','--fit-loop','B17B','--out','fixed').stdout;
  assert.match(fixed,/已调整三维线弧 · B17B/);
  assert.match(fixed,/核对覆盖 120\/120 项 · 超限 0 项/);
  assert.deepEqual(JSON.parse(read('fixed/project.json')),sample('ok'));
  assert.equal(read('fixed/package-space.csv'),read('edge/package-space.csv'));
  const missing=sample('missing').packageSpace;
  put('missing.csv',spaceCSV(missing));
  const partial=run(3,'--project','fixed/project.json','--package-space','missing.csv','--out','partial').stdout;
  assert.match(partial,/核对覆盖 90\/120 项 · 超限 0 项 · 资料不全 30 项/);
  assert.deepEqual(JSON.parse(read('partial/project.json')),{...sample('ok'),packageSpace:missing});
  assert.equal(read('prior.json'),original);assert.equal(read('结构 A.csv'),csv);
});
