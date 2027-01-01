import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectBonds } from '../tools/pinplan/bondcheck.mjs';
import { inspectLandings } from '../tools/pinplan/landing-check.mjs';
import { regionFootprint,regionDistance } from '../tools/pinplan/region-geometry.mjs';

const near=(a,b,tol=1e-8)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<tol,String(a)+' ≠ '+String(b));
const xy=(a,b)=>{near(a[0],b[0]);near(a[1],b[1])};
const box=(x,y,u,v)=>[[x,y],[u,y],[u,v],[x,v]];
const shape=(points=[],angle=0)=>({pin:'1',angle,points});
const guard=(id,points,pin='1')=>({pin,id,points});
const notch=[[-20,-20],[20,-20],[20,0],[0,0],[0,20],[-20,20]];
const one=p=>inspectBonds(p).landing.rows[0];
function single(rule={},regions={}){
 return {
  ports:[{pin:'1',name:'RX'}],pins:[{pin:'1',pad:'P1'}],
  asic:{dieWidth:500,dieHeight:200,packageWidth:800,packageHeight:500,maxLength:900,maxAngle:90,minGap:0,minPitch:0,
   cells:[{cell:'SIGNAL',kind:'io',width:10,depth:10}],
   pads:[{cell:'SIGNAL',pad:'P1',side:'N',x:0,y:80}],leads:[{pin:'1',x:0,y:200}]},
  landing:[{pin:'1',dx:0,dy:0,width:40,height:30,diameter:10,minEdge:3,minGap:2,...rule}],
  regions:{shapes:[],keepouts:[],balls:[],...regions}
 };
}
function many(){
 const p=JSON.parse(readFileSync(new URL('../tools/pinplan/examples/landing32.json',import.meta.url),'utf8'));
 p.oa.wires.find(w=>w.wire==='B04B').dy=23;
 p.regions={shapes:[],keepouts:[],balls:[]};
 return p;
}
const pair=p=>inspectBonds(p).landing.rows.filter(r=>r.pin==='4');

test('没有 regions 保留 0.7 字段和净距，显式空表采用未旋转矩形',()=>{
 const p=single({dx:-7,dy:3});delete p.regions;
 const old=one(p);
 assert.ok(!('angle' in old));assert.equal(old.margin,4);
 p.regions={shapes:[],keepouts:[],balls:[]};const r=one(p);
 for(const [k,v] of Object.entries(old))assert.deepEqual(r[k],v,k);
 assert.deepEqual([r.shape,r.angle,r.diameterSource,r.limiting],['rect',0,'pin','outer']);
 assert.deepEqual(r.edgePoint,[0,188]);assert.equal(r.keepoutEdge,null);assert.equal(r.keepoutId,'');
 assert.equal(r.outerEdge,7);assert.equal(r.edge,7);
});
test('矩形绕规则中心逆时针旋转，保留顶视落点和局部四边距离',()=>{
 for(const a of [90,-270]){
  const p=single({dx:-7,dy:3},{shapes:[shape([],a)]}),copy=structuredClone(p);
  const r=one(p);assert.deepEqual(p,copy);
  assert.deepEqual([r.x,r.y,r.cx,r.cy,r.left,r.right,r.bottom,r.top],[0,200,-7,203,12,18,3,17]);
  assert.deepEqual([r.angle,r.edge,r.margin,r.status],[a,3,0,'ok']);
  assert.deepEqual(r.edgePoint,[8,200]);
  assert.deepEqual(regionFootprint(p,r),{outline:[[8,183],[8,223],[-22,223],[-22,183]],keepouts:[]});
 }
});
test('矩形局部轴与四个斜角的直接解析结果相符',()=>{
 for(const a of [-45,35,135,222]){
  const h=a*Math.PI/180,c=Math.cos(h),s=Math.sin(h);
  const p=single({dx:-(8*c-4*s),dy:-(8*s+4*c)},{shapes:[shape([],a)]});
  const r=one(p);near(r.left,23);near(r.right,7);near(r.bottom,14);near(r.top,6);
  near(r.edge,6);near(r.margin,3);xy(r.edgePoint,[-11*s,200+11*c]);
  assert.equal(r.status,'ok');
 }
});
test('圆心从外侧越过两个投影边界时，按角点欧氏距离计有符号净距',()=>{
 const p=single({dx:-23,dy:-19});const r=one(p);
 assert.equal(r.outerEdge,-10);assert.equal(r.margin,-13);xy(r.edgePoint,[-3,196]);
 assert.deepEqual(r.codes,['LAND_CENTER_OUTSIDE']);
});
test('凹点到圆的最近距离取线段端点，不延伸边，不依赖顶点顺逆序',()=>{
 for(const points of [notch,notch.toReversed()]){
  const p=single({width:null,height:null,dx:3,dy:4,diameter:4},{shapes:[shape(points)]}),r=one(p);
  assert.deepEqual([r.shape,r.edge,r.margin,r.left,r.right,r.top,r.bottom],['polygon',3,0,null,null,null,null]);
  assert.equal(r.status,'ok');xy(r.edgePoint,[3,204]);
  p.landing[0].dx=-4;p.landing[0].dy=-3;
  const outer=one(p);assert.equal(outer.edge,-5);assert.deepEqual(outer.codes,['LAND_CENTER_OUTSIDE']);
  p.landing[0].dx=0;
  assert.deepEqual(one(p).codes,['LAND_BALL_OUTSIDE']);
 }
});
test('点在边、顶点、缺口及凹多边形内部的符号正确',()=>{
 for(const [x,y,d] of [[0,0,0],[5,0,0],[0,15,0],[20,0,0],[20,-20,0],
   [-3,-4,5],[4,3,-3],[3,4,-3],[23,-24,-5],[1,-10,10],[40,0,-20]]){
  near(regionDistance(notch,x,y).distance,d);
 }
 assert.deepEqual(regionDistance([],0,0),{distance:null,point:null});
 assert.deepEqual(regionDistance(notch,null,0),{distance:null,point:null});
});
test('禁入区和外轮廓共同旋转，以全局坐标给出最近禁区角点',()=>{
 const p=single({width:null,height:null,diameter:4,minEdge:4},
  {shapes:[shape(box(-22,-20,22,20),90)],keepouts:[guard('K1',box(3,4,8,7)),guard('K2',box(11,-1,12,1))]});
 const r=one(p);assert.equal(r.outerEdge,18);assert.equal(r.keepoutEdge,3);
 assert.deepEqual([r.keepoutId,r.limiting,r.edge,r.margin],['K1','keepout',3,-1]);
 assert.deepEqual(r.codes,['LAND_KEEPOUT_EDGE']);xy(r.edgePoint,[-4,203]);
 const fp=regionFootprint(p,r);
 assert.deepEqual(fp.keepouts[0],{id:'K1',points:[[-4,203],[-4,208],[-7,208],[-7,203]]});
 assert.equal(r.status,'error');assert.ok(!('keepouts' in r));
 p.landing[0].minEdge=3;
 assert.equal(one(p).status,'ok');
});
test('球心落入禁区、外缘侵入、相切及间距不足分开处理',()=>{
 for(const [x,req,d,code] of [[-2,0,-7,'LAND_KEEPOUT_CENTER'],[0,0,-5,'LAND_KEEPOUT_BALL'],
  [3,0,-2,'LAND_KEEPOUT_BALL'],[5,0,0,''],[5,1,0,'LAND_KEEPOUT_EDGE'],[6,1,1,'']]){
   const p=single({minEdge:req},{keepouts:[guard('A',box(x,-7,10,7))]});
   const r=one(p);near(r.keepoutEdge,d);assert.equal(r.edge,d);assert.deepEqual(r.codes,code?[code]:[]);
 }
});
test('多个禁区叠加时以约束最紧者为准，等距时按 id 稳定选取',()=>{
 const p=single({minEdge:0},{keepouts:[guard('K2',box(-2,-4,9,10)),guard('K3',box(-5,-5,16,5)),
  guard('K1',box(-5,-5,5,5)),guard('K4',box(4,-1,8,1))]});
 for(let i=0;i<2;i++){
  const r=one(p);assert.equal(r.keepoutId,'K1');assert.equal(r.edge,-10);
  assert.deepEqual(r.codes,['LAND_KEEPOUT_CENTER']);p.regions.keepouts.reverse();
 }
 p.regions.keepouts=[guard('FAR',box(200,100,300,200))];
 const v=one(p);assert.equal(v.limiting,'outer');assert.equal(v.keepoutId,'FAR');assert.equal(v.margin,10);
});
test('仅外包框与裸片相交不误报，斜边接触、切入、完全覆盖均能检出',()=>{
 const p=single({width:null,height:null,minEdge:0});
 p.asic.leads[0]={pin:'1',x:260,y:110};
 for(const n of [15,20,25]){
  p.regions.shapes=[shape([[-n,0],[0,-n],[15,-n],[15,15],[-n,15]])];
  assert.equal(one(p).codes.includes('LAND_REGION_DIE'),n>=20);
 }
 p.asic.leads[0]={pin:'1',x:0,y:200};p.landing[0].dy=-200;
 p.regions.shapes=[shape(box(-300,-220,300,220))];assert.deepEqual(one(p).codes,['LAND_REGION_DIE']);
 p.regions.shapes=[shape(box(-350,-2,350,2))];assert.ok(one(p).codes.includes('LAND_REGION_DIE'));
 p.regions.shapes=[shape(box(-12,176,12,220))];assert.deepEqual(one(p).codes,[]);
});
test('封装边界看变换后真实轮廓，允许贴边且原点可位于多边形外',()=>{
 const p=single({height:24,width:80},{shapes:[shape([],90)]});
 p.asic.leads[0].y=210;assert.deepEqual(one(p).codes,[]);
 p.asic.leads[0].y=211;assert.deepEqual(one(p).codes,['LAND_REGION_PACKAGE']);
 p.landing[0].dy=100;
 p.regions.shapes=[shape(box(-12,-120,12,-80))];assert.deepEqual(one(p).codes,[]);
 p.regions.shapes=[shape(box(-12,-120,12,-60))];assert.deepEqual(one(p).codes,['LAND_REGION_PACKAGE']);
});
test('轮廓或半径不完整时不填零，仍报告已知方向和禁区上的确定违规',()=>{
 const p=single({width:null,dy:-14},{keepouts:[guard('K',box(-2,-20,2,-10))]});
 const r=one(p);assert.equal(r.top,-4);assert.equal(r.left,null);assert.equal(r.edge,null);
 assert.deepEqual(r.codes,['LAND_RULE_INCOMPLETE','LAND_BALL_OUTSIDE']);
 p.regions.keepouts[0].points=box(-2,10,2,20);
 assert.ok(one(p).codes.includes('LAND_KEEPOUT_CENTER'));
 p.landing[0].diameter=null;
 const v=one(p);assert.equal(v.diameterSource,'unknown');assert.equal(v.keepoutEdge,null);
 assert.deepEqual(v.codes,['LAND_RULE_INCOMPLETE','LAND_KEEPOUT_CENTER']);
 p.landing[0].dx=null;p.landing[0].dy=null;
 assert.equal(one(p).status,'unknown');assert.deepEqual(regionFootprint(p,one(p)),{outline:[],keepouts:[]});
});
test('多边形纵向越过封装外框时，不因横向参考缺失而隐去确定冲突',()=>{
 const p=single({dx:null,dy:45},{shapes:[shape(box(-10,-5,10,5),90)]});
 const r=one(p);
 assert.deepEqual(r.codes,['LAND_RULE_INCOMPLETE','LAND_REGION_PACKAGE']);
 assert.equal(r.edge,null);assert.equal(r.edgePoint,null);assert.equal(r.status,'error');
 p.landing[0].dy=40;assert.deepEqual(one(p).codes,['LAND_RULE_INCOMPLETE']);
});
test('按线覆盖同脚两种直径，球距、边距和 435 对复核使用有效半径',()=>{
 const p=many();p.regions.balls=[{wire:'B04B',diameter:42}];
 const [a,b]=pair(p);assert.deepEqual([a.diameter,a.diameterSource,b.diameter,b.diameterSource],[32,'pin',42,'wire']);
 assert.equal(a.gap,9);assert.equal(b.gap,9);assert.equal(b.outerEdge,12);assert.equal(a.outerEdge,17);
 assert.deepEqual(a.codes,['LAND_GAP']);assert.deepEqual(b.codes,['LAND_GAP']);
 assert.equal(inspectBonds(p).landing.summary.ruledPairs,435);
 p.landing.find(r=>r.pin==='4').diameter=null;
 const [x,y]=pair(p);
 assert.equal(x.status,'unknown');assert.equal(y.status,'ok');assert.equal(x.diameterSource,'unknown');
 assert.equal(y.diameterSource,'wire');assert.equal(inspectBonds(p).landing.summary.measuredPairs,406);
});
test('规则缺少时，独立直径仍然用于确认已知的圆间重叠',()=>{
 const p=many();p.landing=p.landing.filter(q=>q.pin!=='4');
 p.regions.balls=[{wire:'B04B',diameter:50},{wire:'B04A',diameter:50}];
 const rows=pair(p);
 for(const r of rows){
  assert.equal(r.margin,null);assert.equal(r.diameterSource,'wire');assert.equal(r.gap,-4);
  assert.deepEqual(r.codes,['LAND_RULE_MISSING','LAND_OVERLAP']);
 }
});
test('孤立形状、禁区和独立线号显式待核对，存在但未使用的有效脚号不占用',()=>{
 const p=single({},{shapes:[{pin:'2',points:[],angle:0}],keepouts:[guard('ZONE',box(-5,-5,5,5),'3')],
  balls:[{wire:'DELETED',diameter:20}]});
 const issues=inspectBonds(p).issues.filter(i=>i.code.startsWith('LAND_'));
 assert.deepEqual(issues.map(i=>i.code),['LAND_REGION_ORPHAN','LAND_REGION_ORPHAN','LAND_DIAMETER_ORPHAN']);
 assert.deepEqual(issues.map(i=>i.level),['unknown','unknown','unknown']);assert.deepEqual(issues[2].wires,['DELETED']);
 p.pins.push({pin:'2',pad:'P2'});p.landing.push({...p.landing[0],pin:'2'});
 assert.equal(inspectBonds(p).issues.filter(i=>i.code==='LAND_REGION_ORPHAN').length,1);
});
test('较多同脚线共享轮廓，每根线只记录最近点和禁区标识',()=>{
 const p=single({width:null,height:null,diameter:1,minEdge:1,minGap:.1});
 const n=250,count=128;
 p.regions.shapes=[shape(Array.from({length:count},(_,i)=>[300*Math.cos(2*Math.PI*i/count),25*Math.sin(2*Math.PI*i/count)]))];
 p.regions.keepouts=Array.from({length:48},(_,i)=>guard('K'+i,box(i-24,9,i-23.25,12)));
 const wires=Array.from({length:n},(_,i)=>({pin:'1',pad:'P1',wire:'W'+i,x2:(i-125)*1.5,y2:200}));
 const result=inspectLandings(p,wires,{leads:new Map([['1',p.asic.leads[0]]]),pins:new Map([['1',p.pins[0]]]),
  emit:()=>assert.fail('unexpected diagnostic'),pairRoom:()=>true,eps:1e-7,show:String});
 assert.equal(result.summary.ok,n);assert.equal(result.summary.measuredPairs,n*(n-1)/2);
 assert.ok(result.rows.every(r=>r.edgePoint.length===2&&!('outline' in r)&&!('keepouts' in r)));
});
