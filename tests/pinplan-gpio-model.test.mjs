import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { prepareGpioModel, gpioQueryExample, gpioModelFiles } from '../tools/pinplan/io-gpio-model.mjs';

const root=fileURLToPath(new URL('../tools/pinplan/',import.meta.url));
const file=k=>JSON.parse(readFileSync(join(root,'examples',k),'utf8'));
const catalog=file('gpio-corners.json'),model=await prepareGpioModel(catalog);
const lookup=(arc,slewNs,loadPf,corner=catalog.rows[0].id)=>model.query({schema:'pinplan-gpio-query/1',corner,arc,slewNs,loadPf});
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-11,a+' vs '+b);
test('模型版本锁定、异步读取快照隔离、错误条件拒绝与输出边界',async()=>{
 const testData=structuredClone(catalog),job=prepareGpioModel(testData);
 testData.rows[0].arcs.tx0.rise[0][0]=42;
 const safe=await job;
 await assert.rejects(prepareGpioModel(testData),/随附版本/);
 const sample=gpioQueryExample();
 assert.deepEqual(file('gpio-query.json'),sample);
 for(const bad of [{slewNs:'0.3'},{loadPf:-1},{arc:'tx2'},{corner:'SS'},{foo:'bar'},{schema:'2'},{slewNs:NaN}]){
  assert.throws(()=>safe.query({...sample,...bad}));
 }
 const report=safe.query(sample);
 assert.equal(report.dontUse,true);assert.equal(report.scope,'liberty-model');
 assert.equal(report.rows.length,19);
 assert.equal(report.selected.points.length,4);assert.equal(report.selected.kind,'bilinear');
 close(report.selected.riseNs,3.965529069799447);close(report.selected.fallNs,4.09825675616747);
 report.selected.points[0].riseNs=50;report.selected.padLevels.vil=-1;
 assert.deepEqual(safe.query(sample),model.query(sample));
});
test('3,458 个模型表节点读取与限制分类，保留原始非单调延迟',()=>{
 let samples=0,limited=0;
 for(const r of catalog.rows)for(const arc of catalog.arcs){
  const a=r.arcs[arc.id];
  for(const [i,x] of a.slew.entries())for(const [j,y] of a.load.entries()){
   const p=lookup(arc.id,x,y,r.id).selected;samples++;
   assert.equal(p.kind,'node');assert.equal(p.riseNs,a.rise[i][j]);assert.equal(p.fallNs,a.fall[i][j]);
   assert.deepEqual(p.points.map(t=>[t.row,t.column,t.weight]),[[i+1,j+1,1]]);
   const over=x>r.pins[arc.from].maxTransition||y>r.pins[arc.to].maxCap;
   assert.equal(p.status,over?'limited':'model');
   if(over){limited++;assert.equal(arc.id,'rx')}
  }
 }
 assert.equal(samples,3458);assert.equal(limited,728);
 const rise=t=>lookup('tx1',t,551.207,'ff_ss_n40C_1v95_1v65').selected.riseNs;
 assert.ok(rise(1.25)>rise(1.5));
});
test('只在轴内按物理值插值，超引脚限值的参与点排除在最大值之外',()=>{
 const y=lookup('tx0',0.01,1.117215);
 assert.equal(y.selected.kind,'outside');assert.equal(y.selected.riseNs,null);
 assert.ok(y.summary.model>0&&y.summary.outside>0);
 const z=lookup('rx',25,0.672007).selected;
 assert.equal(z.kind,'linear');assert.deepEqual(z.flags,['GRID_LIMIT']);
 close(z.riseNs,5.915506222715258);close(z.fallNs,7.295572974221423);
 assert.deepEqual(lookup('rx',25,0.616004).selected.flags,[]);
 assert.ok(lookup('rx',25.001,0.616004).selected.flags.includes('SLEW_LIMIT'));
 const empty=lookup('rx',1501,0.001);
 assert.equal(empty.summary.outside,19);assert.equal(empty.summary.maxRise,null);
 assert.ok(empty.rows.every(t=>!t.points.length&&t.fallNs===null));
 const mixed=lookup('rx',10,0.8);
 const good=mixed.rows.filter(t=>t.status==='model');
 assert.ok(good.length&&mixed.summary.limited);
 assert.equal(mixed.summary.maxFall.ns,Math.max(...good.map(t=>t.fallNs)));
 assert.ok(mixed.rows.every(r=>r.loadPf===0.8&&r.slewNs===10));
});
test('时序查询文件和单独 CLI，报告表外与受限退出码，不覆盖既有结果',()=>{
 const dir=mkdtempSync(join(tmpdir(),'pinplan-gpio-'));
 try{
  const args=['io-cli.mjs','--gpio-library','examples/gpio-corners.json','--query',join(dir,'query.json')];
  for(const [k,q,code] of [['match',gpioQueryExample(),0],['limited',lookup('rx',25,0.672007).query,3],['range',lookup('tx0',0.01,1).query,3],['bad',{...gpioQueryExample(),loadPf:-1},1]]){
   writeFileSync(args.at(-1),JSON.stringify(q));
   const command=()=>spawnSync(process.execPath,[...args,'--out',join(dir,k)],{cwd:root,encoding:'utf8'});
   assert.equal(command().status,code,k);
   if(code===1){assert.equal(existsSync(join(dir,k)),false);continue}
   assert.equal(command().status,1);
   const fields=gpioModelFiles(model.query(q));
   for(const [name,text] of Object.entries(fields))assert.equal(readFileSync(join(dir,k,name),'utf8'),text);
   assert.equal(fields['gpio-delays.csv'].trim().split('\r\n').length,20);
  }
 }finally{rmSync(dir,{recursive:true,force:true})}
});
