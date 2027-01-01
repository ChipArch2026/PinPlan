import test from 'node:test';
import assert from 'node:assert/strict';
import { oaComparisonSVG } from '../tools/pinplan/oa-map.mjs';
import { bondExample } from '../tools/pinplan/examples.mjs';

function fixture(){
  const p=bondExample(),originX=3000,originY=-1100;
  p.oa={originX,originY,instances:[]};
  const rows=p.asic.pads.map(q=>{
    const port=p.ports.find(t=>'PAD_'+t.pin===q.pad);
    const x=q.x,y=q.pad==='PAD_2'?510:q.pad==='PAD_3'?306:q.y;
    const w='WE'.includes(q.side)?155:105,h=w===155?105:155;
    const instance='I_'+q.pad;
    p.oa.instances.push({name:instance,orient:'R90',x1:x+originX-w/2,y1:y+originY-h/2,x2:x+originX+w/2,y2:y+originY+h/2});
    return {port:port.name,pin:port.pin,pad:q.pad,instance,actualX:x,actualY:y,dx:x-q.x,dy:y-q.y,distance:Math.hypot(x-q.x,y-q.y),status:y===q.y?'consistent':'error'};
  });
  return {p,audit:{rows,issues:[]}};
}

const group=(svg,pin)=>svg.match(new RegExp('<g data-a="oaPin" data-id="'+pin+'"[^>]*>[^]*?</g>'))?.[0]||'';
const map=(p,audit,pin='')=>oaComparisonSVG(p,audit,{pin,interactive:true});

test('俯视按同一比例绘制 26 个真实外框和计划中心，减去 OA 原点，禁止二次旋转',()=>{
  const {p,audit}=fixture(),before=structuredClone({p,audit});
  const svg=map(p,audit);
  assert.deepEqual({p,audit},before);
  assert.match(svg,/viewBox="0 0 560 460" width="100%" height="100%"/);
  assert.equal((svg.match(/data-a="oaPin"/g)||[]).length,26);
  assert.equal((svg.match(/tabindex="0" role="button"/g)||[]).length,26);
  assert.equal((svg.match(/stroke="#58c9b3"/g)||[]).length,26);
  assert.equal((svg.match(/<circle /g)||[]).length,26);
  assert.match(svg,/一致 24 · 冲突 2 · 待定 0/);
  assert.match(group(svg,'2'),/<title>管脚 2 · test_en · PAD_2/);
  // x=-967.5, upper y=562.5, 155 x 105 µm at 0.164 px/µm.
  assert.match(group(svg,'2'),/<rect x="121\.33" y="123\.75" width="25\.42" height="17\.22"/);
  assert.match(group(svg,'14'),/width="17\.22" height="25\.42"/);
  assert.match(svg,/<circle cx="134\.04" cy="165\.816"/);
});

test('两颗 PAD 互换时箭头逐条从计划指向实际，弧线分开且不吞掉点击',()=>{
  const {p,audit}=fixture();
  const svg=map(p,audit,'2');
  const arcs=Array.from(svg.matchAll(/d="M([\d.]+) ([\d.]+) Q([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+)"/g),m=>m.slice(1).map(Number));
  assert.equal(arcs.length,2);
  assert.deepEqual(arcs.map(([x,y,,,u,v])=>[x,y,u,v]).sort((a,b)=>a[1]-b[1]),[
    [134.04,132.36,134.04,165.816],[134.04,165.816,134.04,132.36]
  ]);
  assert.ok((arcs[0][2]-134.04)*(arcs[1][2]-134.04)<0);
  assert.match(svg,/<g pointer-events="none"><path /);
  for(const id of ['2','3']){
    assert.match(group(svg,id),/stroke="transparent" stroke-width="16" pointer-events="stroke"/);
    assert.match(group(svg,id),/fill="transparent" pointer-events="all"/);
  }
  assert.match(group(svg,'2'),/#64e4ff/);
  assert.doesNotMatch(group(svg,'3'),/#64e4ff/);
  assert.match(svg,/>test_en<\/text>/);
  assert.match(svg,/>ΔX 0\s+ΔY \+204 µm<\/text>/);
  assert.match(map(p,audit,'3'),/>ΔX 0\s+ΔY -204 µm<\/text>/);
});

test('裸片尺寸、快照中心、外框及计划坐标缺失时给出提示，不将空值视为零',()=>{
  const {p,audit}=fixture();
  assert.match(map({},{}),/缺少裸片宽高/);
  assert.match(map(p,{}),/暂无 OA 对照记录/);
  p.oa.originX=null;
  const noOrigin=map(p,audit,'3');
  assert.match(noOrigin,/缺少 OA 裸片中心，未绘实际外框/);
  assert.match(noOrigin,/坐标差值待定/);
  assert.doesNotMatch(noOrigin,/#58c9b3|#ff7568|NaN|Infinity|undefined/);
  assert.equal((noOrigin.match(/<circle /g)||[]).length,26);
  p.oa.originX=3000;
  p.oa.instances[0].y2=null;
  p.asic.pads[1].y=null;
  const partial=map(p,audit,'2');
  assert.match(partial,/缺 OA 外框或中心 1/);
  assert.match(partial,/缺计划坐标 1/);
  assert.doesNotMatch(group(partial,'1'),/#58c9b3/);
  assert.match(group(partial,'2'),/#58c9b3/);
  assert.equal((partial.match(/<circle /g)||[]).length,25);
  assert.equal((partial.match(/stroke="#ff7568"/g)||[]).length,1);
});

test('越界 OA 实例纳入同一投影范围，不拉伸裸片或夹在边界上',()=>{
  const {p,audit}=fixture();
  const r=audit.rows[0],i=p.oa.instances[0];
  Object.assign(i,{x1:6850,x2:7000});
  Object.assign(r,{actualX:3925,dx:3925-p.asic.pads[0].x});
  const svg=map(p,audit,'1');
  assert.match(svg,/x="227\.5" y="163\.5" width="105" height="105" fill="#173b3e"/);
  assert.match(group(svg,'1'),/<rect x="482\.125" y="[\d.]+" width="7\.875" /);
  assert.doesNotMatch(svg,/NaN|undefined|Infinity/);
});

test('跨过裸片中心的偏移箭头不会遮挡坐标读数',()=>{
  const {p,audit}=fixture();
  const r=audit.rows[0],i=p.oa.instances[0];
  Object.assign(i,{x1:3812.5,x2:3967.5,y1:-1866.5,y2:-1761.5});
  Object.assign(r,{actualX:890,actualY:-714,dx:1780,dy:-1428});
  const svg=map(p,audit,'1');
  assert.match(svg,/<text x="280" y="9"[^>]*>[^<]*ΔX \+1780\s+ΔY -1428 µm<\/text>/);
});

test('独立图无脚本、交互标记或外部引用，动态名称和属性均转义',()=>{
  const {p,audit}=fixture();
  p.name='A"</title><script>x</script>&';
  audit.rows[0].pin='X" onclick="x';
  audit.rows[0].port='<img onerror="x">';
  const exported=oaComparisonSVG(p,audit);
  assert.match(exported,/width="1120" height="920"/);
  assert.match(exported,/&lt;script&gt;/);
  assert.match(exported,/&lt;img onerror=&quot;x&quot;&gt;/);
  assert.doesNotMatch(exported,/data-a=|tabindex|role="button"|<script|<img|<style|href=|url\(/i);
  assert.match(map(p,audit),/data-id="X&quot; onclick=&quot;x"/);
  assert.ok(exported.endsWith('</svg>'));
});

test('超量时优先绘制所选与冲突管脚，并明确提示未绘条数和省略脚号',()=>{
  const {p,audit}=fixture();
  audit.rows=Array.from({length:4096},(_,k)=>({...audit.rows[0],pin:String(k),status:k===3888?'error':'consistent'}));
  const svg=map(p,audit,'4095');
  assert.match(svg,/超出绘图上限，未绘 3328 条/);
  assert.match(svg,/省略脚号 767/);
  assert.equal((svg.match(/data-a="oaPin"/g)||[]).length,768);
  assert.match(group(svg,'4095'),/>4095<\/text>/);
  assert.ok(group(svg,'3888'));
  assert.doesNotMatch(svg,/NaN|undefined|Infinity/);
});
