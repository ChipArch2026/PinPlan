import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { planIO } from '../tools/pinplan/io-plan.mjs';
import { nativeRing } from '../tools/pinplan/io-native.mjs';
import { fillPerimeter } from '../tools/pinplan/io-perimeter.mjs';

const dir={west:'R90',south:'R180',east:'R270',north:'R0'};
const project=(dieWidth=18,dieHeight=14)=>({asic:{dieWidth,dieHeight}});
const demoKit=(widths=[6,4,1],edge=1,depth=2)=>({
 edge,depth,
 corners:['SW','SE','NE','NW'].map((corner,i)=>({corner,lib:'EX',master:'CORNER',orient:['R0','R90','R180','R270'][i]})),
 fillers:widths.map((width,i)=>({lib:'EX',master:'F'+i,width,...dir}))
});
const pad=(opts={})=>({pad:'P1',cell:'IO',lib:'EX',master:'IO',view:'layout',side:'S',orient:'R180',x:-5,y:-5,width:2,height:2,...opts});
const fixture=()=>[project(),[pad()],demoKit()];
const immutable=(...args)=>{
 const before=structuredClone(args),a=fillPerimeter(...args);
 assert.deepEqual(args,before);
 assert.equal(a.ok,!a.issues.length);
 for(const t of a.issues)assert.ok(t.code&&t.message&&['unknown','error'].includes(t.level));
 assert.equal(a.rows.length,a.summary.pads+a.summary.corners+a.summary.fillers);
 return a;
};
const code=(a,id)=>assert.ok(a.issues.some(r=>r.code==='PERIM_'+id),JSON.stringify(a.issues));
function blocked(id,edit){
 const args=fixture();edit(...args);
 const v=immutable(...args);assert.equal(v.ok,false);code(v,id);return v;
}
const dbu=(n,scale=1000)=>{
 const i=Math.round(n*scale);assert.equal(i/scale,n);return i;
};
// Independent whole-ring check: exact area of the band and pairwise
// disjoint rectangles, each lying between the die edge and core.
function verify(p,kit,v){
 const w=dbu(p.asic.dieWidth),h=dbu(p.asic.dieHeight),e=dbu(kit.edge),d=dbu(kit.depth),rects=[];
 let area=0n;
 assert.equal(v.ok,true,JSON.stringify(v.issues));assert.deepEqual(v.issues,[]);
 assert.equal(v.summary.residual,0);assert.equal(v.summary.corners,4);
 assert.equal(v.gaps.reduce((s,t)=>s+t.count,0),v.summary.fillers);
 assert.equal(new Set(v.rows.map(r=>r.pad)).size,v.rows.length);
 for(const r of v.rows){
  assert.match(r.pad,/^[A-Za-z0-9_$][A-Za-z0-9_.$-]{0,127}$/);
  if(r.role!=='pad')assert.equal(r.cell,r.master);
  assert.equal(r.view,'layout');
  const dx=dbu(r.width),dy=dbu(r.height),x=(dbu(r.x,2000)+w-dx)/2,y=(dbu(r.y,2000)+h-dy)/2;
  assert.ok(Number.isInteger(x)&&Number.isInteger(y));
  assert.ok(x>=e&&y>=e&&x+dx<=w-e&&y+dy<=h-e);
  assert.ok(x+dx<=e+d||y+dy<=e+d||x>=w-e-d||y>=h-e-d);
  for(const a of rects)assert.ok(a.x+a.dx<=x||x+dx<=a.x||a.y+a.dy<=y||y+dy<=a.y,a.id+' / '+r.pad);
  area+=BigInt(dx)*BigInt(dy);rects.push({x,y,dx,dy,id:r.pad});
 }
 assert.equal(area,BigInt(w-2*e)*BigInt(h-2*e)-BigInt(w-2*(e+d))*BigInt(h-2*(e+d)));
}

test('周边填充 · 2.0 空 PAD 规划示例与已放置示例完整封边，原位置逐值保留',()=>{
 for(const [name,count] of [['planner-empty',174],['planning',184]]){
  const w=JSON.parse(readFileSync(new URL('../tools/pinplan/examples/'+name+'.json',import.meta.url),'utf8'));
  const {project:p}=planIO(w.project,w.modules,w.links),native=nativeRing(p,w.masters);
  const k=demoKit([100,50,25,10,5,2,1,0.5,0.25],32.5,155);
  const a=immutable(p,native.rows,k);
  assert.deepEqual(a.summary,{pads:29,corners:4,fillers:count,residual:0});assert.equal(a.gaps.length,33);
  assert.deepEqual(a.rows.slice(0,29),native.rows.map(t=>({...t,role:'pad'})));
  verify(p,k,a);assert.deepEqual(fillPerimeter(p,native.rows,k),a);
 }
});

test('周边填充 · 原生放置按全环实例生成，缺少四分之一微米规格时保留诊断且禁止脚本',()=>{
 const w=JSON.parse(readFileSync(new URL('../tools/pinplan/examples/planner-empty.json',import.meta.url),'utf8'));
 const p=planIO(w.project,w.modules,w.links).project,k=demoKit([100,50,25,10,5,2,1,0.5,0.25],32.5,155);
 const ready=nativeRing(p,w.masters,k);
 assert.deepEqual(ready.issues,[]);assert.equal(ready.rows.length,207);
 assert.match(ready.script,/PP_CORNER_SW/);assert.match(ready.script,/PP_FILL_N_1/);
 assert.equal(ready.csv.trim().split('\n').length,208);
 k.fillers.pop();
 const preview=nativeRing(p,w.masters,k);
 assert.equal(preview.script,null);assert.ok(preview.perimeter.summary.residual>0);
 code(preview.perimeter,'RESIDUAL');
});

test('周边填充 · 长方形裸片分边、角朝向和中心坐标正确，最少实例优于先放最宽',()=>{
 const [p,r,k]=fixture(),v=immutable(p,r,k);verify(p,k,v);
 assert.deepEqual(v.rows.slice(1,5).map(t=>[t.side,t.orient,t.x,t.y]),[
  ['SW','R0',-7,-5],['SE','R90',7,-5],['NE','R180',7,5],['NW','R270',-7,5]
 ]);
 assert.deepEqual(v.gaps.map(t=>[t.side,t.start,t.end,t.length,t.count,t.residual]),[
  ['W',-4,4,8,2,0],['S',-4,6,10,2,0],['E',-4,4,8,2,0],['N',-6,6,12,2,0]
 ]);
 for(const s of ['W','E'])assert.deepEqual(v.rows.filter(t=>t.side===s).map(t=>t.height),[4,4]);
 assert.deepEqual(v.rows.filter(t=>t.side==='S'&&t.role==='filler').map(t=>t.width),[6,4]);
 assert.deepEqual(v.rows.filter(t=>t.side==='N').map(t=>t.width),[6,6]);
});

test('周边填充 · 1 nm 线宽和奇数格裸片允许半格中心，外框必须为整数格',()=>{
 const p=project(18.001,14.003),k=demoKit([6,4,1,0.001],1.001,2.001);
 const left=3002,bottom=1001,dx=2001,dy=2001;
 const r=[pad({x:(2*left+dx-18001)/2000,y:(2*bottom+dy-14003)/2000,width:dx/1000,height:dy/1000})];
 const v=immutable(p,r,k);verify(p,k,v);assert.ok(v.rows.some(t=>t.width===0.001||t.height===0.001));
 blocked('GRID',(_,[r])=>r.x+=0.0005);
 blocked('GRID',(_,[r])=>r.x+=0.0001);
 blocked('GRID',(p)=>p.asic.dieHeight=14.0001);
 blocked('GRID',(_,r,k)=>k.edge=1.0001);
 blocked('GRID',(_,r,k)=>k.fillers[0].width=6.0001);
});

test('周边填充 · 不可整填时分别报告最大可覆盖长度和未填总量，不把残段计为实例',()=>{
 const p=project(19,14),k=demoKit([6,4]),v=immutable(p,[pad({x:-5.5})],k);
 code(v,'RESIDUAL');assert.equal(v.summary.residual,2);
 assert.deepEqual(v.gaps.map(g=>[g.side,g.count,g.residual]),[['W',2,0],['S',2,1],['E',2,0],['N',2,1]]);
 assert.equal(v.issues.filter(t=>t.code==='PERIM_RESIDUAL').length,2);
 const large=immutable(p,[pad({x:-5.5})],demoKit([40]));
 code(large,'RESIDUAL');assert.equal(large.summary.fillers,0);assert.equal(large.summary.residual,40);
 const none=immutable(p,[pad({x:-5.5})],demoKit([]));
 code(none,'FILLERS');assert.equal(none.issues[0].level,'unknown');assert.equal(none.summary.residual,40);
});

test('周边填充 · 72 个独立整数枚举核对最长可达长度及最少实例数',()=>{
 function brute(widths,total){
  let longest=0,best=0;
  for(let i=0;i*widths[0]<=total;i++)for(let j=0;j*widths[1]<=total;j++)for(let k=0;k*widths[2]<=total;k++){
   const length=i*widths[0]+j*widths[1]+k*widths[2];
   if(length<=total&&(length>longest||length===longest&&i+j+k<best)){longest=length;best=i+j+k}
  }
  return [total-longest,best];
 }
 for(const widths of [[7,5,3],[6,4,1],[10,8,6]])for(let len=1;len<=24;len++){
  const p=project(8+len,14),r=[pad({x:-len/2})],v=fillPerimeter(p,r,demoKit(widths));
  const g=v.gaps.find(t=>t.side==='S');
  assert.equal(g.length,len);assert.deepEqual([g.residual,g.count],brute(widths,len));
 }
});

test('周边填充 · 无缝贴合无需额外实例，空白边整段建模，排序不改变原 PAD 次序',()=>{
 const p=project(),k=demoKit([]);
 const r=[pad({pad:'S2',x:3,width:6,master:'S'}),pad({pad:'S1',x:-3,width:6,master:'S'}),
  pad({pad:'E',x:7,y:0,height:8,side:'E',orient:'R270',master:'V'}),
  pad({pad:'N',x:0,y:5,width:12,side:'N',orient:'R0',master:'N'}),
  pad({pad:'W',x:-7,y:0,height:8,side:'W',orient:'R90',master:'V'})];
 const v=immutable(p,r,k);verify(p,k,v);assert.deepEqual(v.gaps,[]);assert.equal(v.summary.fillers,0);
 assert.deepEqual(v.rows.slice(0,r.length).map(t=>t.pad),r.map(t=>t.pad));
});

test('周边填充 · 既有实例占用自动名称时避让，避免角和填充同名',()=>{
 const [p,r,k]=fixture();r[0].pad='PP_CORNER_SW';r.push(pad({pad:'PP_FILL_W_1',x:0}));
 const v=immutable(p,r,k);verify(p,k,v);
 assert.ok(v.rows.some(t=>t.role==='corner'&&t.pad==='PP_CORNER_SW_1'));
 assert.ok(v.rows.some(t=>t.role==='filler'&&t.pad==='PP_FILL_W_1_1'));
});

test('周边填充 · 原 PAD 越界、冲角、重叠、脱离边带或深度不符时停止放置',()=>{
 blocked('BOUNDARY',(_,[r])=>r.x=-9);
 blocked('CORNER_OVERLAP',(_,[r])=>r.x=-5.001);
 blocked('BAND',(_,[r])=>r.y=-4.999);
 blocked('BAND',(_,[r])=>r.height=1.998);
 blocked('OVERLAP',(_,r)=>r.push(pad({pad:'P2',x:-3.001})));
 blocked('DIE',p=>p.asic.dieWidth=6);
 blocked('VALUE',(_,r,k)=>k.edge=-0.001);
 blocked('VALUE',(_,r,k)=>k.fillers[0].width=0);
 blocked('VALUE',(_,[r])=>r.x=Infinity);
});

test('周边填充 · 不允许原生行遗漏或更改工程已知 PAD，拒绝无效朝向、实例名和重复主单元',()=>{
 blocked('PAD_MISSING',p=>p.asic.pads=[{pad:'P1'},{pad:'P2'}]);
 blocked('PAD_CHANGED',p=>p.asic.pads=[{pad:'P1',x:0}]);
 blocked('DUPLICATE',(_,r)=>r.push(pad()));
 blocked('NAME',(_,[r])=>r.pad='bad name');
 blocked('ORIENT',(_,[r])=>r.orient='R1');
 blocked('MASTER',(_,r)=>r.push(pad({pad:'P2',x:2,width:4})));
 blocked('DUPLICATE',(_,r,k)=>k.corners[0].corner='SE');
 blocked('DUPLICATE',(_,r,k)=>k.fillers.push({...k.fillers[0]}));
 blocked('ORIENT',(_,r,k)=>k.fillers[0].east='R0');
 blocked('ORIENT',(_,r,k)=>k.corners[0].orient='FW');
 blocked('NAME',(_,r,k)=>k.fillers[0].lib='X/t');
 blocked('FIELD',(_,r,k)=>k.fillers[0].code='unexpected');
});

test('周边填充 · 缺少必要声明保留待核，输入和计算规模超限不生成过量实例',()=>{
 code(immutable(project(),[],demoKit()),'PADS');
 code(immutable(project(),[pad()],null),'KIT');
 const v=blocked('CORNER',(_,r,k)=>k.corners.pop());assert.equal(v.issues[0].level,'unknown');
 assert.equal(v.summary.residual,null);assert.equal(v.rows.length,1);
 blocked('INPUT',(_,r,k)=>k.depth=null);
 blocked('LIMIT',(_,r,k)=>k.fillers=Array(129).fill(k.fillers[0]));
 code(immutable(project(),Array(4097).fill(pad()),demoKit()),'LIMIT');
 const huge=immutable(project(2407,14),[pad({x:-1199.5})],demoKit([1000,0.001]));
 code(huge,'LIMIT');assert.equal(huge.summary.fillers,0);assert.equal(huge.issues[0].level,'unknown');
 const p=project(2045,14),k=demoKit([1]);
 const at=immutable(p,[pad({x:-1018,width:3})],k);assert.equal(at.ok,true);assert.equal(at.rows.length,4096);
 const over=immutable(p,[pad({x:-1018.5})],k);code(over,'LIMIT');assert.equal(over.summary.fillers,0);
});
