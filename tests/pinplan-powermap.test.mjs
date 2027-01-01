import test from 'node:test';
import assert from 'node:assert/strict';
import { powerSVG } from '../tools/pinplan/powermap.mjs';
import { powerExample } from '../tools/pinplan/examples.mjs';

const capture=(svg,id)=>svg.match(new RegExp('<g data-a="powerPin" data-id="'+id+'"[^>]*>[^]*?</g>'))?.[0]||'';
const map=(p,options={})=>powerSVG(p,{interactive:true,...options});

test('供电示例全图包含 29 个有位置的 PAD、5 条显式区域与 3 个虚线备用脚',()=>{
  const p=powerExample(),before=structuredClone(p);
  const svg=map(p,{net:'VDD18',pin:'4'});
  assert.deepEqual(p,before);
  assert.match(svg,/viewBox="0 0 560 460" width="100%" height="100%"/);
  assert.equal((svg.match(/data-a="powerPin"/g)||[]).length,29);
  assert.equal((svg.match(/tabindex="0" role="button"/g)||[]).length,29);
  assert.equal((svg.match(/data-zone=/g)||[]).length,5);
  for (const id of ['15','29','30']) assert.match(capture(svg,id),/stroke-dasharray="3 2"/);
  for (const [id,color] of [['1','#148a79'],['4','#d97835'],['13','#536881'],['27','#8059bb']])
    assert.ok(capture(svg,id).includes(color));
  assert.match(capture(svg,'4'),/#64e4ff/);
  assert.match(capture(svg,'15'),/#ffedbc/);
  assert.match(svg,/>VDD18<\/text>/);assert.match(svg,/>1\.8 V<\/text>/);
  assert.match(svg,/>已绑定\s+4<\/text>/);assert.match(svg,/>备用\s+15<\/text>/);
});
test('补入备用脚后显示真实绑定，地网的零伏不丢失',()=>{
  const p=powerExample();
  p.ports.find(r=>r.name==='VSS3').pin='30';
  const svg=map(p,{pin:'30'});
  assert.doesNotMatch(capture(svg,'30'),/stroke-dasharray/);
  assert.match(capture(svg,'30'),/#536881/);
  assert.match(svg,/>VSS<\/text>/);assert.match(svg,/>0 V<\/text>/);
  assert.match(svg,/>已绑定\s+13 · 26 · 30<\/text>/);
  assert.match(svg,/>备用\s+—<\/text>/);
});
test('每个区域均截到对应边界，西侧 Y 正向朝上，北侧 X 正向朝右',()=>{
  const p=powerExample();
  p.policy.zones=[
    {side:'W',kind:'digital',from:0,to:1000},
    {side:'N',kind:'analog',from:0,to:2000},
    {side:'S',kind:'digital',from:-2000,to:-1001}
  ];
  const svg=map(p);
  assert.match(svg,/<g data-zone="W">[^]*?<rect x="101" y="64" width="6" height="166"/);
  assert.match(svg,/<g data-zone="N">[^]*?<rect x="280" y="51" width="166" height="6"/);
  assert.doesNotMatch(svg,/data-zone="S"/);
  assert.match(capture(svg,'1'),/PAD_1/);
  const tagY=id=>Number(capture(svg,id).match(/<rect x="[^"]*" y="([^"]*)"/)[1]);
  assert.ok(tagY('1')<tagY('8'));
});
test('不能推测缺失位置，边界外和无所在边的 PAD 隐去并计数',()=>{
  const p=powerExample();
  p.asic.pads[0].x=null;p.asic.pads[1].y=2000;p.asic.pads[2].side='';
  const svg=map(p);
  for(const id of ['1','2','3'])assert.equal(capture(svg,id),'');
  assert.match(svg,/缺位置或越界\s+3 个/);
  p.asic.dieWidth=null;
  assert.match(map(p),/缺少裸片宽高/);
  assert.doesNotMatch(map({}),/NaN|Infinity|undefined/);
});
test('独立 SVG 不携带交互命令，所有用户名称作为纯文本安全转义',()=>{
  const p=powerExample();
  p.name='A"</title><script>a</script>&';
  p.pins[0].pad=p.asic.pads[0].pad='<img onerror="bad"> & 1';
  const standalone=powerSVG(p);
  assert.match(standalone,/<svg xmlns="http:\/\/www.w3.org\/2000\/svg"/);
  assert.match(standalone,/width="1120" height="920"/);
  assert.doesNotMatch(standalone,/data-a=|tabindex|<script|<img|<style|href=|url\(/i);
  assert.match(standalone,/&lt;img onerror=&quot;bad&quot;&gt; &amp; 1/);
  assert.match(standalone,/&lt;script&gt;/);
  assert.ok(standalone.endsWith('</svg>'));
});
test('大量 PAD 的标题完整，标签自动抽稀，选中脚始终保留标签',()=>{
  const p=powerExample();
  p.asic.pads=[];p.pins=[];p.ports=[];
  for(let i=0;i<4096;i++){
    const pin=String(i),pad='P'+i;
    p.asic.pads.push({pad,side:'E',x:900,y:i/2.1-980});
    p.pins.push({pin,pad,kind:'io'});
    p.ports.push({pin,name:'data['+i+']',kind:'io'});
  }
  const svg=map(p,{pin:'2048'});
  assert.equal((svg.match(/data-a="powerPin"/g)||[]).length,4096);
  assert.ok((svg.match(/<text /g)||[]).length<35);
  assert.match(capture(svg,'2048'),/>2048<\/text>/);
  assert.doesNotMatch(svg,/NaN|Infinity|undefined/);
});
