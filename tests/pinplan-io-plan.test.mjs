import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeProject } from '../tools/pinplan/inputs.mjs';
import { assessProject } from '../tools/pinplan/checks.mjs';
import { planIO, measureIO } from '../tools/pinplan/io-plan.mjs';

const data={kind:'io',direction:'inout',voltage:'1.8',standards:'LVCMOS18',maxDrive:'12'};
const signal=(name,o={})=>({name,kind:'io',direction:'input',voltage:'1.8',standard:'LVCMOS18',...o});
const cell=(id,o={})=>({...data,cell:id,width:80,depth:120,...o});
const site=(pin,side,x,y,o={})=>({pin:String(pin),side,x,y,...o});
const four=[site(1,'W',-900,0),site(2,'S',0,-900),site(3,'E',900,0),site(4,'N',0,900)];
const moduleAt=(name,x,y)=>({name,x,y});
const link=(port,module,options={})=>({port,module,weight:1,side:'',cell:'',...options});
const west=moduleAt('west',-850,0),east=moduleAt('east',850,0);
function fixture(ports,sites=four,cells=[cell('D18')]){
 const asic={dieWidth:2000,dieHeight:2000,inset:100,packageWidth:4000,packageHeight:4000,
  leadInset:500,minPitch:140,minGap:20,maxLength:1120,maxAngle:60,isolation:240,cells,pads:[],leads:[]};
 const pins=sites.map(({pin,side,x,y,options={},locked=false,master='D18'})=>{
  const pad='P'+pin;asic.pads.push({pad,side,x,y,cell:master,locked,source:'manual'});
  asic.leads.push({pin,x:side==='W'?-1500:side==='E'?1500:x,y:side==='N'?1500:side==='S'?-1500:y,source:'manual'});
  return {pin,pad,bank:'B',...data,...options};
 });
 return normalizeProject({name:'IO_Fixture',ports,pins,asic});
}
function plan(p,m,l,o){
 const saved=structuredClone([p,m,l]);
 const a=planIO(p,m,l,o);
 assert.deepEqual([p,m,l],saved);
 assert.deepEqual(normalizeProject(a.project),a.project);
 assert.equal(a.rows.length,p.ports.length);assert.equal(a.summary.total,p.ports.length);
 const measured=measureIO(a.project,m,l);
 assert.deepEqual(a.summary,{...measured.summary,changed:a.summary.changed});
 assert.deepEqual(a.rows.map(t=>[t.port,t.pin,t.pad,t.distance]),measured.rows.map(t=>[t.port,t.pin,t.pad,t.distance]));
 return a;
}
const pairSites=[four[0],four[2]];
const codes=v=>v.issues.map(i=>i.code);
const binding=v=>Object.fromEntries(v.rows.map(r=>[r.port,r.pin]));

test('全局匹配留出唯一满足驱动上限的管脚，避免按输入顺序抢占',()=>{
 const p=fixture([signal('flex'),signal('strong',{direction:'output',drive:'12'})],pairSites);
 p.pins[1].maxDrive='4';
 const m=[west],l=[link('flex','west'),link('strong','west')];
 const v=plan(p,m,l);
 assert.deepEqual(binding(v),{flex:'3',strong:'1'});
 assert.deepEqual(v.issues,[]);assert.equal(v.summary.distance,1800);assert.equal(v.summary.measured,2);
 assert.deepEqual(plan(p,m,l),v);
});

test('加权距离决定最优绑定，交换模块权重可翻转两个脚，统计取自最终坐标',()=>{
 const p=fixture([signal('a',{pin:'1'}),signal('b',{pin:'3'})],pairSites);
 const m=[west,moduleAt('mid',-300,0)],links=[link('a','west'),link('b','mid',{weight:4})];
 const v=plan(p,m,links),b=measureIO(p,m,links);
 assert.deepEqual(binding(v),{a:'3',b:'1'});assert.equal(v.summary.changed,2);
 assert.equal(b.summary.distance,1250);assert.equal(v.summary.distance,2350);
 assert.equal(b.summary.weightedDistance,4850);assert.equal(v.summary.weightedDistance,4150);
 links[1].weight=1;assert.deepEqual(binding(plan(p,m,links)),{a:'1',b:'3'});
});

test('锁定端口和占用锁定 PAD 时保留原绑定与坐标，未占用的锁定站点也不借用',()=>{
 const p=fixture([signal('a',{pin:'1',locked:true}),signal('b',{pin:'2'}),signal('c')]);
 p.asic.pads[1].locked=true;p.asic.pads[2].locked=true;
 const l=p.ports.map(t=>link(t.name,'east')),v=plan(p,[east],l);
 assert.deepEqual(binding(v),{a:'1',b:'2',c:'4'});
 assert.deepEqual(v.project.asic.pads.slice(0,3),p.asic.pads.slice(0,3));
 assert.deepEqual(v.rows.map(t=>t.locked),[true,true,false]);
 const q=fixture([signal('a',{locked:true})]);assert.deepEqual(plan(q,[west],[link('a','west')]).project,q);
});

test('差分 P/N 同组分配，支持半边锁定、极性顺序反转与不可拆分的约束',()=>{
 const p=fixture([signal('neg',{pair:'D',polarity:'N'}),signal('pos',{pair:'D',polarity:'P',pin:'1',locked:true})]);
 for(const [i,t] of p.pins.entries()){t.pair=i<2?'A':'B';t.polarity=i%2?'N':'P'}
 const m=[east],l=[link('neg','east'),link('pos','east')];
 assert.deepEqual(binding(plan(p,m,l)),{neg:'2',pos:'1'});
 l[0].side='N';assert.deepEqual(binding(plan(p,m,l)),{neg:'',pos:'1'});
 p.ports[1].pin='';p.ports[1].locked=false;
 assert.deepEqual(binding(plan(p,m,l)),{neg:'4',pos:'3'});
 p.pins[3].bank='other';assert.deepEqual(binding(plan(p,m,l)),{neg:'',pos:''});
});

test('电压、类别、驱动、方向、标准和专用时钟逐项筛查，禁止猜测缺失能力',()=>{
 const p=fixture([signal('a',{direction:'output',drive:'8'})],[four[0]]);
 for(const [k,v] of [['voltage','3.3'],['voltage',''],['kind','clock'],['direction','input'],['standards','LVCMOS33'],['maxDrive','4'],['maxDrive',''],['bank','']]){
  const q=structuredClone(p);q.pins[0][k]=v;
  const r=plan(q,[west],[link('a','west')]);assert.equal(r.rows[0].pin,'',k);assert.ok(r.issues.length);
 }
 const clock=fixture([signal('clk',{kind:'clock'})],[four[0]],[cell('CLK',{kind:'clock',direction:'input',maxDrive:''})]);
 clock.pins[0].kind='clock';clock.asic.pads[0].cell='';
 assert.equal(plan(clock,[west],[link('clk','west')]).rows[0].cell,'CLK');
});

test('单元显式约束、完整尺寸和库审核结果参与选择，已锁定的单元不能覆盖',()=>{
 const p=fixture([signal('a')],[four[0]],[cell('D18'),cell('SMALL',{width:60}),cell('INCOMPLETE',{depth:null})]);
 const target=[link('a','west',{cell:'SMALL'})];
 assert.equal(plan(p,[west],target).rows[0].cell,'SMALL');
 for(const cell of ['INCOMPLETE','UNKNOWN']){
  const q=plan(p,[west],[link('a','west',{cell})]);assert.equal(q.rows[0].pin,'');assert.ok(q.issues.length);
 }
 const audit={rows:[{cell:'SMALL',usable:false},{cell:'D18',usable:true}]};
 assert.equal(plan(p,[west],target,{audit}).summary.bound,0);
 p.asic.pads[0].cell='';
 assert.equal(plan(p,[west],[link('a','west')]).rows[0].cell,'SMALL');
 assert.equal(plan(p,[west],[link('a','west')],{audit}).rows[0].cell,'D18');
 p.ports[0].pin='1';p.asic.pads[0].locked=true;p.asic.pads[0].cell='D18';
 const q=plan(p,[west],target);assert.deepEqual(q.project,p);assert.ok(codes(q).includes('IO_CELL_REQUIRED'));
});

test('模块未关联、名称歧义、缺坐标和越界不会引发重绑，缺信息时距离保留空值',()=>{
 const p=fixture([signal('a',{pin:'3'}),signal('b')],pairSites);
 const missing=measureIO(p,[],[]);assert.equal(missing.summary.measured,0);assert.equal(missing.summary.distance,null);
 const links=[link('a','west'),link('b','east')];
 for(const m of [[east],[west,west,east],[{...west,x:null},east],[{...west,x:-1001},east]]){
  const q=plan(p,m,links);assert.equal(q.rows[0].pin,'3');assert.equal(q.rows[1].pin,'1');
  assert.ok(q.issues.some(t=>t.port==='a'));
 }
 const held=fixture([signal('a',{pin:'3'}),signal('b')],pairSites);
 held.asic.pads.pop();const q=plan(held,[east],[link('b','east')]);
 assert.equal(q.rows[0].pin,'3');assert.equal(q.rows[0].x,null);
 assert.equal(q.project.asic.pads.length,1);
});

test('按硬性选边和闭区间数模分区过滤，复核时报告用户既有的错误边',()=>{
 const p=fixture([signal('a',{pin:'1'})],pairSites);
 p.policy={rails:[],paths:[],zones:[{side:'W',kind:'analog',from:0,to:10}]};
 const l=[link('a','west',{side:'E'})];
 const current=measureIO(p,[west],l);assert.ok(codes(current).includes('ZONE_KIND'));assert.ok(codes(current).includes('IO_SIDE_REQUIRED'));
 const v=plan(p,[west],l);assert.equal(v.rows[0].side,'E');assert.equal(v.rows[0].pin,'3');
 l[0].side='';assert.equal(plan(p,[west],l).rows[0].pin,'3');
});

test('明确启用四边等分才生成候选引线，新 PAD 唯一命名，已有实测引线原样保留',()=>{
 const p=fixture([signal('a'),signal('b')]);p.asic.pads=[];p.asic.leads=p.asic.leads.slice(0,1);
 for(const t of p.pins)t.pad='';
 const links=[link('a','west'),link('b','east')];
 assert.equal(plan(p,[west,east],links).summary.bound,1);
 const v=plan(p,[west,east],links,{generateLeads:true});
 assert.deepEqual(v.issues,[]);assert.deepEqual(binding(v),{a:'1',b:'3'});
 assert.deepEqual(v.rows.map(t=>[t.pad,t.cell,t.x,t.y]),[['PAD_1','D18',-900,0],['PAD_3','D18',900,0]]);
 assert.deepEqual(v.project.asic.leads[0],p.asic.leads[0]);
 assert.equal(v.project.asic.leads[1].source,'candidate');
 p.pins[2].pin='B3';assert.equal(plan(p,[west,east],links,{generateLeads:true}).summary.bound,1);
});

test('裸片内部、外框之外、冲角和不满足投影长度的落点均不参与候选',()=>{
 const p=fixture([signal('a')],[four[0]]),l=[link('a','west')];
 for(const [x,y] of [[-900,0],[-1000,0],[-2001,0],[-1500,1500],[-1500,null]]){
  const q=structuredClone(p);Object.assign(q.asic.leads[0],{x,y});
  assert.equal(plan(q,[west],l).summary.bound,0);
 }
 p.asic.maxLength=550;assert.equal(plan(p,[west],l).summary.bound,0);
 p.asic.maxLength=null;assert.ok(codes(plan(p,[west],l)).includes('IO_GEOMETRY'));
});

test('引脚不足时保留绑定并保护一对一关系，非法重复绑定保留原始诊断',()=>{
 const p=fixture([signal('a',{pin:'1'}),signal('b',{pin:'3'}),signal('c')],pairSites);
 const v=plan(p,[east,west],[link('a','east'),link('b','west'),link('c','west')]);
 const pins=v.rows.map(t=>t.pin).filter(Boolean);
 assert.equal(new Set(pins).size,pins.length);assert.ok(v.rows.find(t=>t.port==='a').pin&&v.rows.find(t=>t.port==='b').pin);
 assert.equal(v.summary.bound,2);
 p.ports[1].pin='1';const q=plan(p,[west],[link('a','west'),link('b','west')]);
 assert.ok(codes(q).includes('PIN_CONFLICT'));
});

test('仅为已声明电源网络使用对应的备用槽，不跨网交换同电压引脚',()=>{
 const p=fixture([{name:'V_A',kind:'power',voltage:'1.8'},{name:'V_B',kind:'power',voltage:'1.8'}],pairSites,
  [{cell:'V18',kind:'power',voltage:'1.8',width:80,depth:120}]);
 p.asic.pads.forEach(t=>t.cell='V18');p.pins.forEach(t=>Object.assign(t,{kind:'power',bank:'',direction:'',standards:'',maxDrive:''}));
 p.policy={zones:[],paths:[],rails:['A','B'].map((k,i)=>({net:k,kind:'power',voltage:1.8,ports:['V_'+k],load:1,limit:10,minPins:1,sides:'',slots:[i?'3':'1']}))};
 const v=plan(p,[east,west],[link('V_A','east'),link('V_B','west')]);
 assert.deepEqual(binding(v),{V_A:'1',V_B:'3'});assert.equal(assessProject(v.project).planning.rails.rows.every(r=>r.status==='ok'),true);
});

test('已存在封装落点规则的独立物理工程不自动重排，保留原始绑定和几何',()=>{
 const p=fixture([signal('a',{pin:'3'})],pairSites);p.landing=[];
 const v=plan(p,[west],[link('a','west')]);assert.deepEqual(v.project,p);assert.ok(codes(v).includes('IO_PHYSICAL_BOUND'));
});

function freshIO(locked){
 const names=['west','south','east','north'];
 const ports=Array.from({length:8},(_,i)=>signal('s'+(i+1),i<2?{pair:'CLKP',polarity:i?'N':'P'}:{}));
 if(locked)Object.assign(ports[0],{pin:'1',locked:true});
 const p=fixture(ports,Array.from({length:8},(_,i)=>site(i+1,'WSEN'[i>>1],0,0)));
 p.asic.pads=[];p.asic.leads=[];
 p.pins.forEach((v,i)=>{v.pad='';if(i<2){v.pair='PA';v.polarity=i?'N':'P'}});
 Object.assign(p.asic,{dieWidth:2000.0008,dieHeight:2000.0014,inset:100.1235,leadInset:350.1234});
 const m=[west,east,moduleAt('north',0,800),moduleAt('south',0,-800)];
 const l=ports.map((r,i)=>link(r.name,names[i>>1],{side:'WSEN'[i>>1]}));
 return [p,m,l];
}

for(const locked of [false,true])test('空 PAD、空引线、'+(locked?'P 端锁定':'全空绑定')+'时整组分配，新生成坐标按 1 nm 量化',()=>{
 const [p,m,l]=freshIO(locked),v=plan(p,m,l,{generateLeads:true});
 assert.deepEqual(v.issues,[]);
 assert.equal(v.summary.bound,8);assert.equal(v.summary.selected,8);assert.equal(v.summary.measured,8);
 assert.deepEqual(v.rows.slice(0,2).map(r=>r.pin),['1','2']);
 assert.equal(v.project.ports[0].locked,locked);
 assert.equal(v.project.asic.leads.length,8);assert.equal(v.project.asic.pads.length,8);
 for(const t of [...v.project.asic.leads,...v.project.asic.pads]){
  assert.equal(t.source,'candidate');
  for(const n of [t.x,t.y])assert.ok(Math.abs(n*1000-Math.round(n*1000))<1e-7,String(n));
 }
 assert.deepEqual(plan(v.project,m,l,{generateLeads:true}).project,v.project);
});

test('手工和导入的离格坐标及已有锁定点保持原值，部分手工点不补写',()=>{
 for(const source of ['manual','imported','candidate']){
  const locked=source==='candidate',p=fixture([signal('a',locked?{pin:'1'}:{})],[four[0]]);
  Object.assign(p.asic.pads[0],{x:-888.123456,y:5.123456,source,locked});
  Object.assign(p.asic.leads[0],{x:-1500.123456,y:5.123456,source});
  const v=plan(p,[west],[link('a','west')],{generateLeads:true});
  assert.deepEqual(v.issues,[]);assert.equal(v.summary.bound,1);
  assert.deepEqual(v.project.asic.pads,p.asic.pads);assert.deepEqual(v.project.asic.leads,p.asic.leads);
 }
 const p=fixture([signal('a')],[four[0]]);p.asic.pads[0].y=null;
 assert.deepEqual(plan(p,[west],[link('a','west')]).project,p);
});


test('外框以裸片左下角为原点按 1 nm 量化，奇数 DBU 的宽深保留半格中心',()=>{
 const [p,m,l]=freshIO(false);
 Object.assign(p.asic,{dieWidth:2000,dieHeight:2000.001});
 Object.assign(p.asic.cells[0],{width:80.001,depth:120});
 const v=plan(p,m,l,{generateLeads:true});
 assert.deepEqual(v.issues,[]);assert.equal(v.summary.bound,8);
 for(const pad of v.project.asic.pads){
  const vertical='WE'.includes(pad.side);
  const xDBU=pad.x*2000,yDBU=pad.y*2000;
  assert.equal(Math.round(xDBU)/2000,pad.x);assert.equal(Math.round(yDBU)/2000,pad.y);
  assert.ok(Number.isInteger((Math.round(xDBU)+2000000-(vertical?120000:80001))/2));
  assert.ok(Number.isInteger((Math.round(yDBU)+2000001-(vertical?80001:120000))/2));
 }
});

test('空供电网有明确唯一主脚与备用脚时能补齐，同电压多网不推断主脚归属',()=>{
 const p=fixture([{name:'V_A',kind:'power',voltage:'1.8'},{name:'V_B',kind:'power',voltage:'1.8'}],pairSites,
  [{cell:'V18',kind:'power',voltage:'1.8',width:80,depth:120}]);
 p.asic.pads=[];p.pins.forEach(t=>Object.assign(t,{pad:'',kind:'power',bank:'',direction:'',standards:'',maxDrive:''}));
 const net={net:'V',kind:'power',voltage:'1.8',ports:['V_A','V_B'],load:15,limit:10,minPins:2,sides:'WE',slots:['3']};
 p.policy={zones:[],paths:[],rails:[net]};
 const m=[west,east],l=[link('V_A','west'),link('V_B','east')],v=plan(p,m,l);
 assert.deepEqual(v.issues,[]);assert.deepEqual(binding(v),{V_A:'1',V_B:'3'});
 p.policy.rails=['A','B'].map(k=>({...net,net:k,ports:['V_'+k],load:1,minPins:1,slots:[],sides:''}));
 assert.equal(plan(p,m,l).summary.bound,0);
});

test('固定四个 PAD 时，加权匹配与 24 种完整排列穷举的最小代价一致',()=>{
 const p=fixture(four.map((_,i)=>signal('bit'+i)));
 function search(m,l,i=0,used=[]){
  if(i===m.length)return 0;
  return Math.min(...four.filter(t=>!used.includes(t)).map(t=>
   l[i].weight*(Math.abs(t.x-m[i].x)+Math.abs(t.y-m[i].y))+search(m,l,i+1,[...used,t])));
 }
 for(let s=1;s<=16;s++){
  const m=four.map((_,i)=>moduleAt('mod'+i,(s*(i+7)*337)%1700-850,(s*(i+3)*47)%1700-850));
  const l=m.map((t,i)=>link('bit'+i,t.name,{weight:(s*(i+1))%5+1}));
  const v=plan(p,m,l);assert.deepEqual(v.issues,[]);
  assert.equal(v.summary.weightedDistance,search(m,l));
 }
});

