import { parseOASnapshot, parseOAMap } from './oa-input.mjs';
import { planOAPads } from './oa-plan.mjs';
import { inspectBonds } from './bondcheck.mjs';
import { normalizeProject } from './inputs.mjs';

// Only our dedicated, synthetic Virtuoso test cell uses these mappings.
export function oaExample(snapshot){
 const p=bondExample(),oa=parseOASnapshot(snapshot);
 if(oa.lib!=='PP_DEMO'||oa.cell!=='Bridge32')throw Error('示例快照与测试顶层不匹配。');
 oa.originX=1000;oa.originY=1000;oa.tolerance=1;
 oa.masters=p.asic.cells.map(c=>({lib:'PP_DEMO',cell:c.cell,ioCell:c.cell,padTerm:'PAD'}));
 oa.bindings=p.asic.pads.map(r=>({instance:'X_'+r.pad,pad:r.pad,side:r.side,locked:true}));
 return normalizeProject({...p,name:'Bridge_OA32',oa});
}

export function windowExample(snapshot,table){
 const p=oaExample(snapshot);
 return normalizeProject({...p,name:'Bridge_Window32',oa:{...p.oa,windows:parseOAMap('windows',table)}});
}

// In the first example the two tangential landing offsets at pin 4 are
// intentionally out of order. All nominal PAD centres reflect the OA fixture.
export function multiExample(snapshot,table,fanout=false){
 const p=planOAPads(oaExample(snapshot)).project,oa=p.oa;
 oa.openings=parseOAMap('openings',table);
 oa.wires=[];
 for(const pad of p.asic.pads){
  const pin=p.pins.find(q=>q.pad===pad.pad).pin;
  const dual=['SUP18','SUP33','GND0'].includes(pad.cell);
  for(let n=0;n<(dual?2:1);n++){
   const shift=dual?(n===0?-23:23)*(['E','S'].includes(pad.side)?-1:1)*(pin==='4'&&!fanout?-1:1):0;
   const vertical=['E','W'].includes(pad.side);
   oa.wires.push({wire:'B'+pin.padStart(2,'0')+(dual?'AB'[n]:''),pad:pad.pad,window:'W'+(n+1),pin,dx:vertical?0:shift,dy:vertical?shift:0});
  }
 }
 if(fanout){
  // Separate synthetic return landing alongside pin 13, with an explicit
  // same-net spare. It must not be credited as a second independent PAD.
  const spare=p.pins.find(r=>r.pin==='15');
  Object.assign(spare,{kind:'ground',voltage:'0',direction:'',bank:'',standards:'',maxDrive:''});
  Object.assign(p.asic.leads.find(r=>r.pin==='15'),{x:246.25,y:-1650});
  Object.assign(oa.wires.find(r=>r.wire==='B13A'),{pin:'15',dx:0,dy:0});
  p.policy={rails:[
   {net:'VDD18',kind:'power',voltage:'1.8',ports:['VDD18'],load:30,limit:45,minPins:1,sides:'W',slots:[]},
   {net:'VDD33',kind:'power',voltage:'3.3',ports:['VDD33'],load:30,limit:45,minPins:1,sides:'E',slots:[]},
   {net:'VSS',kind:'ground',voltage:'0',ports:['VSS1','VSS2'],load:60,limit:50,minPins:2,sides:'SN',slots:['15']}
  ],zones:[],paths:[]};
 }
 return normalizeProject({...p,name:fanout?'Bridge_Fanout32':'Bridge_Multi32'});
}

// Deliberate shortage on the north edge of one synthetic lead, in µm.
export function landingExample(snapshot,table,mode='edge'){
 const p=multiExample(snapshot,table);
 p.oa.wires.find(w=>w.wire==='B04A').dy=-23;
 p.oa.wires.find(w=>w.wire==='B04B').dy=mode==='edge'?35:23;
 const ids=[...new Set(p.oa.wires.map(w=>w.pin))];
 const landing=ids.filter(pin=>mode!=='missing'||pin!=='4').map(pin=>{
  const side=p.asic.pads.find(q=>q.pad===p.pins.find(r=>r.pin===pin).pad).side;
  const vertical=['E','W'].includes(side);
  return {pin,dx:0,dy:0,width:vertical?88:112,height:vertical?112:88,diameter:32,minEdge:10,minGap:10};
 });
 return normalizeProject({...p,name:mode==='missing'?'Bridge_Missing32':'Bridge_Landing32',landing});
}

// Synthetic local footprints. No production process dimensions are inferred.
export function regionExample(snapshot,table,mode='edge'){
 const p=landingExample(snapshot,table,mode==='edge'?'edge':'ok');
 const pad4=p.landing.find(r=>r.pin==='4');
 pad4.diameter=null;pad4.width=null;pad4.height=null;
 const regions={
  shapes:[
   {pin:'4',angle:30,points:[[-52,-50],[-36,-66],[36,-66],[52,-50],[52,50],[36,66],[-36,66],[-52,50],[-52,20],[-42,12],[-42,-10],[-52,-18]]},
   {pin:'13',angle:-20,points:[]},{pin:'17',angle:45,points:[]},
   {pin:'26',angle:-12,points:[[-65,-45],[40,-45],[60,-25],[60,45],[-65,45]]}
  ],
  keepouts:[{pin:'4',id:'K4_TOP',points:[[-12,48],[36,48],[36,54],[30,60],[-12,60]]}],
  balls:[{wire:'B04A',diameter:36},...(mode==='missing'?[]:[{wire:'B04B',diameter:28}])]
 };
 return normalizeProject({...p,name:mode==='missing'?'Bridge_NoSize32':'Bridge_Region32',regions});
}

// Synthetic die-side rules, independent of the package diameters.
// The two offsets use global top-view axes after the R0 window transform.
export function dualExample(snapshot,table,mode='edge'){
 const p=regionExample(snapshot,table,mode==='edge'?'edge':'ok');
 const die=p.oa.wires.map(({wire})=>({
  wire,dx:0,dy:wire==='B04B'&&mode==='edge'?5:0,
  diameter:wire==='B04B'&&mode==='missing'?null:wire==='B04A'?18:/[AB]$/.test(wire)?20:28,
  minEdge:4,minGap:10
 }));
 return normalizeProject({...p,name:mode==='missing'?'Bridge_DieMissing32':'Bridge_Dual32',die});
}

// Independent radial placement bounds and upper diameter deviations in µm.
// All nominal endpoints pass. Only the tolerance envelope causes a failure.
export function toleranceExample(snapshot,table,mode='edge'){
 const p=dualExample(snapshot,table,'ok');
 if(mode==='edge'){
  p.die.find(r=>r.wire==='B04B').dy=1.5;
  p.oa.wires.find(r=>r.wire==='B04B').dy=27;
 }
 const tolerances=p.oa.wires.map(({wire})=>{
  const selected=wire==='B04B';
  return {wire,diePosition:selected?(mode==='missing'?null:1):.5,dieDiameterPlus:1,
   landPosition:selected?1:.5,landDiameterPlus:selected?2:1,source:'合成示例 Rev A'};
 });
 return normalizeProject({...p,name:mode==='missing'?'Bridge_TolMissing32':'Bridge_Tolerance32',tolerances});
}

// A corner lead passes both nominal limits but can exceed each one
// independently within its endpoint placement disks.
export function projectionExample(snapshot,table,mode='edge'){
 const p=toleranceExample(snapshot,table,'ok');
 const row=p.tolerances.find(r=>r.wire==='B08');
 row.diePosition=mode==='missing'?null:3;row.landPosition=4;
 p.asic.maxLength=1047;p.asic.maxAngle=45;
 if(mode!=='edge')p.oa.wires.find(r=>r.wire==='B08').dy=12.75;
 return normalizeProject({...p,name:mode==='missing'?'Bridge_ProjMissing32':'Bridge_Projection32',projection:true});
}

// Parallel wires on lead 26 meet the nominal wire-to-wire gap. Their
// independent position disks consume an additional micrometre.
export function spacingExample(snapshot,table,mode='edge'){
 const p=projectionExample(snapshot,table,'ok');
 const wireSpacing=p.oa.wires.map(({wire})=>{
  const pair=wire==='B26A'||wire==='B26B';
  return {wire,diameter:mode==='missing'&&wire==='B26A'?null:pair?25:20,minGap:pair?12:8,source:'合成线材规范 Rev A'};
 });
 if(mode!=='edge')for(const list of [p.oa.wires,p.die])list.find(r=>r.wire==='B26A').dx-=.75;
 return normalizeProject({...p,name:mode==='missing'?'Bridge_SpacingMissing32':'Bridge_Spacing32',wireSpacing});
}

// A documented upper bound on the lateral displacement of the wire body.
// The position, diameter and gap checks all pass before this extra allowance.
export function sweepExample(snapshot,table,mode='edge'){
 const p=spacingExample(snapshot,table,'ok');
 const wireSweep=p.oa.wires.map(({wire})=>({
  wire,maxSweep:mode==='missing'&&wire==='B17A'?null:['B17A','B17B'].includes(wire)?2:.05,
  source:'合成塑封线扫上限 Rev A'
 }));
 if(mode!=='edge')for(const list of [p.oa.wires,p.die])list.find(r=>r.wire==='B17A').dy+=.75;
 return normalizeProject({...p,name:mode==='missing'?'Bridge_SweepMissing32':'Bridge_Sweep32',wireSweep});
}

// Absolute 3D vertices share the same package-centred XY frame as the bonds.
// The two bent paths deliberately approach one another between vertices.
export function loopExample(snapshot,table,mode='edge'){
 const p=sweepExample(snapshot,table,'ok');
 const wireLoops=inspectBonds(p).wires.map(({wire,x1,y1,x2,y2})=>{
  const a=wire==='B17A',b=wire==='B17B';
  const middle=[(x1+x2)/2,(y1+y2)/2+(a?-7:b?7:0),a?(mode==='edge'?280:220):b?280:240];
  return {wire,dieZ:80,landZ:0,minHeight:100,maxHeight:b?240:180,
   points:a&&mode==='missing'?null:[middle],source:'合成线弧规范 Rev A'};
 });
 return normalizeProject({...p,name:mode==='missing'?'Bridge_LoopMissing32':'Bridge_Loop32',wireLoops});
}

// Reuse the previously verified bent paths. Only one loop approaches the lid and the rib.
export function spaceExample(snapshot,table,mode='edge'){
 const p=loopExample(snapshot,table,'ok');
 if(mode!=='edge')p.wireLoops.find(r=>r.wire==='B17B').points[0][2]=250;
 const packageSpace=[
  {id:'CAV',kind:'cavity',xMin:-1710,xMax:1710,yMin:-1710,yMax:1710,zMin:-60,minGap:20},
  {id:'LID',kind:'lid',zMax:294,minGap:12},
  {id:'K17',kind:'keepout',xMin:1350,xMax:1400,yMin:-1210,yMax:-1160,zMin:mode==='missing'?null:234,zMax:272,minGap:8}
 ].map(r=>({...r,source:'合成封装剖面 Rev A'}));
 return normalizeProject({...p,name:mode==='missing'?'Bridge_SpaceMissing32':'Bridge_Space32',packageSpace});
}

// Two distinct obstacles approach opposite segments of one bent wire.
export function prismExample(snapshot,table,mode='edge'){
 const p=spaceExample(snapshot,table,mode==='edge'?'edge':'ok');
 const [cavity,lid,block]=p.packageSpace;
 const packageSpace=[
  cavity,{...lid,zMax:320},
  {...block,id:'R17',kind:'rotated',angle:30},
  {id:'P17',kind:'prism',points:mode==='missing'?null:[[1165,-1050],[1190,-1050],[1190,-1015],[1215,-1015],[1215,-985],[1165,-985]],
   zMin:249,zMax:278,minGap:8}
 ].map(r=>({...r,source:'合成封装轮廓 Rev B'}));
 return normalizeProject({...p,name:mode==='missing'?'Bridge_PrismMissing32':'Bridge_Prism32',packageSpace});
}

// Start from the corrected nominal prism example. Keep the two bonds fixed.
export function assemblyExample(snapshot,table,mode='edge'){
 const p=prismExample(snapshot,table,'ok');
 if(mode!=='edge')p.wireLoops.find(r=>r.wire==='B17B').points[0][2]=254.375;
 const assembly={xy:mode==='missing'?null:5,lidZ:8,loopZ:.5,source:'合成装配规范 Rev A'};
 return normalizeProject({...p,name:mode==='missing'?'Bridge_AssemblyMissing32':'Bridge_Assembly32',assembly});
}

// A reachable clearance violation and a conservative-only warning on
// opposite sides of the same wire. The correction retains both limits.
export function reachExample(snapshot,table,mode='edge'){
 const p=assemblyExample(snapshot,table,mode==='missing'?'missing':'ok');
 const wire=p.wireLoops.find(t=>t.wire==='B17B');
 if(mode==='edge')wire.points[0][2]=260;
 const packageSpace=p.packageSpace.map(t=>t.id==='R17'?{...t,minGap:11}:t.id==='P17'?{...t,minGap:13}:t);
 return normalizeProject({...p,name:mode==='missing'?'Bridge_ReachMissing32':'Bridge_Reach32',packageSpace});
}

// Same geometry as the adjusted Reach case. No relaxed acceptance limits.
export function anchorExample(snapshot,table,mode='edge'){
 const p=reachExample(snapshot,table,'ok');
 const missing=mode==='missing';
 if(missing)p.tolerances.find(t=>t.wire==='B17B').landPosition=null;
 if(mode==='ok'||missing)p.wireLoops.find(t=>t.wire==='B17A').points[0][2]=210;
 return normalizeProject({...p,name:missing?'Bridge_AnchorMissing32':'Bridge_Anchor32',
   anchors:{dieZ:8,landZ:6,source:'合成双端定位规范 Rev A'}});
}

// Synthetic pinouts. Neither example identifies a real part.
export function example(index = 0) {
  const bga = index === 0;
  const pins = Array.from({length:bga ? 64 : 32}, (_, i) => {
    const pin = bga ? 'ABCDEFGH'[i >> 3] + (i % 8 + 1) : String(i+1);
    const bank = i < (bga ? 32 : 16) ? '0' : '1';
    return {pin,pad:'PAD_'+pin,kind:'io',direction:'inout',bank,
      voltage:bank === '0' ? '1.8' : '3.3',standards:bank === '0' ? 'LVCMOS18' : 'LVCMOS33',maxDrive:'12'};
  });
  const ports = [];
  function attach(name, id, direction, opts = {}) {
    const p = pins.find(p => p.pin === id);
    ports.push({name,kind:p.kind,voltage:p.voltage,standard:p.standards || '',direction,pin:id,...opts});
  }
  function special(id, kind, voltage, direction = '', opts = {}) {
    const n = pins.findIndex(p => p.pin === id);
    pins[n] = {pin:id,pad:'PAD_'+id,kind,voltage,direction,...opts};
  }
  if (bga) {
    for (const [id,polarity] of [['B2','P'],['B3','N']]) {
      special(id,'clock','1.8','input',{pair:'CLK0',polarity,standards:'DIFF_SSTL18_I',bank:'0'});
      attach('sys_clk_'+polarity.toLowerCase(),id,'input',{pair:'SYSCLK',polarity,locked:true});
    }
    attach('rst_n','C2','input',{pull:'UP'});
    attach('uart_rx','F6','input');
    attach('uart_tx','F5','output',{drive:'8',slew:'SLOW'});
    attach('spi_cs_n','F5','output',{drive:'4'});
    attach('spi_sclk','G3','output',{drive:'4',slew:'FAST'});
    attach('spi_mosi','G4','output');
    attach('spi_miso','G5','input',{pin:''});
    for (const [i,id] of ['B4','B5','B6','C4','C5','D3','D4','D5'].entries()) attach('data['+i+']',id,'output',{drive:'4'});
    for (const [i,id] of ['F2','F3','F4','G6','G7','H6'].entries()) attach('gpio['+i+']',id,'inout');
    attach('i2c_scl','H2','inout',{pull:'UP'});
    attach('i2c_sda','H3','inout',{pull:'UP'});
    for (const [i,id] of ['A5','A6','B7','C7'].entries()) {
      special(id,'analog','1.8','input',{bank:'A'});
      attach('ain['+i+']',id,'input');
    }
    for (const id of ['A1','A8','H1','H8']) special(id,'reserved','');
  } else {
    attach('reset_n','1','input',{pull:'UP'});
    attach('test_en','2','input',{pull:'DOWN'});
    attach('irq','3','output',{drive:'4',slew:'SLOW'});
    for (let i=0;i<8;i++) attach('din['+i+']',String(i+5),'input');
    for (let i=0;i<8;i++) attach('dout['+i+']',String(i+18),'output',{drive:'8'});
    special('14','clock','1.8','input',{standards:'LVCMOS18',bank:'0'});
    attach('clk_in','14','input',{locked:true});
    for (const id of ['27','28']) {
      special(id,'analog','3.3','input');
      attach(id==='27'?'ain_p':'ain_n',id,'input');
    }
    special('32','reserved','');
  }
  for (const [i,id] of (bga ? ['D6','E3','D7','E6'] : ['4','17','13','26']).entries()) {
    special(id,i < 2 ? 'power' : 'ground',['1.8','3.3','0','0'][i]);
    attach(['VDD18','VDD33','VSS1','VSS2'][i],id,'',{locked:true});
  }
  return normalizeProject({name:bga?'SensorHub_IO':'Bridge_QFN32',ports,pins});
}

// Independent fixture: two adjacent pad centres were transposed. The
// reference lead coordinates and pad locations do not use the planner.
export function bondExample(){
  const base=example(1);
  const asic={dieWidth:2000,dieHeight:2000,inset:110,packageWidth:4000,packageHeight:4000,
    leadInset:350,minPitch:150,minGap:24,maxLength:1160,maxAngle:47,isolation:300,
    cells:[],pads:[],leads:[]};
  const library=new Map(),connected=new Map(base.ports.map(p=>[p.pin,p]));
  for(const p of base.pins){
    const number=Number(p.pin)-1,k=Math.floor(number/8),slot=number%8;
    const pos=(edge,t)=>[[-edge,-t],[t,-edge],[edge,t],[-t,edge]][k];
    const [x,y]=pos(1650,(slot-3.5)*412.5);
    asic.leads.push({pin:p.pin,x,y,source:'demo'});
    const port=connected.get(p.pin);
    if(!port)continue;
    const name=({io:'DIO',power:'SUP',clock:'CLK',ground:'GND',analog:'ANA'})[p.kind]+(+p.voltage*10);
    if(!library.has(name))library.set(name,{cell:name,kind:p.kind,voltage:p.voltage,
      direction:p.direction,standards:p.standards,maxDrive:p.maxDrive,width:105,depth:155});
    const location=slot===1&&k===0?2:slot===2&&k===0?1:slot;
    const [px,py]=pos(890,(location-3.5)*204);
    asic.pads.push({pad:p.pad,cell:name,x:px,y:py,side:'WSEN'[k],locked:port.locked,source:'demo'});
  }
  asic.cells=[...library.values()];
  return normalizeProject({...base,name:'Bridge_ASIC32',asic});
}

// A synthetic package with three documented spare supply sites. No spare
// signal pin is promoted by the planner. These are fixture declarations.
export function powerExample(){
  const p=bondExample(),a=p.asic;
  for(const pad of a.pads){
    if(pad.pad==='PAD_2')pad.y=510;
    if(pad.pad==='PAD_3')pad.y=306;
  }
  for(const [pin,name,kind,voltage,cell,side,x,y] of [
    ['15','VDD18_B','power','1.8','SUP18','S',510,-890],
    ['29','VDD33_B','power','3.3','SUP33','N',-102,890],
    ['30','VSS3','ground','0','GND0','N',-306,890]
  ]){
    const pad='PAD_'+pin;
    p.pins[p.pins.findIndex(q=>q.pin===pin)]={pin,pad,kind,voltage};
    a.pads.push({pad,cell,x,y,side,locked:false,source:'demo'});
    p.ports.push({name,kind,voltage});
  }
  const rails=[
    {net:'VDD18',kind:'power',voltage:'1.8',ports:['VDD18','VDD18_B'],load:72,limit:45,minPins:1,sides:'WS',slots:['15']},
    {net:'VDD33',kind:'power',voltage:'3.3',ports:['VDD33','VDD33_B'],load:56,limit:35,minPins:1,sides:'EN',slots:['29']},
    {net:'VSS',kind:'ground',voltage:'0',ports:['VSS1','VSS2','VSS3'],load:128,limit:50,minPins:2,sides:'SN',slots:['30']}
  ];
  const zones=[{side:'W',kind:'digital'},{side:'S',kind:'digital'},{side:'E',kind:'digital'},
    {side:'N',from:0,to:410,kind:'analog'},{side:'N',from:510,kind:'digital'}];
  const paths=p.ports.filter(q=>['clock','io','analog'].includes(q.kind)).map(q=>({
    port:q.name,clamp:q.kind==='analog'?'CL_A33':q.voltage==='1.8'?'CL_D18':'CL_D33',
    supply:q.voltage==='1.8'?'VDD18':'VDD33',ground:'VSS'
  }));
  return normalizeProject({...p,name:'Bridge_Power32',policy:{rails,zones,paths}});
}
