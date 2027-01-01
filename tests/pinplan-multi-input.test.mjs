import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeOA, oaMapCSV, oaSnapshotTSV, parseOAMap, parseOASnapshot } from '../tools/pinplan/oa-input.mjs';
import { normalizeProject } from '../tools/pinplan/inputs.mjs';
import { attachOA } from '../tools/pinplan/oa-plan.mjs';

const text='PINPLAN_OA\t1\tDemo\tTop\tum\nVIEW\tschematic\tmissing\nVIEW\tlayout\tpresent\nEND\t0\t0\t0\n';
const snapshot=()=>parseOASnapshot(text);
const make=oa=>normalizeProject({name:'test',ports:[],pins:[],oa:{...snapshot(),...oa}});
const legacy={lib:'IO',cell:'SUP',dx:-23,dy:20,width:32,height:54,layer:'OPEN',purpose:'drawing'};
const first={...legacy,window:'W1'};
const second={...first,window:'W2',dx:23};
const pair={openings:[first,second],wires:[
  {wire:'WB-04a',pad:'PAD_4',window:'W1',pin:'A4',dx:0,dy:-12.25},
  {wire:'WB-04b',pad:'PAD_4',window:'W2',pin:'A4',dx:0,dy:12.25}
]};
const headers={openings:'lib,cell,window,dx,dy,width,height,layer,purpose',wires:'wire,pad,window,pin,dx,dy'};

test('多焊窗表和逐线表能按编号和原顺序回读 CSV、换序 TSV、JSON',()=>{
  for(const key of Object.keys(headers)){
    const csv=oaMapCSV(key,pair[key]);
    assert.equal(csv.split('\r\n')[0],headers[key]);
    assert.deepEqual(parseOAMap(key,'\ufeff'+csv),pair[key]);
    const tsv=csv.trim().split('\r\n').map(s=>s.split(',').reverse().join('\t')).join('\n');
    assert.deepEqual(parseOAMap(key,tsv),pair[key]);
    assert.deepEqual(parseOAMap(key,headers[key]),[]);
    assert.throws(()=>parseOAMap(key,headers[key].replace('dy','dx')),/表头/);
    assert.throws(()=>parseOAMap(key,headers[key]+'\n1,2'),/列数/);
    assert.throws(()=>parseOAMap(key,csv+'extra'),/列数/);
    assert.throws(()=>oaMapCSV(key,[{...pair[key][0],extra:1}]),/未知/);
  }
  const raw={...pair.wires[0],wire:'001',pad:'IO, "焊盘" 03',pin:'a4',dx:'-2.5e1',dy:'+0.5'};
  assert.deepEqual(parseOAMap('wires',oaMapCSV('wires',[raw])),[{...raw,pin:'A4',dx:-25,dy:0.5}]);
  const p=make(pair);
  assert.deepEqual(normalizeProject(JSON.parse(JSON.stringify(p))),p);
  assert.equal(oaSnapshotTSV(p.oa),text);
  assert.deepEqual(parseOASnapshot(oaSnapshotTSV(p.oa)),snapshot());
});

test('按库、单元、焊窗编号唯一，全工程线号唯一，保留一对多和待核对的端点',()=>{
  const more=[first,second,{...first,lib:'Other'},{...first,cell:'Other'}];
  assert.deepEqual(parseOAMap('openings',oaMapCSV('openings',more)),more);
  assert.throws(()=>make({...pair,openings:[first,{...first,dx:0,layer:'OTHER'}]}),/重复/);
  assert.throws(()=>make({...pair,wires:[pair.wires[0],{...pair.wires[1],wire:pair.wires[0].wire}]}),/重复/);
  const alternatives=[pair.wires[0],{...pair.wires[0],wire:'WB-04c'}];
  assert.deepEqual(make({...pair,wires:alternatives}).oa.wires,alternatives);
  for(const key of Object.keys(headers)){
    const csv=oaMapCSV(key,pair[key]);
    assert.throws(()=>parseOAMap(key,csv+csv.split('\r\n')[1]),/重复/);
    assert.throws(()=>oaMapCSV(key,new Array(4097)),/4096/);
  }
});

test('双表必须成组出现，空数组可往返，不能混用单窗与多窗',()=>{
  for(const v of [{openings:[]},{wires:[]},{windows:[],...pair},{windows:undefined,...pair}]){
    assert.throws(()=>make(v),/openings.*wires/);
  }
  for(const key of Object.keys(headers)){
    for(const bad of [undefined,null,0,false,{},'',[null],new Array(1)])assert.throws(()=>make({...pair,[key]:bad}));
  }
  for(const openings of [[],pair.openings])for(const wires of [[],pair.wires]){
    const oa=normalizeOA(JSON.parse(JSON.stringify(make({openings,wires}).oa)));
    assert.deepEqual(oa.openings,openings);assert.deepEqual(oa.wires,wires);assert.ok(!Object.hasOwn(oa,'windows'));
  }
});

test('标识符、必要列、数值范围、公式及非法控制字符均在导入时校验',()=>{
  for(const key of Object.keys(headers)){
    const row=pair[key][0];
    for(const field of Object.keys(row)){
      const { [field]:discard,...missing }=row;
      assert.throws(()=>make({...pair,[key]:[missing]}));
      const nums=['dx','dy','width','height'].includes(field);
      const bad=[null,undefined,false,'','\t','\u200bA','＝A1','+1=1','@x','<script>','x\nz',' A',NaN,Infinity,-Infinity];
      if(nums)bad.push('1e-999','1e999','2 um',10000001,-10000001,'-1+4');
      if(['width','height'].includes(field))bad.push(0,-1,'-0');
      if(['wire','window','pin'].includes(field))bad.push('A B',';','A?','A"B','☃','x'.repeat(129));
      for(const value of bad)assert.throws(()=>oaMapCSV(key,[{...row,[field]:value}]),field);
    }
  }
});

test('同顶层双表可独立替换，切换视图清空旧记录，跨模式不借用原表',()=>{
  const p=make(pair),s=make({windows:[legacy]}),raw=snapshot();
  const rebound=attachOA(p,raw);
  assert.deepEqual(rebound,p);
  rebound.oa.wires[0].dx=25;rebound.oa.openings[0].width=13;
  assert.equal(p.oa.wires[0].dx,0);assert.equal(p.oa.openings[0].width,32);
  assert.deepEqual(attachOA(p,raw,{wires:[]}),make({...pair,wires:[]}));
  assert.deepEqual(attachOA(p,raw,{openings:[]}),make({...pair,openings:[]}));
  assert.deepEqual(attachOA(p,raw,{windows:[legacy]}),s);
  assert.deepEqual(attachOA(p,p.oa,{windows:[legacy]}),s);
  assert.deepEqual(attachOA(s,raw,pair),p);
  assert.deepEqual(attachOA(s,s.oa,pair),p);
  assert.deepEqual(attachOA(make({}),raw,pair),p);
  assert.throws(()=>attachOA(p,raw,{wires:null}));
  assert.throws(()=>attachOA(p,raw,{windows:[],...pair}));
  assert.throws(()=>attachOA(s,raw,{openings:[]}));
  for(const change of [{lib:'Other'},{cell:'Other'}]){
    const next={...raw,...change};
    assert.deepEqual(attachOA(p,next),make({...change,openings:[],wires:[]}));
    assert.deepEqual(attachOA(p,next,pair),make({...change,...pair}));
    assert.throws(()=>attachOA(p,next,{wires:[]}));
    assert.throws(()=>attachOA(p,next,{openings:[]}));
  }
});

test('按绑定实例与对应主单元的实际组合限制展开量，精确接受 65536 个焊窗',()=>{
  const openings=Array.from({length:256},(_,i)=>({...first,window:'W'+i}));
  const instances=Array.from({length:257},(_,i)=>({name:'I'+i,lib:'IO',cell:'SUP',orient:'R0',x1:0,x2:100,y1:0,y2:150,links:[]}));
  const bindings=instances.map((r,i)=>({instance:r.name,pad:'P'+i,side:'W',locked:false}));
  const input={openings,wires:[],instances,bindings};
  assert.equal(make({...input,bindings:bindings.slice(0,256)}).oa.bindings.length,256);
  assert.throws(()=>make(input),/65536/);
  instances[256].lib='Other';
  assert.equal(make(input).oa.instances.length,257);
  assert.throws(()=>make({...input,openings:[...openings,{...first,lib:'Other'}]}),/65536/);
});
