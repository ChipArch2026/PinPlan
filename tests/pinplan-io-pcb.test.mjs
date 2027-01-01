import test from 'node:test';
import assert from 'node:assert/strict';
import { pcbExample, evaluateIO, readWorkspace } from '../tools/pinplan/io-design.mjs';
import { ioArtifacts } from '../tools/pinplan/io-output.mjs';
import { preparePCB, normalizePCB, parsePlanningJSON } from '../tools/pinplan/io-pcb.mjs';
import { pcbRevisionImpact, parsePCBSource, parsePCBTable, pcbTableCSV, updatePCBInputs, comparePCBInputs, reviewPCBPorts, resolvePCBSignals, pcbResolutionFiles, pcbFanout, pcbFanoutFiles } from '../tools/pinplan/io-pcb-io.mjs';

const n=(ref,pin,net)=>({ref,pin,net}),at=(board,ref,pin)=>({board,ref,pin});
function sample(){
 return {schema:'pinplan-pcb/1',project:'P',device:{board:'A',ref:'U1'},scope:'all',source:'interface B',
  boards:[{id:'A',revision:'1',source:'chip',contacts:[n('U1','01','X'),n('U1','1','Y'),n('U1','2',null),n('J1','1','X'),n('J1','2','Y')]},
   {id:'B',revision:'2',source:'base',contacts:[n('J1','1','Y'),n('J1','2','X'),n('R1','1','Y'),n('R1','2','Z'),n('J2','1','Z'),n('J2','2','X'),n('J3','1','Z')]}],
  links:['1','2'].map(pin=>({a:at('A','J1',pin),b:at('B','J1',pin)})),
  rows:[{port:'P',target:{...at('B','J2','1'),net:'Z'},series:[{board:'B',ref:'R1',from:'1',to:'2',ohm:33,source:'BOM'}],also:[at('B','J3','1')]},
   {port:'Q',target:at('B','J2','2')}]};
}
const entries=[{port:'P',pin:'01'},{port:'Q',pin:'1'}];
const audit=x=>reviewPCBPorts(x,entries);
const codes=x=>new Set(audit(x).issues.map(i=>i.code));
const deny=f=>assert.deepEqual(Object.keys(f).filter(n=>/\.(def|tcl|il)$/.test(n)||n==='pad-placement.csv'),[]);
test('PCB binding, IO constraints, audit and export use the same physical candidate',()=>{
 const raw=pcbExample(),hold=structuredClone(raw),{report:r,files}=ioArtifacts(raw);
 assert.deepEqual(raw,hold);
 assert.equal(r.before.pcb.summary.passed,21);assert.equal(r.after.pcb.summary.passed,29);
 assert.equal(r.pcb.summary.physicalVerified,false);assert.equal(r.pcb.summary.contacts,123);
 assert.equal(r.after.summary.changed,8);assert.equal(r.before.summary.distance,33704);assert.equal(r.after.summary.distance,29060);
 assert.ok(r.ready&&r.nativeReady&&files['create-ring.il']&&files['pad-ring.def']&&files['io-constraints.tcl']);
 assert.equal(files['pcb-assignments.csv'],undefined,'never present a rail table as a signal-only replay');
 const t=r.pcb.rows.find(t=>t.port==='dout[1]');
 assert.deepEqual([t.pin,t.net,t.nearNet,t.targetNet],['23','M_13','IO_13_IN','IO_13']);
 assert.deepEqual(t.path.map(s=>s.type),['mate','resistor']);assert.equal(t.path[1].ohm,33);
 assert.deepEqual(r.pcb,JSON.parse(files['pcb-audit.json']).after);
 assert.deepEqual(ioArtifacts(readWorkspace({input:files['planning.json']})).files,files);
 assert.deepEqual(parsePCBTable(files['pcb-targets.csv'],'targets'),raw.pcb.rows);
 assert.deepEqual(parsePCBTable(files['pcb-links.csv'],'links'),raw.pcb.links);
 assert.equal(parsePCBSource(files['pcb-contacts-2.csv']).contacts.length,62);
});
for(const [mode,code,passed] of [['locked','PCB_LOCK',21],['revision','PCB_TARGET_NET',27],['missing','PCB_NO_PATH',28],['short','PCB_TIED',27]]){
 test('Blocked planning retains original bindings and suppresses backend · '+mode,()=>{
  const {report,files}=ioArtifacts(pcbExample(mode));
  assert.equal(report.ready,false);assert.equal(report.nativeReady,false);deny(files);
  assert.equal(report.pcb.summary.passed,passed);
  assert.equal(report.after.summary.changed,0);
  assert.ok(report.pcb.issues.some(t=>t.code===code));
  assert.ok(files['pcb-issues.csv'].includes(code));
 });
}
test('An omitted board has no effect, a null import explicitly removes only that constraint',()=>{
 const w=pcbExample();
 const removed=readWorkspace({pcb:'null'},w);
 assert.equal(removed.pcb,undefined);assert.ok(removed.binding);
 assert.equal(evaluateIO(removed).after.pcb,undefined);
 assert.ok(readWorkspace({pcb:JSON.stringify(w.pcb)},removed).pcb);
});
test('Global and per-port defects both block export',()=>{
 for(const bad of [w=>w.pcb.project='Other',w=>w.pcb.rows.pop(),w=>w.pcb.device.ref='Z',w=>w.pcb.links[0].a.pin='999']){
  const w=pcbExample();bad(w);const {report,files}=ioArtifacts(w);
  assert.equal(report.ready,false);deny(files);
 }
});
test('Exact pin text, local nets, series components and fanouts stay distinct',()=>{
 const a=audit(sample());assert.equal(a.summary.passed,2);assert.equal(a.approved,false);
 assert.equal(a.rows[0].net,'X');assert.deepEqual(a.rows[0].path.map(p=>[p.from.net,p.to.net]),[['X','Y'],['Y','Z']]);
 assert.equal(a.rows[0].also[0].matched,true);assert.equal(a.rows[1].pin,'1');
 const without=sample();without.links=[];assert.equal(audit(without).summary.passed,0);
 const fan=sample();fan.boards[1].contacts.at(-1).net='X';assert.ok(codes(fan).has('PCB_FANOUT_SPLIT'));
});
test('Reverse lookup uses targets without prior assignments, reports closed swap cycles and withholds partial output',()=>{
 const a=resolvePCBSignals(sample());assert.equal(a.complete,true);assert.deepEqual(a.signals,entries);assert.equal(a.equal,null);
 const swapped=[{port:'Q',pin:'01'},{port:'P',pin:'1'}],b=resolvePCBSignals(sample(),swapped);
 assert.equal(b.loops.length,1);assert.equal(b.loops[0].length,2);assert.equal(b.equal,false);
 assert.deepEqual(b.signals,a.signals);assert.equal(b.approved,false);
 assert.deepEqual(parsePCBTable(pcbResolutionFiles(a)['pcb-derived-signals.csv'],'assignments'),entries);
 const p=sample();p.links.pop();const c=resolvePCBSignals(p);
 assert.equal(c.complete,false);assert.deepEqual(c.signals,[]);assert.equal(pcbResolutionFiles(c)['pcb-derived-signals.csv'],undefined);
});
test('Board replacement is copy-on-write and distinguishes renamed, disconnected and missing contacts',()=>{
 const w=normalizePCB(sample()),original=structuredClone(w),board=w.boards[1];
 const next=board.contacts.map(c=>({...c}));next[0].net=null;next[1].net='+V';next.pop();next.push(n('XT','1','X'));
 const edit={id:'B',source:'new',revision:'3',netlist:pcbTableCSV('contacts',next)};
 const b=updatePCBInputs(w,edit),d=comparePCBInputs(w,b);
 assert.deepEqual(w,original);assert.equal(d.changes.length,4);assert.deepEqual(d.counts,{added:1,removed:1,renamed:1,unchanged:9,connected:0,disconnected:1});
 assert.deepEqual(d.versions[1],{board:'B',original:'2',revision:'3',changed:4});
 assert.throws(()=>updatePCBInputs(w,{...edit,id:'missing'}));
 assert.throws(()=>updatePCBInputs(w,{...edit,source:''}));assert.throws(()=>updatePCBInputs(w,{id:'B'}));
});
test('Table interchange preserves spreadsheet formula prefixes, text identifiers, tabs and commas without interpreting formulas',()=>{
 const nets=['+3V3','-5V','=A1','@n',"'GPIO",'双"引号','a,b','⩵','＝x',null,'NC','A.B[0]'];
 const c=nets.map((v,i)=>n('U"1','0'+i,v)),csv=pcbTableCSV('contacts',c);
 assert.ok(csv.startsWith('#pinplan-pcb-csv/1'));assert.match(csv,/'=A1/);assert.deepEqual(parsePCBSource(csv).contacts,c);
 assert.equal(parsePCBSource("ref,pin,net\nU1,1,'+3V3").contacts[0].net,"'+3V3");
 assert.deepEqual(parsePCBSource('\ufeff位号\t脚号\t网络\r\nU1\t01\t+3V3\r\nU1\t1\t\r\n').contacts,[n('U1','01','+3V3'),n('U1','1',null)]);
 for(const k of ['links','targets','assignments']){
  const rows=k==='links'?sample().links:k==='targets'?sample().rows:entries;
  assert.deepEqual(parsePCBTable(pcbTableCSV(k,rows),k),rows);
 }
});
test('Importer and graph enforce bounded unambiguous records',()=>{
 for(const raw of ['ref,pin,net\nU1,1,x\nU1,1,x','ref,pin,net\nU,1,unconnected-(U-Pad1)','ref,pin,net\nU,1,"unfinished','ref,pin,net\nU,1,x,0','ref,pin,pin\nU,1,1','ref,pin,net\nU,1,x\0'])assert.throws(()=>parsePCBSource(raw));
 assert.throws(()=>parsePCBTable('port,board,net,series\nP,X,P,"[{""ohm"":1,""ohm"":2}]"','targets'));
 assert.throws(()=>parsePlanningJSON('{"foo":1,"f\\u006fo":2}'),/重复/);
 assert.deepEqual(parsePlanningJSON('{"s":"\\\"{}","x":[{"s":true}]}'),{s:'"{}',x:[{s:true}]});
 for(const change of [
  b=>b.device.pin='1',b=>b.boards.push(b.boards[0]),b=>b.rows.push(b.rows[0]),b=>b.links.push(b.links[0]),
  b=>b.links[0].b.board='A',b=>b.links[0].a.ref='U1',b=>b.rows[0].series[0].ohm=-1,
  b=>b.rows[0].series[0].source='',b=>b.rows[0].series[0].to='1',b=>b.rows[0].target=at('A','U1','01'),
  b=>b.rows[0].also=[b.rows[0].target],b=>b.boards[0].contacts[0].pin=1,b=>b.boards[0].contacts[0].net=''
 ]){const b=sample();change(b);assert.throws(()=>normalizePCB(b))}
 assert.throws(()=>reviewPCBPorts(sample(),entries.map(t=>({...t,pin:'1'}))));
 assert.throws(()=>reviewPCBPorts(sample(),[{port:'P',pin:1}]));
});
test('Board-only lookup groups large rails, no-connects and peers without joining components',()=>{
 const {contacts}=sample().boards[0];contacts.push(n('U1','B2','X'),n('U1','B3','SOLO'));
 const f=pcbFanout(contacts,'U1');assert.deepEqual(f.counts,{linked:1,shared:2,nc:1,alone:1});
 assert.equal(f.nets.find(t=>t.net==='X').peers.length,1);
 assert.ok(pcbFanoutFiles(f)['pcb-pin-nets.csv']);assert.throws(()=>pcbFanout(contacts,'NONE'));
 const p=sample();p.rows[1].target={board:'A',net:'Y'};p.boards[0].contacts.pop();
 assert.ok(codes(p).has('PCB_NO_PEER'));
});
for(const [name,modify,expected] of [
 ['open contact',b=>b.boards[1].contacts[4].net=null,'TARGET_NC'],
 ['no target',b=>b.boards[1].contacts.splice(4,1),'TARGET_MISSING'],
 ['missing series',b=>b.boards[1].contacts.splice(2,1),'PART_MISSING'],
 ['part endpoint NC',b=>b.boards[1].contacts[2].net=null,'PART_NC'],
 ['part bypass',b=>b.boards[1].contacts[2].net='Z','PART_BYPASS'],
 ['part reversed',b=>Object.assign(b.rows[0].series[0],{from:'2',to:'1'}),'PART_PATH'],
 ['explicit missing link',b=>b.links[0].a.pin='000','LINK_MISSING'],
 ['explicit no-net link',b=>b.boards[0].contacts[3].net=null,'LINK_NC'],
 ['target collision',b=>b.rows[1].target=at('B','J2','1'),'SHARED'],
 ['tied signal',b=>b.boards[0].contacts[1].net='X','TIED']
]){
 test('Fault injection · '+name,()=>{const b=sample();modify(b);assert.ok(codes(b).has('PCB_'+expected),[...codes(b)].join(','));assert.equal(resolvePCBSignals(b).complete,false)});
}
test('On a shared supply net the actual pin must still be permitted, complete and used only once',()=>{
 const b=sample();b.links=[];b.boards=b.boards.slice(0,1);b.boards[0].contacts[1].net='X';
 b.rows=entries.map(t=>({port:t.port,target:at('A','J1','1')}));
 const rail={kind:'power',voltage:1.8};
 const project={name:'P',pins:entries.map(t=>({...rail,pin:t.pin})),ports:entries.map(t=>({...rail,name:t.port,pin:t.pin})),policy:{rails:[{ports:['P','Q'],net:'L'}]}};
 const p=preparePCB(b,project,{rows:[{port:'P',pins:['01']}]});
 const result=rows=>p.audit(rows.map(t=>({...t,status:'ok',reason:''})));
 assert.equal(result(entries).summary.passed,2);
 assert.ok(result([]).issues.some(i=>i.code==='PCB_AUDIT_MISSING'));
 assert.ok(result([entries[0],entries[0]]).issues.some(i=>i.code==='PCB_AUDIT_PORT'));
 assert.ok(result(entries.map(t=>({...t,pin:'1'}))).issues.some(i=>i.code==='PCB_DUPLICATE_PIN'));
 assert.ok(result(entries.map(t=>({...t,pin:t.pin==='01'?'1':'01'}))).issues.some(i=>i.code==='PCB_NOT_ALLOWED'));
});
test('Unlisted pins stay frozen and cannot supply a missing terminal',()=>{
 const b=sample();b.scope='listed';b.rows.pop();
 const project={name:'P',ports:entries.map(e=>({name:e.port,pin:e.pin,kind:'io'})),pins:entries.map(e=>({pin:e.pin,kind:'io'}))};
 const partial=preparePCB(b,project);
 assert.ok(partial.permits('Q','1'));assert.equal(partial.permits('Q','01'),false);
 project.ports[1].pin='01';
 assert.ok(preparePCB(b,project).issues.some(i=>i.code==='PCB_OCCUPIED'));
});

test('Board replacement freezes the old candidate for impact analysis, independently of re-planning',()=>{
 const w=pcbExample(),next=pcbExample('revision'),prior=evaluateIO(w);
 const d=pcbRevisionImpact(w.pcb,next.pcb,w.project,w.binding,prior.after.rows,'candidate');
 assert.equal(d.changes.length,2);assert.equal(d.fixed.before.passed,29);assert.equal(d.fixed.after.passed,27);
 assert.equal(d.fixed.counts.lost,2);assert.equal(d.fixed.counts.unchanged,27);
 assert.deepEqual(d.fixed.impacts.map(t=>[t.port,t.pin,t.originalTargetNet,t.targetNet]),[['dout[0]','24','IO_12','IO_14'],['dout[2]','22','IO_14','IO_12']]);
 assert.equal(d.fixed.approved,false);
 const reverse=pcbRevisionImpact(next.pcb,w.pcb,w.project,w.binding,prior.after.rows,'candidate');
 assert.equal(reverse.fixed.counts.restored,2);assert.equal(reverse.fixed.counts.lost,0);
});
test('A changed intermediate resistor declaration is visible even if both endpoints and pin stay the same',()=>{
 const p=sample(),q=structuredClone(p);
 q.rows[0].series[0].ohm=22;
 const board={name:'P',ports:entries.map(t=>({name:t.port,pin:t.pin,kind:'io'})),pins:entries.map(t=>({pin:t.pin,kind:'io'}))};
 const d=pcbRevisionImpact(p,q,board,null,entries);
 assert.equal(d.changes.length,0);assert.equal(d.fixed.impacts.length,1);assert.equal(d.fixed.counts.changed,1);
 assert.equal(d.fixed.impacts[0].originalPath[1].ohm,33);assert.equal(d.fixed.impacts[0].path[1].ohm,22);
});

