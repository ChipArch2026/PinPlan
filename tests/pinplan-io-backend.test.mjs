import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { powerExample, bondExample } from '../tools/pinplan/examples.mjs';
import { planSupplies } from '../tools/pinplan/supply.mjs';
import { ioBackend } from '../tools/pinplan/io-backend.mjs';

const def='pad-ring.def',tcl='io-constraints.tcl';
const masters=p=>p.asic.cells.map(({cell})=>({cell,master:cell,lib:'PP_DEMO',west:'R90',south:'R180',east:'R270',north:'R0'}));
const sample=()=>planSupplies(powerExample()).project;
const run=p=>ioBackend(p,masters(p));
const issue=(result,code)=>{
  assert.ok(result.issues.some(r=>r.code===code&&r.message&&['error','unknown'].includes(r.level)),JSON.stringify(result.issues));
};

test('DEF 5.8 使用裸片左下原点、已转向外框左下角和固定的四侧实例',()=>{
  const p=sample(),m=masters(p),copy=structuredClone([p,m]);
  const {files,issues}=ioBackend(p,m);
  assert.deepEqual(issues,[]);
  assert.deepEqual([p,m],copy);
  const text=files[def],lines=text.split('\n');
  for(const s of ['VERSION 5.8 ;','DESIGN Bridge_Power32 ;','UNITS DISTANCE MICRONS 1000 ;',
    'DIEAREA ( 0 0 ) ( 2000000 2000000 ) ;','COMPONENTS 29 ;',
    '- PAD_1 DIO18 + FIXED ( 32500 1661500 ) W ;',
    '- PAD_9 DIO18 + FIXED ( 233500 32500 ) S ;',
    '- PAD_17 SUP33 + FIXED ( 1812500 233500 ) E ;',
    '- PAD_25 DIO33 + FIXED ( 1661500 1812500 ) N ;'])assert.ok(lines.includes(s),s);
  assert.equal(lines.filter(l=>l.startsWith('- ')).length,29);
  assert.match(text,/END COMPONENTS\nEND DESIGN\n$/);
  assert.doesNotMatch(text,/^(?:PINS|NETS|SPECIALNETS) /m);
  const assignments=files[tcl].split('\n').filter(l=>l.startsWith('dict set ::pinplan_io '));
  for(const [key,n] of [['pads',29],['ports',29],['rails',3]])assert.equal(assignments.filter(s=>s.split(' ')[3]===key).length,n);
});

test('DEF 镜像方向按轴反射后逆时针旋转，旋转前后原点不混用',()=>{
  const p=sample(),m=masters(p);
  for(const r of m)Object.assign(r,{west:'MXR90',south:'MX',east:'MYR90',north:'MY'});
  const {files,issues}=ioBackend(p,m);
  assert.deepEqual(issues,[]);
  for(const [pad,side] of [[1,'FW'],[9,'FS'],[17,'FE'],[25,'FN']])
    assert.ok(files[def].split('\n').find(l=>l.startsWith('- PAD_'+pad+' ')).endsWith(' ) '+side+' ;'));
  assert.ok(files[tcl].includes('orient {MXR90} x {-890} y {714} width {155} height {105}'));
});

test('1 nm 网格检查以外框为准，奇数 DBU 可配合半格中心，拒绝无声舍入和溢出',()=>{
  const p=sample();
  p.asic.dieWidth=2000.001;
  for(const r of p.asic.pads)r.x=Number((r.x+0.0005).toFixed(4));
  const result=run(p);
  assert.deepEqual(result.issues,[]);
  assert.ok(result.files[def].includes('- PAD_1 DIO18 + FIXED ( 32501 1661500 ) W ;'));
  for(const change of [
    a=>a.pads[0].x=-890,a=>a.pads[0].x=-889.99950000001,a=>a.dieHeight=2000.0001,
    a=>a.cells[0].depth=155.0001,a=>a.dieHeight=2147483.648
  ]){
    const q=structuredClone(p);change(q.asic);
    const bad=run(q);
    issue(bad,'DEF_GRID');
    assert.deepEqual(Object.keys(bad.files),[tcl]);
    assert.ok(bad.files[tcl].includes('x {'+q.asic.pads[0].x+'}'));
  }
});

test('缺原生映射、注入和重叠时停发两项，DEF 单独拒绝跨库同名宏和不安全设计名',()=>{
  const p=sample(),m=masters(p);
  for(const map of [[],m.slice(1),m.map(r=>({...r,master:'bad;exit'})),m.map(r=>({...r,west:''}))]){
    const bad=ioBackend(p,map);assert.deepEqual(bad.files,{});assert.ok(bad.issues.length);
  }
  const q=structuredClone(p);q.asic.pads[0].y=q.asic.pads[1].y;
  const overlap=run(q);assert.deepEqual(overlap.files,{});issue(overlap,'RING_OVERLAP');
  m[1].master=m[0].master;m[1].lib='OTHER_DEMO';
  const collision=ioBackend(p,m);issue(collision,'DEF_MASTER');assert.deepEqual(Object.keys(collision.files),[tcl]);
  p.name='Demo ; END DESIGN #';
  const badName=run(p);issue(badName,'DEF_NAME');assert.deepEqual(Object.keys(badName.files),[tcl]);
});

test('Tcl 仅交付可核对的绑定，不推测同压电源网或信号的供电关系',()=>{
  const pending=run(powerExample());issue(pending,'TCL_UNASSIGNED');
  assert.deepEqual(Object.keys(pending.files),[def]);
  const p=bondExample(),plain=run(p);
  assert.deepEqual(plain.issues,[]);
  assert.ok(plain.files[tcl].includes('rail {} supply {} ground {} clamp {}'));
  assert.doesNotMatch(plain.files[tcl],/^dict set ::pinplan_io rails /m);
  for(const change of [
    q=>q.pins[0].pad='NO_SUCH_PAD',q=>q.pins[0].bank='',q=>q.ports[0].pin=q.ports[1].pin,
    q=>q.asic.cells[0].direction='output',q=>q.policy.paths[0].supply='VDD33',
    q=>q.policy.rails[0].ports[0]='VSS1',q=>q.ports[0].name='bad;exit'
  ]){
    const q=sample();change(q);
    const result=run(q);
    assert.deepEqual(Object.keys(result.files),[def]);
    assert.ok(result.issues.some(i=>i.code.startsWith('TCL_')));
  }
});

const shellOptions={encoding:'utf8',timeout:5000,windowsHide:true};
function findTcl(){
  const candidates=['tclsh','tclsh8.6','tclsh86'];
  if(process.platform==='win32'){
    const git=spawnSync('where.exe',['git.exe'],shellOptions).stdout?.split(/\r?\n/)[0];
    if(git)candidates.push(resolve(dirname(git),'../mingw64/bin/tclsh.exe'));
  }
  return candidates.find(cmd=>/^8\.[5-9]|^9\./.test(spawnSync(cmd,[],{...shellOptions,input:'puts [info patchlevel]\n'}).stdout||''));
}
const tclsh=findTcl();
test('tclsh 实跑 29 路绑定，方括号、美元、引号、花括号与反斜线只作数据', {skip:!tclsh&&'系统中未找到 Tcl 8.5+'},()=>{
  const p=sample(),bank='B}; set ::changed 1; #[$bad]"\\{',m=masters(p);
  p.pins[0].bank=bank;
  p.name='芯片IO';
  m[0].lib='PP_$demo';
  const result=ioBackend(p,m);issue(result,'DEF_NAME');
  const input='set ::changed 0\n'+result.files[tcl]+[
    'puts $::changed','puts [dict get $::pinplan_io ports reset_n bank]',
    'puts [dict size [dict get $::pinplan_io ports]]','puts [dict size [dict get $::pinplan_io pads]]',
    'puts [dict size [dict get $::pinplan_io rails]]','puts [dict get $::pinplan_io ports {din[0]} pin]',
    'puts [dict get $::pinplan_io ports {dout[0]} drive]','puts [dict get $::pinplan_io ports reset_n direction]',
    'puts [dict get $::pinplan_io ports reset_n supply]','puts [dict get $::pinplan_io ports reset_n ground]',
    'puts [dict get $::pinplan_io ports VSS3 rail]','puts [dict get $::pinplan_io rails VSS ports]',
    'puts [dict get $::pinplan_io pads [dict get $::pinplan_io ports reset_n pad] lib]',
    'puts [string equal [dict get $::pinplan_io design] [format "%c%cIO" 0x82af 0x7247]]',
    'dict for {port binding} [dict get $::pinplan_io ports] {',
    '  set instance [dict get $::pinplan_io pads [dict get $binding pad]]',
    '  set row [list $port]',
    '  foreach key {pin pad kind direction bank voltage standard drive slew pull pair polarity locked rail supply ground clamp} {lappend row [dict get $binding $key]}',
    '  foreach key {cell lib master view side orient x y width height} {lappend row [dict get $instance $key]}',
    '  puts [join $row "\\t"]',
    '}','exit 0',''
  ].join('\n');
  const resultTcl=spawnSync(tclsh,[],{...shellOptions,input});
  assert.equal(resultTcl.status,0);assert.equal(resultTcl.stderr,'');
  const lines=resultTcl.stdout.trimEnd().split(/\r?\n/);
  assert.deepEqual(lines.splice(0,14),['0',bank,'29','29','3','5','8','input','VDD18','VSS','VSS','VSS1 VSS2 VSS3','PP_$demo','1']);
  const expected=p.ports.map(port=>{
    const pin=p.pins.find(q=>q.pin===port.pin),pad=p.asic.pads.find(q=>q.pad===pin.pad);
    const cell=p.asic.cells.find(q=>q.cell===pad.cell),master=m.find(q=>q.cell===pad.cell);
    const path=p.policy.paths.find(q=>q.port===port.name),rail=p.policy.rails.find(q=>q.ports.includes(port.name));
    const vertical='WE'.includes(pad.side),orient={W:'R90',S:'R180',E:'R270',N:'R0'}[pad.side];
    return [port.name,port.pin,pad.pad,port.kind,port.direction,pin.bank,port.voltage,port.standard,port.drive,
      port.slew,port.pull,port.pair,port.polarity,port.locked,rail?.net,path?.supply,path?.ground,path?.clamp,
      pad.cell,master.lib,master.master,'layout',pad.side,orient,pad.x,pad.y,
      vertical?cell.depth:cell.width,vertical?cell.width:cell.depth].join('\t');
  });
  assert.deepEqual(lines.sort(),expected.sort());
});
