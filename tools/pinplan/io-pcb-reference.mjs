import { normalizePCB } from './io-pcb.mjs';
import { comparePCBInputs, reviewPCBPorts, pcbAuditFiles, resolvePCBSignals, pcbResolutionFiles } from './io-pcb-io.mjs';

// Read-only reference data. Preserve original package assignments and port
// names. A replacement board or injected wiring change is a negative control.
export function pcbReference(key,data){
 const sources=data.tt.boards;
 let base,pcb,entries,original,title,scope,details,focus;
 const make=(project,source,device,boards,links,rows)=>normalizePCB({schema:'pinplan-pcb/1',project,source,scope:'all',device,boards,links,rows});
 if(['qfn22','wlcspA2','qfn32','swap'].includes(key)){
  const variant=key==='wlcspA2'?'wlcspA2':'qfn22';
  const user=data.demo.gpio.filter(g=>g.userPort);
  const links=data.demo.gpio.map(g=>({
   a:{board:'CAR',ref:g.j7[0]==='A'?'CON1':'CON2',pin:g.j7.slice(1)},b:{board:'BASE',ref:'J7',pin:g.j7}
  }));
  details=user.map(g=>({port:g.userPort,gpio:g.gpio}));
  original=user.map(g=>({port:g.userPort,pin:String(variant==='qfn22'?g.qfn:g.wlcsp)}));
  const rows=user.map(g=>({port:g.userPort,target:{board:'BASE',ref:'J7',pin:g.j7,net:g.net}}));
  base=make('TinyTapeout-123','TT123 2.2.6 · 旧版 CON1 对 A、CON2 对 B，38 个 GPIO 同号配对',{board:'CAR',ref:'U1'},[sources[variant],sources.demo],links,rows);
  pcb=key==='qfn32'?normalizePCB({...base,boards:[sources.qfn32,sources.demo]}):base;
  entries=structuredClone(original);
  if(key==='swap'){
   const [a,b]=[22,24].map(n=>entries.find(t=>t.port===data.demo.gpio.find(g=>g.gpio===n).userPort));
   [a.pin,b.pin]=[b.pin,a.pin];
  }
  title=({qfn22:'QFN 2.2 × TT123',wlcspA2:'WLCSP A2 × TT123',qfn32:'换版反例 · QFN 3.2',swap:'错接反例 · 交换 GPIO 22 与 24'})[key];
  scope='只对照 30 个用户端口。按旧版 38 组连接器触点核对到 J7，未检查其余电源、管理脚或装配。'+(key==='qfn32'?'将旧配对套到 3.2 是故意构造的反例，不能按此装配。':key==='swap'?'交换两条绑定用于验证错接检测。':'');
  focus='inputs[1]';
 }else if(['oc21','oc20','ocReplace','ocOpen'].includes(key)){
  const board=data.orange.boards[key==='oc20'?1:0];
  const pick=b=>({id:'OC',revision:b.revision,source:data.orange.sources[b.revision+'.kicad_pcb'].url,format:'kicad_pcb',contacts:b.contacts});
  details=board.rows.filter(t=>t.connector.length&&['usb','gpio'].includes(t.group));
  original=details.map(({port,pin})=>({port,pin}));
  const rows=details.map(t=>{
   const goals=t.connector.map(c=>({board:'OC',...c}));
   const row={port:t.port,target:goals[0]};
   if(goals.length>1)row.also=goals.slice(1);
   if(t.via){
    const {ref,from,to,ohm}=t.via;
    row.series=[{board:'OC',ref,from,to,ohm,source:'OrangeCrab '+board.revision+' · IO.sch · '+ref+(t.via.partReview?' 标称与订货号待核':'')}];
   }
   return row;
  });
  base=make('OrangeCrab','OrangeCrab '+board.revision+' · LPF LOCATE 与原理图对照',{board:'OC',ref:'U3'},[pick(board)],[],rows);
  pcb=structuredClone(base);
  if(key==='ocReplace')pcb.boards=[pick(data.orange.boards[1])];
  if(key==='ocOpen')delete pcb.rows.find(t=>t.port==='usb_d_p').series;
  entries=original;
  title=({oc21:'OrangeCrab r0.2.1',oc20:'OrangeCrab r0.2',ocReplace:'换版反例 · 新约束对旧板',ocOpen:'缺证反例 · 省略 USB D+ 串阻'})[key];
  scope=board.summary.located+' 条 LOCATE 中，选取 '+board.summary.directGPIO+' 条直连 GPIO、'+board.summary.seriesGPIO+' 条串阻 GPIO 和 2 条 USB 数据线。'+
   (key==='ocReplace'?'保留新版目标与原理图，换用旧版 PCB。':'')+
   (!board.footprintMatch||key==='ocReplace'?'旧版封装文字与图纸不一致，RN10 标称值与料号待核。':'USB-C 的正反插触点均需同网。')+
   (key==='oc20'||key==='ocReplace'?'仅核对到焊盘，未确认装配。':'新版原理图的 J1、J2、J6 标为 DNP，GPIO 只核对到排针焊盘。')+
   (key==='ocOpen'?'此处有意删除 R21 的证据，不代表实物开路。':'');
  focus='usb_d_p';
 }else throw Error('未知板卡用例。');
 const before=reviewPCBPorts(base,original),after=reviewPCBPorts(pcb,entries);
 const change=comparePCBInputs(base,pcb);
 return {key,title,scope,details,focus,base,original,pcb,entries,before,after,change};
}
export function pcbReferenceFiles(r){
 const files={...pcbAuditFiles(r.pcb,r.before,r.after,r.change),...pcbResolutionFiles(resolvePCBSignals(r.pcb,r.entries))};
 files['pcb-baseline.json']=JSON.stringify({pcb:r.base,assignments:r.original},null,2)+'\n';
 files['pcb-scope.json']=JSON.stringify({key:r.key,title:r.title,scope:r.scope,approved:false,details:r.details},null,2)+'\n';
 return files;
}

export function pcbDataSources(){
 return [
  ['lands','tt-lands','9ef184b72039b4aa4521189ca81de4d4a267297659421eebe9bad49d9bd06df9'],
  ['tt','tt-pcb','f449654c6d42d16c2591ce3e5fe88eabfa16ef298a829f1a780e74295129dc1f'],
  ['demo','tt-demo','fe3af4f74c792afee615cf9c5255d418eca6f0a2116af59362e0b5485ff66ddf'],
  ['orange','orangecrab','2b365952ca227b9c6bb81a18082d9ca06ce91f6c519d955bfa133d27d90cc3d1'],
  ['copper','tt-copper','4e0f6133e003b9f5f2eea46f6ee33366a27fbc5da6c39741cf6109475fd534cb']
 ];
}
export async function verifyPCBData(data,digest){
 for(const [k,name,expected] of pcbDataSources()){
  if(await digest(JSON.stringify(data[k]))!==expected)throw Error('样本数据核对失败 · '+name+'。请使用完整的原始交付。');
 }
 return data;
}
export function pcbCopperFiles(data){
 const rows=Object.entries(data.boards).flatMap(([board,b])=>b.rows.map(t=>({...t,board})));
 const cell=v=>'"'+String(v??'').replaceAll('"','""')+'"';
 const header='board gpio net start end endFunction connected segments vias copperLengthNm layers terminals bridges'.split(' ');
 const csv=[header.join(','),...rows.map(r=>header.map(k=>cell(Array.isArray(r[k])?r[k].join('|'):r[k])).join(','))].join('\r\n')+'\r\n';
 return {'pcb-copper.json':JSON.stringify(data,null,2)+'\n','pcb-copper.csv':csv};
}

