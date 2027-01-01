import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeOA, oaMapCSV, oaSnapshotTSV, parseOAMap, parseOASnapshot } from '../tools/pinplan/oa-input.mjs';
import { normalizeProject } from '../tools/pinplan/inputs.mjs';
import { attachOA } from '../tools/pinplan/oa-plan.mjs';

const header='lib,cell,dx,dy,width,height,layer,purpose';
const row={lib:'PAD_LIB',cell:'IO18',dx:-15.25,dy:3,width:42,height:31.75,layer:'OPEN',purpose:'drawing'};
const snapshot='PINPLAN_OA\t1\tDemo\tTop\tum\nVIEW\tschematic\tmissing\nVIEW\tlayout\tpresent\nEND\t0\t0\t0\n';
const parsed=()=>parseOASnapshot(snapshot);
const make=options=>normalizeProject({name:'UnitTest',ports:[],pins:[],oa:{...parsed(),...options}});
const parse=text=>parseOAMap('windows',text);
const write=rows=>oaMapCSV('windows',rows);

test('焊窗映射 · 有符号偏移量、正尺寸、带引号的 CSV 与换序 TSV 均可回读',()=>{
  assert.equal(write([]),header+'\r\n');
  assert.deepEqual(parse(header),[]);
  assert.deepEqual(parse('\ufeff'+header+'\r\n"PAD_LIB","IO18","-15.25",+3,4.2e1,31.75,OPEN,drawing\r\n'),[row]);
  const tsv='cell\tlib\twidth\theight\tdx\tdy\tpurpose\tlayer\nIO18\tPAD_LIB\t42\t31.75\t-15.25\t3\t"drawing"\tOPEN';
  assert.deepEqual(parse(tsv),[row]);
  const data=[row,{...row,lib:'芯片,IO',dx:0,dy:-0.125,layer:'PASS',purpose:'pin'}];
  assert.deepEqual(parse(write(data)),data);
  assert.deepEqual(normalizeOA({...parsed(),windows:[{...row,dx:'-15.25',dy:'3',width:'42'}]}).windows,[row]);
});

test('焊窗映射 · 按库名和主单元名唯一，不允许相同主单元出现两种开口',()=>{
  assert.throws(()=>write([row,{...row,purpose:'pin'}]),/重复/);
  assert.throws(()=>parse(write([row])+write([row]).split('\r\n')[1]),/重复/);
  assert.throws(()=>make({windows:[row,{...row,layer:'ALT'}]}),/重复/);
  assert.equal(parse(write([row,{...row,cell:'IO33'},{...row,lib:'IO_OTHER'}])).length,3);
  assert.throws(()=>write(new Array(4097)),/4096/);
});

test('焊窗映射 · 拒绝非数值、非正尺寸、越界、量纲混入或缺列',()=>{
  for(const field of ['dx','dy','width','height']){
    const invalid=[null,undefined,false,NaN,Infinity,-Infinity,'','0x11','12um','-1e-9999','2e999','4 2',' 1','=0','-1+1',1e7+1,-1e7-1];
    if(field==='width'||field==='height')invalid.push(0,'0',-1,'-0');
    for(const value of invalid)assert.throws(()=>make({windows:[{...row,[field]:value}]}),/windows/);
  }
  for(const field of ['lib','cell','layer','purpose']){
    for(const value of ['',null,false,undefined,' drawing','a\tb','@call','＝A1','a\u202eb','<script>'])
      assert.throws(()=>write([{...row,[field]:value}]),/windows/);
  }
  assert.throws(()=>write([{...row,extra:1}]),/未知/);
  for(const text of ['',header.replace('dy','dx'),header.replace(',purpose',''),header+'\nA,B,0,0,1,1,OPEN',
    header+'\nA,B,0,0,1,1,,drawing',header+'\nA,B,0,0,1,1,OPEN,"drawing',header+'\nA,B,0,0,1,1,OPEN,drawing,other'])
    assert.throws(()=>parse(text));
});

test('焊窗映射 · 工程区分旧版缺省和启用空表，原始 OA v1 快照保持独立',()=>{
  const legacy=make({});
  assert.ok(!Object.hasOwn(legacy.oa,'windows'));
  for(const windows of [[],[row]]){
    const p=make({windows});
    assert.deepEqual(normalizeProject(JSON.parse(JSON.stringify(p))).oa.windows,windows);
    assert.equal(oaSnapshotTSV(p.oa),snapshot);
    assert.deepEqual(parseOASnapshot(oaSnapshotTSV(p.oa)),legacy.oa);
  }
  for(const windows of [null,undefined,0,false,'',{},[null]])assert.throws(()=>make({windows}),/windows/);
});

test('焊窗映射 · 同顶层保留表，切换库或单元时清空且不降级，显式新表优先',()=>{
  const p=make({windows:[row]});
  const refreshed=attachOA(p,parsed());
  assert.deepEqual(refreshed.oa.windows,[row]);
  refreshed.oa.windows[0].dx=40;
  assert.deepEqual(p.oa.windows,[row]);
  for(const change of [{cell:'OtherTop'},{lib:'OtherLib'}]){
    const other={...parsed(),...change};
    assert.deepEqual(attachOA(p,other).oa.windows,[]);
    assert.deepEqual(attachOA(make({windows:[]}),other).oa.windows,[]);
    assert.ok(!Object.hasOwn(attachOA(make({}),other).oa,'windows'));
    const windows=[{...row,cell:'NEW'}];
    assert.deepEqual(attachOA(p,other,{windows}).oa.windows,windows);
  }
  assert.deepEqual(attachOA(p,parsed(),{windows:[]}).oa.windows,[]);
  assert.throws(()=>attachOA(p,parsed(),{windows:null}),/windows/);
});
