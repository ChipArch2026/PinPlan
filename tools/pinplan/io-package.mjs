import { prepareExchange } from './io-exchange.mjs';

// Each document belongs to a distinct revision. The fixed digests bind this
// case study to reviewed observations, not to the user's active project.
export async function reviewBoard(input,parameters={basis:'signal',evidence:'routed',limitNm:245830,holds:[]}){
 const check=(ok,message)=>{if(!ok)throw Error('实板对照 · '+message)};
 const fixed={
  qfn:'bfe031423972c7b3ece3962b98c1f7f33cd690e4455b0090575501e3c83b1657',
  carriers:'25e7994be0bc7cc0d69f19d4cbd8161ffc5d110e5f523a21fb0316d167224e9c',
  demo:'c6716502087ca5eb98d6a5ff0047c0b78937ec76e9de32747a099ceca2c201d8',
  reset:'9da801e5aadf7bcc3ce9b484712972d1f2e60ea947a72d9cf21e18a0d2b1dfb8',
  paths:'f2b974ffacf21a067953dabc05a08014b8e5aa7eb5543338024df35cf93bac59'
 };
 const values=structuredClone(parameters);
 const snapshot=async k=>{
  const raw=JSON.stringify(input[k]);
  check(raw&&raw.length<200000,k+' 证据缺失或过大。');
  const hash=await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw+'\n'));
  check(Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('')===fixed[k],k+' 摘要不符。请使用本版随附文件。');
  return JSON.parse(raw);
 };
 const [qfn,carriers,demo,reset,paths,model]=await Promise.all([...Object.keys(fixed).map(snapshot),
   prepareExchange(input.routes,input.sites,input.programmed,input.expanded)]);
 const proposal=model.plan(values);
 check(reset.revision===model.revision&&paths.revision===model.revision&&demo.project.mpw7SitesSha256===proposal.compactSha256.sites,'工程版本不一致。');
 const positions=new Map(reset.instances.map(t=>[t.instance,t]));
 const transform=(t,[,x,y])=>{
  check([0,3,6].includes(t.rotation),'实例方向不在已核对的集合。');
  const [dx,dy]=t.rotation===0?[x,y]:t.rotation===3?[y,-x]:[-x,y];
  return [t.x+dx,t.y+dy];
 };
 const equal=(a,b)=>a.length===b.length&&a.every((t,i)=>t===b[i]);
 const chain=[],mismatch=[];
 const gpio=qfn.gpio.map((p,i)=>{
  const t=carriers.gpio[i],card=demo.gpio[i],r=paths.rows[i],place=positions.get(r.control);
  check(p.gpio===i&&t.gpio===i&&card.gpio===i&&r.gpio===i&&p.qfn===t.qfn&&card.qfn===t.qfn&&card.wlcsp===t.wlcsp&&
    t.qfn22===t.wlcspA2&&t.qfn22.replace('CON1.','A').replace('CON2.','B')===card.j7&&qfn.qfn[p.qfn-1].signal==='mprj_io['+i+']','载板与工程脚号不一致。');
  check(place&&r.bus.length===13&&r.paths.length===14,'控制器证据不全。');
  for(const bit of reset.rows){
   const b=r.bus[bit.bit],entry=transform(place,bit.entry);
   check(b.index===i*13+bit.bit&&b.endpoints===2,'复位总线编号不一致。');
   if(!bit.output)continue;
   const j=paths.aliases.findIndex(k=>k.ctrlPin===bit.output),route=r.paths[j],exit=transform(place,bit.exit);
   check(route&&equal(route.controlPoint,exit)&&route.role===paths.aliases[j].role,'控制器出口与外部路径不符。');
   const record={gpio:i,control:r.control,bit:bit.bit,bus:b.index,gate:b.gate,contact:b.observed,entry,exit,
    resetOr:bit.or2,setNand:bit.nand2b,storage:bit.dfbbn,buffer:bit.buffer,padPin:paths.aliases[j].padPin,
    net:route.net,pad:route.padPoint,shapes:route.shapes,cuts:route.cuts};
   chain.push(record);
   if(b.gate!==b.observed)mismatch.push(record);
  }
  return {...p,...t,j7:card.j7,boardNet:card.net,port:card.userPort,gate:r.gate,layout:r.layout};
 });
 const x=mismatch[0],y=reset.joined.bitMismatch[0];
 check(chain.length===418&&mismatch.length===1&&x.bus===380&&x.gpio===29&&x.bit===3&&x.padPin==='INP_DIS'&&
  equal(x.entry,y.entry)&&equal(x.exit,y.exit)&&equal(x.pad,y.pad)&&x.gate===1&&x.contact===0,'控制器差异与同版接点记录不符。');
 const review=plan=>plan.details.map(d=>{
  const from=gpio[d.from],to=gpio[d.to];
  check(from.port===d.port,'原工程与载板对照表的信号名不符。');
  return {port:d.port,from:d.from,to:d.to,fromPin:from.qfn,toPin:to.qfn,fromBall:from.wlcsp,toBall:to.wlcsp,
   fromJ7:from.j7,toJ7:to.j7,requiredNet:from.boardNet,actualNet:to.boardNet,
   compatible:from.boardNet===to.boardNet&&from.port===to.port,locked:d.locked,wireDeltaNm:d.wireDeltaNm};
 });
 const rows=review(proposal),conflicts=rows.filter(t=>!t.compatible);
 // Keeping each of the 30 original board functions fixes its GPIO. Do not
 // change the proposed result to obscure why a smaller total was rejected.
 const preserved=model.plan({...proposal.parameters,holds:rows.map(r=>r.from)});
 check(preserved.moved===0&&review(preserved).every(t=>t.compatible),'保留外部功能的复核失败。');
 return {schema:'pinplan-board-review/1',revision:model.revision,approved:false,scope:'TT123 2.2.6 × QFN 2.2 / WLCSP A2，按同号触点作逻辑对照，未验证实际装配、键合、固件、运行态和电气等级。',
  sources:{...qfn.sources,...carriers.sources,demo:demo.board},digests:{...fixed,...proposal.compactSha256},
  qfn:qfn.qfn,gpio,chain,mismatch,proposal,preserved,rows,conflicts,supply:demo.supply,
  summary:{compared:rows.length,matched:rows.length-conflicts.length,conflicts:conflicts.length,
   carrierRenumbered:gpio.filter(t=>t.qfn22!==t.qfn32).length,controlPaths:chain.length,
   boardCompatible:!conflicts.length,runtimeVerified:false,retained:'original'}};
}
export function boardFiles(a){
 const table=(rows,keys)=>{
  const fields=keys.split(' '),q=v=>'"'+String(v??'').replaceAll('"','""')+'"';
  return [fields.join(','),...rows.map(r=>fields.map(k=>q(r[k])).join(','))].join('\r\n')+'\r\n';
 };
 return {'board-review.json':JSON.stringify(a,null,2)+'\n',
  'board-mapping.csv':table(a.gpio,'gpio port qfn wlcsp m2J1 archive fixture qfn22 wlcspA2 qfn32 j7 boardNet gate layout'),
  'qfn64.csv':table(a.qfn,'pin signal'),
  'board-compatibility.csv':table(a.rows,'port from to fromPin toPin fromBall toBall fromJ7 toJ7 requiredNet actualNet compatible locked wireDeltaNm'),
  'reset-chain.csv':table(a.chain,'gpio control bit bus gate contact entry resetOr setNand storage buffer exit net padPin pad shapes cuts')};
}
