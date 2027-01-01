import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { evaluateIO } from '../tools/pinplan/io-design.mjs';
import { auditEsdLoops, esdLoopsExample } from '../tools/pinplan/io-esd-loops.mjs';

function example(name){
 const input=JSON.parse(readFileSync(new URL('../tools/pinplan/examples/'+name+'.json',import.meta.url),'utf8'));
 const p=evaluateIO(input).after.project,e=input.connections;
 return {p,e,s:esdLoopsExample(e)};
}
const source=example('domains32'),copy=()=>structuredClone(source);
const audit=({p,e,s})=>auditEsdLoops(p,e,s);
const row=(a,name='reset_n')=>a.rows.find(r=>r.port===name);
const has=(a,code,level='error')=>assert.ok(a.issues.some(q=>q.code==='ESDL_'+code&&q.level===level),JSON.stringify(a.issues.slice(0,3)));
const counts=r=>[r.summary.positive,r.summary.negative,r.summary.verified];
function reverse(b){
 [b.from,b.to]=[b.to,b.from];[b.fromPin,b.toPin]=[b.toPin,b.fromPin];
}
function assertNoFalseWitness(a){
 for(const r of a.rows){
  assert.equal(r.positivePath.length,r.positive==='ok'?2:0);
  assert.equal(r.negativePath.length,r.negative==='ok'?1:0);
  assert.equal(r.status==='ok',r.positive==='ok'&&r.negative==='ok');
 }
 assert.equal(a.summary.verified,a.rows.filter(t=>t.status==='ok').length);
}

test('分区和整圈示例都覆盖 22 个信号，正负路径严格使用同一实例的 47 个有向支路',()=>{
 for(const data of [copy(),example('ring32')]){
  const before=structuredClone(data),a=audit(data);
  assert.deepEqual(data,before);assert.deepEqual(a.issues,[]);
  assert.deepEqual(counts(a),[22,22,22]);assert.equal(a.summary.ports,22);
  assert.equal(a.summary.branches,47);assert.equal(a.summary.synthetic,true);
  assert.ok(a.notes.some(n=>n.includes('合成'))&&a.notes.some(n=>n.includes('签核')));
  const ids=new Map(data.s.branches.map(q=>[q.id,q]));
  assert.equal(ids.size,47);assertNoFalseWitness(a);
  for(const t of a.rows){
   const [upper,clamp,lower]=[...t.positivePath,...t.negativePath].map(id=>ids.get(id));
   const path=data.e.paths.find(q=>q.port===t.port),port=data.e.ports.find(q=>q.port===t.port);
   assert.deepEqual([t.pin,t.pad,t.signalNode],[port.pin,port.pad,port.node]);
   assert.deepEqual([upper.kind,clamp.kind,lower.kind],['upper','clamp','lower']);
   assert.ok([upper,clamp,lower].every(q=>q.instance===path.instance&&q.connected===true));
   assert.deepEqual([upper.from,upper.to,clamp.from,clamp.to,lower.from,lower.to],
    [t.signalNode,t.supplyNode,t.supplyNode,t.groundNode,t.groundNode,t.signalNode]);
   assert.deepEqual([upper.fromPin,upper.toPin,clamp.fromPin,clamp.toPin,lower.fromPin,lower.toPin],
    [path.signalPin,path.supplyPin,path.supplyPin,path.groundPin,path.groundPin,path.signalPin]);
  }
  assert.equal(row(a,'dout[0]').supplyNode,row(a,'ain_n').supplyNode);
  assert.notEqual(row(a,'dout[0]').positivePath[1],row(a,'ain_n').positivePath[1]);
  assert.deepEqual(row(a).positivePath,['DUP1','CL1']);
  assert.deepEqual(row(a).negativePath,['DLO1']);
  for(const k of ['instances','segments','ports','paths'])data.e[k].reverse();
  data.s.branches.reverse();assert.deepEqual(audit(data),a);
 }
});

test('逐支路删行、反向与明确断开，逐端口逐极性验证受影响范围',()=>{
 const original=audit(source),d=copy(),branches=d.s.branches;
 for(let i=0;i<branches.length;i++){
  const b=branches[i],dir=b.kind==='lower'?'negative':'positive',other=dir==='positive'?'negative':'positive';
  const affected=new Set(original.rows.filter(t=>t[dir+'Path'].includes(b.id)).map(t=>t.port));
  assert.ok(affected.size>0);
  for(const fault of ['missing','open','reverse']){
   if(fault==='missing')branches.splice(i,1);
   if(fault==='open')b.connected=false;
   if(fault==='reverse')reverse(b);
   const report=audit(d),level=fault==='missing'?'unknown':'error';
   has(report,{missing:'MISSING_BRANCH',open:'OPEN',reverse:'REVERSED'}[fault],level);
   assert.equal(report.issues.length,1);
   assert.equal(report.summary.verified,22-affected.size);assertNoFalseWitness(report);
   assert.equal(report.summary.errors,Number(level==='error'));
   assert.equal(report.summary.unknown,Number(level==='unknown'));
   for(const r of report.rows){
    assert.equal(r[dir],affected.has(r.port)?level:'ok',b.id+' '+fault+' '+r.port);
    assert.equal(r[other],'ok');
   }
   if(fault==='missing')branches.splice(i,0,b);
   if(fault==='open')b.connected=true;
   if(fault==='reverse')reverse(b);
  }
 }
 assert.deepEqual(d,source);
});

test('缺证与明确断开分别计数，声明表、连接记录和空模板都不能替代有向证据',()=>{
 for(const s of [null,undefined,{}]){
  const r=audit({...copy(),s});has(r,'MISSING','unknown');assert.deepEqual(counts(r),[0,0,0]);
  assert.equal(r.summary.errors,0);assertNoFalseWitness(r);
 }
 for(const e of [null,undefined,{}]){
  const r=audit({...copy(),e});has(r,'CONNECTIONS','unknown');assert.deepEqual(counts(r),[0,0,0]);
  assert.equal(r.summary.errors,0);assertNoFalseWitness(r);
 }
 const blank=copy();blank.s.branches=[];
 const pending=audit(blank);assert.equal(pending.summary.unknown,47);assert.equal(pending.summary.errors,0);
 assert.deepEqual(counts(pending),[0,0,0]);assertNoFalseWitness(pending);
 for(const k of ['connected','id','from','to','fromPin','toPin','instance','kind']){
  const d=copy();d.s.branches[0][k]=null;
  const r=audit(d);has(r,'INCOMPLETE','unknown');assert.equal(r.summary.errors,0);
  assert.equal(row(r).positive,'unknown');assert.equal(row(r).negative,'ok');assertNoFalseWitness(r);
  assert.deepEqual(counts(r),[21,22,21]);
 }
 const d=copy();d.s.branches[0].connected=false;d.s.branches[1].connected=null;
 const r=audit(d);has(r,'OPEN');has(r,'INCOMPLETE','unknown');
 assert.equal(row(r).positive,'error');assert.equal(row(r).negative,'unknown');assert.equal(row(r).status,'error');
 assert.deepEqual(counts(r),[21,21,21]);
});

test('拒绝越域、借用邻居或同电压钳位、伪节点、回到原点及同名端子',()=>{
 const mutations=[
  [0,{to:'DEMO.R.VDD33'},'NODE'],[0,{to:'DEMO.S.test_en'},'NODE'],
  [0,{from:'missing-node'},'NODE'],[0,{to:'DEMO.S.reset_n'},'LOOP'],
  [1,{from:'DEMO.R.VDD18'},'NODE'],[1,{toPin:'GND'},'LOOP'],
  [1,{fromPin:'SIG.test_en'},'TERMINAL'],[2,{to:'DEMO.S.reset_n'},'NODE'],
  [2,{fromPin:'alternate'},'TERMINAL'],[0,{instance:'CL_D33'},'INSTANCE'],
  [1,{toPin:'NO_SUCH_PIN'},'TERMINAL'],[0,{fromPin:'PWR',toPin:'SIG.reset_n'},'REVERSED'],
 ];
 for(const [index,patch,code] of mutations){
  const d=copy();Object.assign(d.s.branches[index],patch);
  const a=audit(d);has(a,code);assert.ok(a.summary.verified<22);assertNoFalseWitness(a);
 }
 const same=copy(),two=same.s.branches.find(s=>s.id==='CL2');
 two.instance='CL_A33';
 const borrowed=audit(same);has(borrowed,'DUPLICATE');assert.ok(borrowed.summary.verified<22);
 const spoof=copy(),upper=spoof.s.branches[0];
 upper.to='fake';spoof.s.branches.push({...upper,id:'FAKE',from:'fake',to:'DEMO.R.VDD18',fromPin:'X'});
 const bad=audit(spoof);has(bad,'NODE');has(bad,'UNEXPECTED');assertNoFalseWitness(bad);
});

test('正反支路并存、并联重复、重用器件 ID 或添加无关支路均不能获得有效路径',()=>{
 for(const patch of [{},{connected:false},{connected:null},{from:'DEMO.R.VDD18',to:'DEMO.S.reset_n',fromPin:'PWR',toPin:'SIG.reset_n'}]){
  const d=copy();d.s.branches.push({...d.s.branches[0],...patch,id:'EXTRA'});
  const a=audit(d);has(a,'DUPLICATE');assert.equal(row(a).positive,'error');assertNoFalseWitness(a);
 }
 const dup=copy();dup.s.branches[10].id=dup.s.branches[1].id;
 const a=audit(dup);has(a,'DUPLICATE_ID');assert.equal(a.summary.verified,0);
 const b=copy();b.s.branches.push({...b.s.branches[2],id:'EXTRA',instance:'not_declared'});
 const wrong=audit(b);has(wrong,'UNEXPECTED');assert.equal(wrong.summary.verified,0);
});

test('连接提取的真实分量、域隔断和实际端子独立约束支路，伪造一致的支路不能覆盖断网',()=>{
 const cases=[
  [e=>{e.paths[0].signalNode='FAKE'},'RNET_PATH_SIGNAL'],
  [e=>{e.paths[0].supplyNode='FAKE'},'RNET_PATH_SUPPLY'],
  [e=>{e.paths[0].groundNode='FAKE'},'RNET_PATH_GROUND'],
  [e=>{e.paths[0].instance='CL_UNKNOWN'},'RNET_CLAMP'],
  [e=>{e.paths[0].signalPin=e.paths[0].groundPin},'RNET_CONTACT'],
  [e=>{e.ports[0].node=e.ports[1].node},'RNET_SHORT'],
  [e=>{e.ports.find(q=>q.port==='VSS1').node='FLOAT'},'RNET_ISLAND'],
  [e=>{e.segments[0].through=false},'RNET_OPEN'],
  [e=>{e.segments.find(q=>!q.joined).joined=true},'RNET_BRIDGE'],
  [e=>{e.ports[0].pad=e.ports[1].pad},'RNET_STALE'],
  [e=>{e.instances.find(r=>r.role==='pad').x+=1},'RNET_PLACEMENT'],
  [e=>{e.paths.push({...e.paths[0]})},'RNET_DUPLICATE']
 ];
 for(const [mutate,code] of cases){
  const d=copy();mutate(d.e);d.s=esdLoopsExample(d.e);
  const a=audit(d);has(a,code);assert.ok(a.summary.verified<22);assertNoFalseWitness(a);
 }
 for(const change of [e=>e.paths.shift(),e=>{e.ports[0].node=''},e=>{e.paths[0].signalPin=''}]){
  const d=copy();change(d.e);
  const r=audit(d);assert.deepEqual(counts(r),[21,21,21]);assert.equal(r.summary.errors,0);
  assert.equal(row(r).status,'unknown');assertNoFalseWitness(r);
 }
 for(const key of ['instances','ports','paths','segments']){
  const d=copy();delete d.e[key];
  const r=audit(d);has(r,'TABLE','unknown');assert.deepEqual(counts(r),[0,0,0]);assert.equal(r.summary.errors,0);
 }
});

test('当前工程、供电声明与提取来源必须一致，不以合成数据冒充真实提取',()=>{
 for(const [k,v] of [['design','other'],['source','older-run'],['synthetic',false]]){
  const d=copy();d.s[k]=v;
  const r=audit(d);has(r,k==='synthetic'?'SYNTHETIC':'SOURCE');assert.equal(r.summary.verified,0);
  delete d.s[k];const u=audit(d);has(u,k==='synthetic'?'SYNTHETIC':'SOURCE','unknown');
  assert.equal(u.summary.verified,0);assert.equal(u.summary.errors,0);
 }
 const wronglyTagged=copy();
 wronglyTagged.e.source=wronglyTagged.s.source='fixture run 9';
 wronglyTagged.e.synthetic=wronglyTagged.s.synthetic=false;
 const rejected=audit(wronglyTagged);has(rejected,'RNET_SYNTHETIC');assert.equal(rejected.summary.verified,0);
 assert.equal(rejected.summary.synthetic,true);
 const moved=copy();moved.p.asic.pads[0].x+=0.005;has(audit(moved),'RNET_PLACEMENT');
 const changed=copy();changed.p.name='NewCandidate';has(audit(changed),'RNET_DESIGN');
 const duplicate=copy();duplicate.p.policy.paths.push({...duplicate.p.policy.paths[0]});has(audit(duplicate),'AMBIGUOUS');
 const omitted=copy();omitted.p.policy.paths.shift();omitted.e.paths.shift();
 const noPath=audit(omitted);has(noPath,'RNET_NO_PATH','unknown');assert.equal(row(noPath).status,'unknown');
});

test('分量可使用与网络名完全无关的全局编号，实例同名端子按实际作用域区分',()=>{
 const d=copy(),ids=new Map();
 for(const q of [...d.e.segments,...d.e.ports,...d.e.paths])for(const field of Object.keys(q).filter(k=>/node$/i.test(k))){
  if(!ids.has(q[field]))ids.set(q[field],ids.size?'G'+ids.size:'__proto__');
  q[field]=ids.get(q[field]);
 }
 // Exercise the non-demo import schema using renamed fixture IDs only.
 d.e.synthetic=false;d.e.source='renamed test fixture';d.s=esdLoopsExample(d.e);
 assert.equal(d.s.synthetic,true);has(audit(d),'SYNTHETIC');
 d.s.synthetic=false;
 const a=audit(d);assert.deepEqual(counts(a),[22,22,22]);assert.deepEqual(a.issues,[]);
 assert.equal(a.summary.synthetic,false);assert.equal(a.summary.source,d.e.source);
 assert.equal(row(a).supplyNode,'__proto__');assertNoFalseWitness(a);
});

test('缺少候选布局、重复绑定或同尺寸异电压的单元不能靠自洽提取表通过',()=>{
 for(const change of [p=>{delete p.asic},p=>{p.asic.pads=[]},p=>{p.asic.cells=[]},p=>{p.asic.pads[0].cell=''}]){
  const d=copy();change(d.p);const a=audit(d);has(a,'PLACEMENT','unknown');
  assert.deepEqual(counts(a),[0,0,0]);assert.equal(a.summary.errors,0);assertNoFalseWitness(a);
 }
 for(const change of [p=>{p.asic.pads[0].cell='NO_SUCH_CELL'},p=>{p.asic.pads.push({...p.asic.pads[0]})},
  p=>{p.pins.push({...p.pins[0]})},p=>{p.asic.cells.push({...p.asic.cells[0]})}]){
  const d=copy();change(d.p);const a=audit(d);has(a,'PLACEMENT');assert.deepEqual(counts(a),[0,0,0]);
 }
 const cross=copy();cross.p.asic.pads.find(r=>r.pad==='PAD_11').cell='DIO33';
 const r=audit(cross);has(r,'CELL');assert.equal(r.summary.verified,0);assertNoFalseWitness(r);
});

test('拒绝未知格式、非布尔导通凭据、控制字符、非法数组和超限输入，问题列表有界',()=>{
 for(const [field,value] of [['id',' x'],['id','\u200B'],['instance',23],['to','x\nz'],['fromPin',{}],
   ['kind','constructor'],['kind','diode'],['connected',0],['connected','true'],['connected',[]],['other',true]]){
  const d=copy();d.s.branches[0][field]=value;
  const a=audit(d);has(a,'FORMAT');assert.equal(a.summary.verified,0);assertNoFalseWitness(a);
 }
 for(const bad of [{schema:'other'},{unknown:1},{branches:'x'},{branches:[null]},{branches:Array(16385).fill({})}]){
  const d=copy();Object.assign(d.s,bad);
  const a=audit(d);assert.ok(a.summary.errors>0);assert.deepEqual(counts(a),[0,0,0]);assertNoFalseWitness(a);
 }
 const d=copy();d.s.branches=Array(75).fill(null);
 const clipped=audit(d);has(clipped,'LIMIT');assert.equal(clipped.issues.length,65);
 assert.equal(clipped.summary.errors,75);assert.equal(clipped.summary.unknown,47);assertNoFalseWitness(clipped);
 for(const tracks of [[],[null],[[0,0,0,0,[]]],[[1,2]],'x']){
  const v=copy();v.e.tracks=tracks;has(audit(v),'TRACKS');
 }
 const absent=copy();delete absent.e.tracks;has(audit(absent),'TRACKS','unknown');
});
