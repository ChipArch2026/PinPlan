import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync,readFileSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { normalizeProject } from '../tools/pinplan/inputs.mjs';
import { normalizePolicy,policyCSV,parsePolicyCSV } from '../tools/pinplan/policy.mjs';
import { assessProject,suggest,padMatcher } from '../tools/pinplan/checks.mjs';
import { powerExample,bondExample,example } from '../tools/pinplan/examples.mjs';
import { planSupplies } from '../tools/pinplan/supply.mjs';
import { artifacts } from '../tools/pinplan/outputs.mjs';

const rail=()=>powerExample().policy.rails[0];
test('声明表 UTF-8 BOM、TSV、带引号的单字段与全量 JSON 往返',()=>{
 const p=powerExample();
 for(const [k,rows] of Object.entries(p.policy)){
  const s=policyCSV(k,rows);
  assert.deepEqual(parsePolicyCSV(k,'\uFEFF'+s),rows);
  assert.deepEqual(parsePolicyCSV(k,s.replaceAll(',','\t')),rows);
  assert.deepEqual(parsePolicyCSV(k,s.replaceAll('VDD18,','"VDD18",')),rows);
  assert.deepEqual(parsePolicyCSV(k,policyCSV(k,[])),[]);
 }
 assert.deepEqual(normalizeProject(JSON.parse(artifacts(p)['project.json'])),p);
});
test('旧版工程不添加任何默认供电要求或额外输出',()=>{
 for(const p of [bondExample(),example(),example(1)]){
  assert.ok(!('policy' in normalizeProject(p)));
  assert.ok(!('planning' in assessProject(p)));
  assert.ok(!('budget.csv' in artifacts(p)));
 }
});
test('错列、额外字段、重复名称、空端口和非法索引拒绝解析',()=>{
 assert.throws(()=>parsePolicyCSV('paths','port,clamp,supply,ground\ns,x,y'));
 assert.throws(()=>parsePolicyCSV('zones','side,side,from,to'));
 assert.throws(()=>normalizePolicy({rails:[{...rail(),limt:42}]}));
 assert.throws(()=>normalizePolicy({rails:[rail(),{...rail(),ports:[],slots:[]}]}));
 assert.throws(()=>normalizePolicy({rails:[{...rail(),ports:['']}] }));
 assert.throws(()=>normalizePolicy({rails:[{...rail(),ports:['abc[-2]']}] }));
 assert.throws(()=>normalizePolicy({rails:new Array(4097)}));
 assert.throws(()=>normalizePolicy({rails:[{...rail(),sides:'EE'}]}));
});
test('相同端口、备用脚不能跨网重复，脚号大小写归一化',()=>{
 const x={...rail(),net:'test',slots:['A1'],ports:['x']};
 assert.throws(()=>normalizePolicy({rails:[x,{...x,net:'y',slots:[]}]}));
 assert.throws(()=>normalizePolicy({rails:[x,{...x,net:'y',ports:['y'],slots:['a1']}]}));
 assert.throws(()=>normalizePolicy({paths:[{port:'a'},{port:'a'}]}));
});
test('不能把无穷、下溢、小数管脚数、布尔值或数字驱动单位当作有效限值',()=>{
 for(const [k,v] of [['limit',0],['load',-1],['limit','1e-500'],['limit','1.2mA'],['minPins',1.5],['minPins',true],['load',NaN],['load','0.0000007'],['voltage',Infinity],['voltage',0]]){
  assert.throws(()=>normalizePolicy({rails:[{...rail(),[k]:v}]}));
 }
 assert.throws(()=>normalizePolicy({rails:[{...rail(),kind:'ground'}]}));
 assert.equal(normalizePolicy({rails:[{...rail(),voltage:'-1.25'}]}).rails[0].voltage,'-1.25');
});
test('不能通过标识符注入 CSV 公式、标记、换行或假表头',()=>{
 for(const v of ['=1+1','-1','＋1','@a','a,b','<b>x</b>','a\nb','x|z']){
  assert.throws(()=>normalizePolicy({rails:[{...rail(),net:v}]}));
  assert.throws(()=>normalizePolicy({paths:[{port:'a',clamp:v}]}));
 }
 assert.throws(()=>parsePolicyCSV('constructor','a'));
});
test('闭区段拒绝交叠、倒置、同端点；不同边允许相同范围',()=>{
 const a={side:'N',kind:'analog',from:null,to:100};
 for(const b of [{from:100},{from:120,to:119},{from:-200,to:-100}])assert.throws(()=>normalizePolicy({zones:[a,{...a,to:null,...b}]}));
 assert.equal(normalizePolicy({zones:[a,{...a,side:'S'}]}).zones.length,2);
});
test('未声明或不匹配的备用管脚必须可见，不能通过猜测绑定',()=>{
 for(const [id,code] of [['021','RAIL_SLOT_UNKNOWN'],['16','RAIL_SLOT_TYPE'],['17','RAIL_SLOT_OCCUPIED']]){
  const p=powerExample();p.policy.rails[0].slots=[id];
  assert.ok(assessProject(p).issues.some(i=>i.code===code&&i.pins.includes(id)));
  assert.ok(!planSupplies(p).changes.some(c=>c.net==='VDD18'));
 }
});
test('具有显式分区的数字补位不得把数字信号放到模拟区',()=>{
 const p=powerExample(),q=p.ports[0],pin=p.pins[0];q.pin='';
 assert.equal(padMatcher(p)(q,pin),true);
 p.policy.zones[0].kind='analog';
 assert.equal(padMatcher(p)(q,pin),false);
 assert.notEqual(suggest(p).ports[0].pin,'1');
});
test('上游共用地网的待定会传递到 22 个信号，诊断保持单条',()=>{
 const p=powerExample(),{issues}=assessProject(p);
 const shared=issues.filter(i=>i.pathIndices?.length===22);
 assert.equal(shared.length,1);assert.equal(shared[0].pins.length,22);
 assert.ok(shared[0].ports.includes('ain_n')&&shared[0].ports.includes('irq'));
});
test('默认规划补入三根，15 个输出与物理规则可重新读入',()=>{
 const p=planSupplies(powerExample()).project,f=artifacts(p),report=JSON.parse(f['report.json']);
 assert.equal(Object.keys(f).length,15);
 assert.equal(report.issues.length,0);
 assert.deepEqual(report.planning.rails.map(r=>[r.required,r.assigned]),[[2,2],[2,2],[3,3]]);
 assert.equal(report.planning.paths.length,22);
 assert.ok(report.planning.paths.every(r=>r.status==='consistent'));
 assert.equal(report.bonding.summary.complete,29);
 assert.deepEqual(artifacts(JSON.parse(f['project.json'])),f);
 for(const key of ['paths','zones','rails'])assert.deepEqual(parsePolicyCSV(key,f[key+'.csv']),p.policy[key]);
});
test('本地 CLI 从独立表重载规则；初始不满足为 2，候选通过为 0，拒绝覆盖',()=>{
 const cwd=fileURLToPath(new URL('../tools/pinplan/',import.meta.url));
 const tmp=mkdtempSync(join(tmpdir(),'pinplan-power-')),out=join(tmp,'out');
 const run=(...args)=>spawnSync(process.execPath,['cli.mjs','--project','examples/power32.json',...args],{cwd,encoding:'utf8'});
 try{
  assert.equal(run().status,2);
  const c=run('--zones','examples/zones.csv','--paths','examples/paths.csv','--rails','examples/rails.csv','--plan-supplies','--out',out);
  assert.equal(c.status,0,c.stderr);
  assert.match(c.stdout,/29\/29/);
  assert.equal(run('--out',out).status,1);
  assert.equal(JSON.parse(readFileSync(join(out,'report.json'),'utf8')).issues.length,0);
  assert.equal(run('--rails','examples/zones.csv').status,1);
 }finally{rmSync(tmp,{force:true,recursive:true})}
});
