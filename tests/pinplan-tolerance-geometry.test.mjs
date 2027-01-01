import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectBonds } from '../tools/pinplan/bondcheck.mjs';
import { toleranceExample } from '../tools/pinplan/examples.mjs';

const source=['bridge-multi.tsv','openings.csv'].map(f=>readFileSync(new URL('../tools/pinplan/examples/'+f,import.meta.url),'utf8'));
const demo=mode=>toleranceExample(...source,mode);
const line=(rows,id='B04B')=>rows.find(r=>r.wire===id);
const close=(a,b)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<1e-10,a+' ≠ '+b);
const codes=g=>g.issues.filter(i=>i.code.startsWith('TOL_')).map(i=>i.code);
const zero=wire=>({wire,diePosition:0,dieDiameterPlus:0,landPosition:0,landDiameterPlus:0,source:'Fixture A'});
function north(xs=[0]){
  const pins=xs.map((_,i)=>({pin:String(i+1),pad:'P'+(i+1)}));
  const wires=pins.map(({pin,pad})=>({wire:'B'+pin,pin,pad,window:'W1',dx:0,dy:0}));
  const rule={dx:0,dy:0,diameter:8,minEdge:1,minGap:2};
  return {
    pins,ports:pins.map(({pin})=>({pin,name:'n'+pin,kind:'io'})),
    asic:{dieWidth:2000,dieHeight:200,packageWidth:2200,packageHeight:500,maxLength:500,maxAngle:85,minGap:0,minPitch:0,
      cells:[{cell:'IO',kind:'io',width:20,depth:30}],
      pads:pins.map(({pad},i)=>({pad,side:'N',x:xs[i],y:75,cell:'IO'})),
      leads:pins.map(({pin},i)=>({pin,x:xs[i],y:175}))},
    oa:{layout:true,originX:0,originY:0,masters:[{lib:'L',cell:'IO',ioCell:'IO'}],
      bindings:pins.map(({pad})=>({pad,instance:'X'+pad,side:'N'})),
      instances:pins.map(({pad},i)=>({name:'X'+pad,lib:'L',cell:'IO',orient:'R0',x1:xs[i]-10,x2:xs[i]+10,y1:60,y2:90})),
      openings:[{lib:'L',cell:'IO',window:'W1',width:20,height:30,dx:0,dy:0,layer:'M3',purpose:'drawing'}],wires},
    die:wires.map(({wire})=>({wire,...rule})),
    landing:pins.map(({pin})=>({pin,width:20,height:30,...rule})),
    tolerances:wires.map(w=>zero(w.wire))
  };
}

test('未启用公差时无额外输出，零公差完全重现名义结果且不共用可变字段',()=>{
  const p=demo();p.tolerances=p.oa.wires.map(w=>zero(w.wire)).reverse();
  const saved=structuredClone(p),base=structuredClone(p);delete base.tolerances;
  const nominal=inspectBonds(base),{tolerance:t,...rest}=inspectBonds(p);
  assert.ok(!('tolerance' in nominal));assert.deepEqual(rest,nominal);assert.deepEqual(p,saved);
  assert.deepEqual(t.summary,{...nominal.dual.summary,newErrors:0});
  for(const key of ['die','landing']){
    assert.deepEqual(t[key].summary,nominal[key].summary);
    for(const n of nominal[key].rows){
      const r=line(t[key].rows,n.wire);
      assert.deepEqual(r,{...n,position:0,diameterPlus:0,source:'Fixture A',maxDiameter:n.diameter,
        allowance:0,nominalEdge:n.edge,nominalGap:n.gap,nominalStatus:n.status});
    }
  }
  line(t.landing.rows).edgePoint[0]=42;line(t.die.rows).codes.push('changed');
  assert.deepEqual(rest,nominal);
});

test('双端同一线新增冲突只计一次，独立验算旋转禁区和裸片余量',()=>{
  const p=demo(),saved=structuredClone(p),g=inspectBonds(p),t=g.tolerance;
  const d=line(t.die.rows),l=line(t.landing.rows),r=line(t.rows);
  const gap=48-27*Math.sqrt(3)/2-14;
  assert.deepEqual(codes(g),['TOL_DIE_EDGE','TOL_LAND_KEEPOUT_EDGE']);
  for(const i of g.issues)assert.deepEqual([i.wires,i.pads,i.pins,i.ports],[['B04B'],['PAD_4'],['4'],['VDD18']]);
  assert.deepEqual([d.nominalEdge,d.diameter,d.maxDiameter,d.position,d.diameterPlus,d.allowance],[4.5,20,21,1,1,1.5]);
  assert.deepEqual([d.left,d.right,d.bottom,d.top,d.edge,d.margin],[15.5,15.5,6,3,3,-1]);
  assert.deepEqual([d.usableWidth,d.usableHeight,d.fits,d.nominalGap,d.gap],[23,1,true,28.5,26]);
  assert.deepEqual([l.diameter,l.maxDiameter,l.allowance,l.keepoutId,l.limiting],[28,30,2,'K4_TOP','keepout']);
  close(l.nominalEdge,gap);close(l.keepoutEdge,gap-2);close(l.edge,gap-2);close(l.outerEdge,22.5);
  assert.deepEqual([l.nominalGap,l.gap,l.gapMargin],[18,15,5]);
  assert.deepEqual([r.nominalStatus,r.nominalMargin,r.dieStatus,r.landStatus,r.limiting],['ok',.5,'error','error','landEdge']);
  close(r.margin,gap-12);close(t.summary.minMargin,gap-12);
  assert.deepEqual([g.dual.summary.ok,t.summary.ok,t.summary.errors,t.summary.newErrors],[30,29,1,1]);
  assert.deepEqual([t.die.summary.ruledPairs,t.landing.summary.ruledPairs],[435,435]);
  assert.deepEqual(p,saved);
});

test('公差不移动投影、焊窗、封装坐标或标称记录',()=>{
  const p=demo(),base=structuredClone(p);delete base.tolerances;
  const before=inspectBonds(base),g=inspectBonds(p);
  for(const key of ['die','landing','dual','wires','summary'])assert.deepEqual(g[key],before[key],key);
  for(const key of ['die','landing'])for(const n of g[key].rows){
    const t=line(g.tolerance[key].rows,n.wire);
    for(const field of ['cx','cy','x','y','diameter','width','height','minEdge','minGap'])assert.equal(t[field],n[field]);
    for(const field of ['left','right','bottom','top','outerEdge','keepoutEdge','edge','margin'])
      if(Number.isFinite(n[field]))close(t[field],n[field]-t.allowance);
  }
});

test('位移为圆盘半径，直径增量折半，零可行宽度与无解严格区分',()=>{
  for(const [move,plus,fit,margin,status] of [[4,2,true,0,'ok'],[4+1e-8,2,true,-1e-8,'ok'],
    [4+1e-6,2,false,-1e-6,'error'],[2,2,true,2,'ok'],[6,0,false,-1,'error']]){
    const p=north();Object.assign(p.tolerances[0],{diePosition:move,dieDiameterPlus:plus});
    const t=inspectBonds(p).tolerance,r=t.die.rows[0];
    assert.deepEqual([r.maxDiameter,r.fits,r.status],[8+plus,fit,status]);
    close(r.margin,margin);close(r.usableWidth,Math.max(0,2*margin));close(r.usableHeight,10+2*margin);
    assert.equal(t.landing.rows[0].margin,5);
  }
});

test('两端线对分别计算欧氏距离、独立位移和最大直径，取较严要求',()=>{
  const p=north([0,24]);p.die[0].dy=5;p.die[1].dy=-5;
  p.die[0].minGap=10;p.die[1].minGap=12;
  Object.assign(p.tolerances[0],{diePosition:1,dieDiameterPlus:4,landPosition:1});
  Object.assign(p.tolerances[1],{diePosition:2,dieDiameterPlus:2,landDiameterPlus:2});
  const g=inspectBonds(p),t=g.tolerance;
  assert.deepEqual(codes(g),[]);
  // Die: sqrt(24²+10²) − (1+2) − (12+10)/2 = 12. Package: 24 − 1 − (8+10)/2 = 14.
  for(const d of t.die.rows)assert.deepEqual([d.nominalGap,d.gap,d.gapRule,d.gapMargin],[18,12,12,0]);
  for(const l of t.landing.rows)assert.deepEqual([l.nominalGap,l.gap,l.gapRule,l.gapMargin],[16,14,2,12]);
  p.die[1].minGap=13;const h=inspectBonds(p);
  assert.deepEqual(codes(h),['TOL_DIE_GAP']);assert.deepEqual(h.issues[0].wires,['B1','B2']);
  assert.deepEqual(h.tolerance.rows.map(r=>[r.margin,r.limiting]),[[-1,'dieGap'],[-1,'dieGap']]);
  assert.equal(h.tolerance.summary.newErrors,2);
});

test('位移圆盘相交后中心距下限为零，过量位移不会虚增重叠深度',()=>{
  const p=north([0,24]);
  Object.assign(p.tolerances[0],{diePosition:15,dieDiameterPlus:4,landPosition:30});
  Object.assign(p.tolerances[1],{diePosition:20,dieDiameterPlus:2,landDiameterPlus:2});
  const g=inspectBonds(p),t=g.tolerance;
  assert.equal(t.die.summary.minGap,-11);assert.equal(t.landing.summary.minGap,-9);
  assert.equal(codes(g).filter(c=>c==='TOL_DIE_OVERLAP').length,1);
  assert.equal(codes(g).filter(c=>c==='TOL_LAND_OVERLAP').length,1);
  assert.equal(t.summary.newErrors,2);
});

test('最坏最近球可变，最紧邻球另算，输入次序与并列距离不改变选择',()=>{
  const p=north([0,24,-30]);p.tolerances[2].diePosition=7;p.die[1].minGap=15;
  for(let i=0;i<2;i++){
    const g=inspectBonds(p),t=line(g.tolerance.die.rows,'B1');
    assert.equal(line(g.die.rows,'B1').nearest,'B2');
    assert.deepEqual([t.nearest,t.gap,t.gapRule,t.gapMargin,t.worstNeighbor,t.worstGapMargin],['B3',15,2,13,'B2',1]);
    assert.deepEqual([line(g.tolerance.rows,'B1').limiting,line(g.tolerance.rows,'B1').margin],['dieGap',1]);
    p.oa.wires.reverse();p.tolerances.reverse();
  }
  line(p.tolerances,'B3').diePosition=6;
  assert.equal(line(inspectBonds(p).tolerance.die.rows,'B1').nearest,'B2');
});

test('最坏间距由名义非最近线决定时必须检出该对冲突',()=>{
  const p=north([0,24,-30]);p.tolerances[2].landPosition=7;p.landing[2].minGap=16;
  const g=inspectBonds(p),r=g.tolerance.landing.rows[0];
  assert.deepEqual([g.landing.rows[0].nearest,r.nearest,r.worstNeighbor,r.worstGapMargin],['B2','B3','B3',-1]);
  assert.deepEqual(g.issues.find(i=>i.code==='TOL_LAND_GAP').wires,['B1','B3']);
  assert.deepEqual([g.tolerance.rows[0].limiting,g.tolerance.rows[0].margin],['landGap',-1]);
});

test('任一端公差缺项不借用另一端数据，不使用标称值代替最坏值',()=>{
  for(const key of ['diePosition','dieDiameterPlus','landPosition','landDiameterPlus']){
    const p=north([0,24,-30]);p.tolerances[0][key]=null;
    const g=inspectBonds(p),t=g.tolerance,die=key.startsWith('die');
    const [unknown,other]=die?[t.die,t.landing]:[t.landing,t.die],r=unknown.rows[0];
    assert.deepEqual(codes(g),[die?'TOL_DIE_INCOMPLETE':'TOL_LAND_INCOMPLETE']);
    assert.equal(r.maxDiameter,key.endsWith('Plus')?null:8);
    assert.deepEqual([r.left,r.right,r.top,r.bottom,r.edge,r.margin,r.gap,r.gapMargin,r.worstGapMargin,r.allowance],Array(10).fill(null));
    assert.deepEqual([r.nearest,r.worstNeighbor,r.status],['','','unknown']);
    if(die)assert.deepEqual([r.usableWidth,r.usableHeight,r.fits],[null,null,null]);
    assert.deepEqual([unknown.summary.measuredPairs,unknown.summary.ruledPairs,unknown.summary.unknownPairs],[1,1,2]);
    assert.equal(other.summary.unknownPairs,0);assert.equal(other.summary.ok,3);
    assert.deepEqual([t.summary.unknowns,t.summary.newErrors],[1,0]);
  }
});

test('空表、缺行和大小写不符的孤儿线号显式待核对，缺行两端共用一条诊断',()=>{
  const p=north([0,24]);p.tolerances=[];
  const g=inspectBonds(p);
  assert.deepEqual(codes(g),['TOL_RULE_MISSING','TOL_RULE_MISSING']);
  assert.deepEqual(g.tolerance.summary,{total:2,ok:0,errors:0,unknowns:2,minMargin:null,newErrors:0});
  assert.equal(g.tolerance.landing.summary.unknownPairs,1);assert.equal(g.tolerance.die.summary.unknownPairs,1);
  p.tolerances=[zero('b1'),zero('B2')];const h=inspectBonds(p);
  assert.deepEqual(h.issues.map(i=>[i.code,i.wires]),[['TOL_RULE_ORPHAN',['b1']],['TOL_RULE_MISSING',['B1']]]);
  assert.deepEqual(h.tolerance.rows.map(r=>r.status),['unknown','ok']);
});

test('缺少公差分量时仍以另一项已知下限证明违规，不填造精确边距或球距',()=>{
  const p=north([0,24]);p.die[1].minGap=12;
  Object.assign(p.tolerances[0],{diePosition:7,dieDiameterPlus:null});
  const g=inspectBonds(p),t=g.tolerance;
  assert.deepEqual(codes(g),['TOL_DIE_INCOMPLETE','TOL_DIE_EDGE','TOL_DIE_GAP']);
  assert.deepEqual([t.die.rows[0].fits,t.die.rows[0].margin,t.die.rows[0].gap],[false,null,null]);
  assert.equal(t.die.summary.measuredPairs,0);assert.equal(t.summary.errors,2);
  assert.ok(g.issues.filter(i=>i.level==='error').every(i=>i.message.includes('至多')));
});

test('标称缺少一轴或最小间距时保留能确认的公差违规，名义待定线不算新增失败',()=>{
  const p=north([0,24]);p.die[0].dy=null;p.die[0].dx=5;p.tolerances[0].diePosition=1;
  p.landing[0].minGap=null;p.landing[1].minGap=15;p.tolerances[0].landPosition=2;
  const g=inspectBonds(p),t=g.tolerance;
  assert.deepEqual(codes(g),['TOL_DIE_EDGE','TOL_LAND_GAP']);
  assert.deepEqual([t.die.rows[0].right,t.die.rows[0].edge,t.die.rows[0].margin],[0,null,null]);
  assert.deepEqual([t.landing.rows[0].gap,t.landing.rows[0].gapRule,t.landing.rows[0].gapMargin],[14,null,null]);
  assert.deepEqual([t.landing.summary.measuredPairs,t.landing.summary.ruledPairs,t.landing.summary.unknownPairs],[1,0,1]);
  assert.equal(t.rows[0].nominalStatus,'unknown');assert.equal(t.summary.errors,2);assert.equal(t.summary.newErrors,1);
});

test('缺坐标时若尺寸已能证明公差后无解，不能仅将其列为待核对',()=>{
  const p=north();p.die[0].dx=null;p.tolerances[0].diePosition=6;
  const g=inspectBonds(p),d=g.tolerance.die.rows[0];
  assert.deepEqual([d.fits,d.usableWidth,d.usableHeight,d.margin,d.status],[false,0,8,null,'error']);
  assert.deepEqual(codes(g),['TOL_DIE_NO_FIT']);
});

test('名义边距及同一对名义冲突不重复发报，其他新冲突仍逐对定位',()=>{
  const p=north([0,24,-30]);p.die[0].dx=6;p.die[1].minGap=11;
  p.tolerances[0].diePosition=12;p.die[2].minGap=17;
  const g=inspectBonds(p),t=g.tolerance;
  assert.deepEqual(g.issues.map(i=>[i.code,i.wires]),[
    ['DIE_EDGE',['B1']],['DIE_GAP',['B1','B2']],['TOL_DIE_GAP',['B1','B3']]]);
  assert.deepEqual(t.rows.map(r=>r.nominalStatus),['error','error','ok']);
  assert.deepEqual([t.summary.errors,t.summary.newErrors],[3,1]);
  assert.equal(t.die.rows[0].gap,-2);assert.deepEqual(t.die.rows[1].codes,['DIE_GAP']);
});

test('密集冲突逐对计数，截断明细后仍保留全部线号和状态',()=>{
  const n=20,p=north(Array.from({length:n},(_,i)=>24*i));
  p.tolerances.forEach(t=>t.diePosition=500);
  const g=inspectBonds(p),t=g.tolerance,shown=g.issues.filter(i=>i.code==='TOL_DIE_OVERLAP');
  const bucket=g.issues.find(i=>i.originalCode==='TOL_DIE_OVERLAP');
  assert.equal(shown.length,96);assert.equal(bucket.count,n*(n-1)/2-96);
  assert.equal(new Set([...shown,bucket].flatMap(i=>i.wires)).size,n);
  assert.deepEqual([t.summary.errors,t.summary.newErrors,t.die.summary.ruledPairs],[n,n,n*(n-1)/2]);
  assert.ok(t.die.rows.every(r=>r.codes.includes('TOL_DIE_OVERLAP')));
});

test('直接几何入口拒绝缺依赖和重复线号',()=>{
  const p=north();p.tolerances.push(zero('B1'));assert.throws(()=>inspectBonds(p),/重复线号/);
  const q=north();delete q.die;assert.throws(()=>inspectBonds(q),/裸片落点/);
});
