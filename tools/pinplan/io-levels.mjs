// Static digital interface checks. All comparisons use integer mV, µA and fF.
// Receiver currents are absolute input demands, not signed SPICE currents.
// A Liberty table point or a nominal drive code is never converted to an IO limit.
const ppLevelEngine=(()=>{
 const own=(a,k)=>Object.hasOwn(a,k);
 const absent=v=>v==null||v==='';
 const num=(v,k,max=1000000000,min=0)=>{
  if(absent(v))return null;
  if(!Number.isSafeInteger(v)||v<min||v>max)throw Error(k+' 应为 '+min+' 至 '+max+' 的整数。');
  return v;
 };
 const str=(v,k,allow=false)=>{
  if(allow&&absent(v))return null;
  if(typeof v!=='string'||!v||v!==v.trim()||v.length>(k==='source'?512:128)||/[\p{Cc}\p{Cf}\p{Cs}\u2028\u2029\uFFFD]/u.test(v)||/^[=+@-]/.test(v.normalize('NFKC').trimStart()))throw Error(k+' 需要有效的文本。');
  return v;
 };
 function keys(v,fields,k){
  if(v===null||typeof v!=='object'||Array.isArray(v)||![null,Object.prototype].includes(Object.getPrototypeOf(v)))throw Error(k+' 需要对象。');
  for(const name of Object.keys(v))if(!fields.includes(name))throw Error(k+' 不支持字段 '+name+'。');
 }
 function list(v,n,k,empty=true){
  if(!Array.isArray(v)||(!empty&&!v.length)||v.length>n)throw Error(k+' 需填写最多 '+n+' 项的列表。');
  return v;
 }
 const status=q=>q.some(x=>x.level==='error')?'error':q.length?'unknown':'ok';
 const key=(...v)=>JSON.stringify(v);
 const fixed=v=>{const n=Math.round(+v*1000);return !absent(v)&&n>0&&Number.isSafeInteger(n)&&n/1000===+v?n:null};
 const inp=['vilMaxMv','vihMinMv','iilUa','iihUa','inputFf'];
 const out=['volMaxMv','vohMinMv','iolUa','iohUa','maxLoadFf'];
 const tx=(r,pad)=>r.mode===(pad?'output':'input');
 const base=['corner','mode','source','supplyMv'];
 const rating=['cell','standard','nominalMv','driveUa','scope'],peer=['ports','traceFf','noiseLowMv','noiseHighMv','reserveMv'];
 const digital=p=>['clock','io'].includes(p.kind);
 function record(v,pad,corners){
  if(!['input','output'].includes(v?.mode))throw Error('电气接口方向应为 input 或 output，均从芯片侧定义。');
  const fields=tx(v,pad)?out:inp;
  keys(v,[...base,...(pad?rating:peer),...fields],pad?'PAD 工况':'外部接口');
  const corner=str(v.corner,'corner');
  if(!corners.has(corner))throw Error('未声明的检查工况 '+corner+'。');
  const r={corner,mode:v.mode,supplyMv:num(v.supplyMv,'supplyMv',100000,1),source:str(v.source,'source',true)};
  if(pad){
   if(!['pad','model','internal-pin'].includes(v.scope))throw Error('额定资料 scope 应为 pad、model 或 internal-pin。');
   Object.assign(r,{scope:v.scope,standard:str(v.standard,'standard',true),cell:str(v.cell,'cell'),nominalMv:num(v.nominalMv,'nominalMv',100000,1),
    driveUa:num(v.driveUa,'driveUa',1000000000,1)});
   if(r.mode==='input'&&r.driveUa!=null)throw Error('输入接收端不得声明 PAD 输出档位。');
  }else{
   for(const name of peer.slice(1))r[name]=num(v[name],name,name==='traceFf'?1000000000:100000);
  }
  for(const name of fields)r[name]=num(v[name],name,name.endsWith('Mv')?100000:1000000000);
  const a=r[fields[0]],b=r[fields[1]];
  if(a!=null&&b!=null&&a>=b)throw Error('同一组高电平必须高于低电平。');
  return r;
 }
 function prepare(project,spec){
  keys(spec,['schema','corners','ratings','links'],'数字接口');
  if(spec.schema!=='pinplan-levels/1')throw Error('数字接口 schema 应为 pinplan-levels/1。');
  const corners=new Map(),ratings=new Map(),links=new Map(),context=[],signals=project.ports.filter(digital);
  const ports=new Map(signals.map(p=>[p.name,p])),cells=new Map((project.asic?.cells||[]).map(c=>[c.cell,c]));
  for(const v of list(spec.corners,64,'corners',false)){
   keys(v,['id','temperatureC','process'],'工况');
   const id=str(v.id,'id');
   if(corners.has(id))throw Error('重复的工况 '+id+'。');
   corners.set(id,{id,temperatureC:num(v.temperatureC,'temperatureC',500,-273),process:str(v.process,'process',true)});
  }
  const modes=p=>p.direction==='inout'?['input','output']:['input','output'].includes(p.direction)?[p.direction]:[];
  const workload=signals.reduce((n,p)=>n+Math.max(1,modes(p).length),0)*corners.size;
  if(workload>32768)throw Error('端口、方向和工况组合超过 32768，请分批检查。');
  const rateKey=z=>key(z.cell,z.mode,z.corner,z.standard,z.nominalMv,z.supplyMv,z.driveUa);
  for(const t of list(spec.ratings,32768,'ratings')){
   const r=record(t,true,corners);
   if(!cells.has(r.cell))throw Error('额定资料引用了未知 IO 单元 '+r.cell+'。');
   if(r.scope!=='pad'){context.push(r);continue}
   const k=rateKey(r);
   if(ratings.has(k))throw Error(r.cell+' 在同一条件下有重复的 PAD 额定资料。');
   ratings.set(k,r);
  }
  for(const t of list(spec.links,32768,'links')){
   const r=record(t,false,corners);
   for(const name of list(t.ports,4096,'ports',false)){
    const p=ports.get(str(name,'port'));
    if(!p||!modes(p).includes(r.mode))throw Error(name+' 与数字接口方向不一致或不在工程内。');
    const k=key(name,r.mode,r.corner);
    if(links.has(k))throw Error(name+' 在同一方向、工况下重复声明外部接口。');
    links.set(k,r);
   }
  }
  const messages={LEVEL_DIRECTION:'缺少端口方向',LEVEL_CELL:'没有匹配到已选 PAD 单元',LEVEL_PEER:'缺少该方向的外部接口',LEVEL_PVT:'工艺、温度或工作电压不完整',LEVEL_STANDARD:'端口标准或标称电压待核',LEVEL_DRIVE:'缺少明确输出驱动档位',LEVEL_RATING:'没有完全匹配的 PAD 级工况记录',LEVEL_SOURCE:'缺少资料来源',LEVEL_INCOMPLETE:'缺少电平、保留量、电流或电容资料',LEVEL_LOW:'低电平余量不足',LEVEL_HIGH:'高电平余量不足',LEVEL_SINK:'低电平灌电流超限',LEVEL_SOURCE_CURRENT:'高电平拉电流超限',LEVEL_CAP:'总负载超过驱动端声明值'};
  function measure(p,cell,mode,c){
   const port=p.name,corner=c.id,link=links.get(key(port,mode,corner)),supplyMv=link?.supplyMv??null;
   const nominalMv=fixed(p.voltage),driveUa=mode==='output'?fixed(p.drive):null;
   const standard=p.standard||null,ref=ratings.get(rateKey({cell,mode,corner,standard,nominalMv,supplyMv,driveUa}));
   const problems=[];
   const add=(code,level='unknown')=>problems.push({level,code,port,corner,mode,message:port+' · '+corner+' · '+(mode==='input'?'输入':mode==='output'?'输出':'方向待核')+' · '+messages[code]+'。'});
   if(!mode)add('LEVEL_DIRECTION');
   if(!cell||!cells.has(cell))add('LEVEL_CELL');
   if(!link)add('LEVEL_PEER');
   if(!c.process||c.temperatureC==null||!supplyMv)add('LEVEL_PVT');
   if(!standard||nominalMv==null)add('LEVEL_STANDARD');
   if(mode==='output'&&!driveUa)add('LEVEL_DRIVE');
   if(!ref)add('LEVEL_RATING');
   if(link&&!link.source||ref&&!ref.source)add('LEVEL_SOURCE');
   const [sender,receiver]=mode==='output'?[ref,link]:[link,ref];
   const diff=(a,b,d=0)=>[a,b,d].every(Number.isFinite)?a-b-d:null;
   const reserve=link?.reserveMv??null;
   const lowMv=diff(receiver?.vilMaxMv,sender?.volMaxMv,link?.noiseLowMv??null);
   const highMv=diff(sender?.vohMinMv,receiver?.vihMinMv,link?.noiseHighMv??null);
   const lowSlackMv=diff(lowMv,reserve),highSlackMv=diff(highMv,reserve);
   const sinkSlackUa=diff(sender?.iolUa,receiver?.iilUa),sourceSlackUa=diff(sender?.iohUa,receiver?.iihUa);
   const loadFf=receiver?.inputFf!=null&&link?.traceFf!=null?receiver.inputFf+link.traceFf:null;
   const capSlackFf=diff(sender?.maxLoadFf,loadFf);
   const checks=[['LEVEL_LOW',lowSlackMv],['LEVEL_HIGH',highSlackMv],['LEVEL_SINK',sinkSlackUa],['LEVEL_SOURCE_CURRENT',sourceSlackUa],['LEVEL_CAP',capSlackFf]];
   if(link&&ref&&checks.some(q=>q[1]==null))add('LEVEL_INCOMPLETE');
   // Preserve missing operands. For a known contradiction use a separate
   // optimistic bound, never a zero-filled value in the displayed margin.
   const lowUpperMv=diff(receiver?.vilMaxMv,sender?.volMaxMv,(link?.noiseLowMv??0)+(reserve??0));
   const highUpperMv=diff(sender?.vohMinMv,receiver?.vihMinMv,(link?.noiseHighMv??0)+(reserve??0));
   const capUpperFf=diff(sender?.maxLoadFf,(receiver?.inputFf??0)+(link?.traceFf??0));
   const upper=[lowUpperMv,highUpperMv,sinkSlackUa,sourceSlackUa,capUpperFf];
   for(const [i,[code,n]] of checks.entries())if((n??upper[i])<0)add(code,'error');
   return {port,cell:cell||null,mode,corner,temperatureC:c.temperatureC,process:c.process,standard,nominalMv,supplyMv,driveUa,status:status(problems),
    lowMv,highMv,reserveMv:reserve,lowSlackMv,highSlackMv,lowUpperMv,highUpperMv,capUpperFf,sinkSlackUa,sourceSlackUa,loadFf,capSlackFf,
    primary:ref?.source??null,peer:link?.source??null,
    vilMaxMv:receiver?.vilMaxMv??null,vihMinMv:receiver?.vihMinMv??null,volMaxMv:sender?.volMaxMv??null,vohMinMv:sender?.vohMinMv??null,
    noiseLowMv:link?.noiseLowMv??null,noiseHighMv:link?.noiseHighMv??null,iolUa:sender?.iolUa??null,iohUa:sender?.iohUa??null,
    iilUa:receiver?.iilUa??null,iihUa:receiver?.iihUa??null,traceFf:link?.traceFf??null,inputFf:receiver?.inputFf??null,maxLoadFf:sender?.maxLoadFf??null,
    codes:problems.map(q=>q.code),problems};
  }
  const rankCache=new Map();let count=0;
  function rank(p,cell){
   if(!digital(p))return 0;
   const id=key(p.name,cell);
   if(!rankCache.has(id)){
    let penalty=modes(p).length?0:1;
    for(const mode of modes(p))for(const corner of corners.values()){
     if(++count>250000)throw Error('候选单元与工况组合超过 250000，请缩小本次参与选型的库。');
     const state=measure(p,cell,mode,corner).status;
     penalty=Math.max(penalty,state==='error'?2:state==='unknown'?1:0);
    }
    rankCache.set(id,penalty);
   }
   return rankCache.get(id);
  }
  function audit(plan){
   const rows=[],issues=[],selected=new Map(plan.rows.map(r=>[r.port,r]));
   if(!signals.length)issues.push({level:'unknown',code:'LEVEL_EMPTY',message:'工程内无可核对的数字或时钟端口。'});
   for(const p of signals){
    const s=selected.get(p.name),directions=modes(p);
    for(const mode of directions.length?directions:[null])for(const corner of corners.values()){
     const {problems,...r}=measure(p,s?.cell,mode,corner);
     rows.push({...r,pin:s?.pin||null,pad:s?.pad||null});
     issues.push(...problems);
    }
   }
   const worst=field=>rows.reduce((m,r)=>r[field]==null||m!==null&&r[field]>=m?m:r[field],null);
   const summary={status:status(issues),ports:signals.length,corners:corners.size,checks:rows.length,matched:rows.filter(r=>r.status==='ok').length,
    errors:issues.filter(q=>q.level==='error').length,unknown:issues.filter(q=>q.level==='unknown').length,ignored:context.length,
    lowSlackMv:worst('lowSlackMv'),highSlackMv:worst('highSlackMv'),sinkSlackUa:worst('sinkSlackUa'),sourceSlackUa:worst('sourceSlackUa'),capSlackFf:worst('capSlackFf')};
   return {summary,rows,issues,notes:[
    '对每个数字和时钟端口逐工况检查。双向端口分别核对输入、输出。模拟信号、电源、地不在本表的电平检查范围。',
    '按外部 PAD、标准、标称电压、实际供电、方向、工况和输出档位精确查表。模型或内部引脚记录仅供参考。',
    '低电平净余量 = VIL(max) − VOL(max) − 低电平扰动 − 要求保留量。高电平净余量 = VOH(min) − VIH(min) − 高电平扰动 − 要求保留量。',
    '按灌、拉电流绝对值分别比较。总负载为接收电容与互连电容之和。未检查过压耐受、动态波形、扇出分配、时序或工艺可靠性。'
   ]};
  }
  return {rank,audit};
 }
 return {prepare};
})();
export function prepareLevels(project,spec){return ppLevelEngine.prepare(project,spec)}
export function auditLevels(project,plan,spec){return prepareLevels(project,spec).audit(plan)}

// Explicit values limited to the built-in synthetic Bridge test. Not a PDK.
export function levelsExample(){
 const corners=[{id:'T25',temperatureC:25,process:'TT'},{id:'S85',temperatureC:85,process:'SS'}];
 const ratings=[],links=[];
 const data=['reset_n','test_en',...Array.from({length:8},(_,i)=>'din['+i+']')];
 const outputs=Array.from({length:8},(_,i)=>'dout['+i+']');
 for(const {id:corner} of corners){
  const slow=corner==='S85',s=slow?1710:1800,t=slow?3135:3300;
  const proof={corner,scope:'pad',source:'PP_DEMO 合成 PAD 规格 / '+corner};
  const link={corner,source:'PP_DEMO 合成板端规格 / '+corner,noiseLowMv:80,noiseHighMv:100,reserveMv:90};
  for(const [cell,ports] of [['DIO18',data],['CLK18',['clk_in']]]){
   ratings.push({...proof,cell,mode:'input',standard:'LVCMOS18',nominalMv:1800,supplyMv:s,vilMaxMv:slow?485:520,vihMinMv:slow?1250:1210,
    iilUa:10,iihUa:12,inputFf:cell==='CLK18'?4200:3400});
   links.push({...link,ports:[...ports],mode:'input',supplyMv:s,traceFf:cell==='CLK18'?2000:1600,
    volMaxMv:220,vohMinMv:slow?1510:1600,iolUa:200,iohUa:200,maxLoadFf:7000});
  }
  ratings.push({...proof,cell:'DIO18',mode:'output',standard:'LVCMOS18',nominalMv:1800,supplyMv:s,driveUa:4000,
   volMaxMv:slow?235:200,vohMinMv:slow?1500:1600,iolUa:3400,iohUa:3000,maxLoadFf:7500});
  links.push({...link,ports:['irq'],mode:'output',supplyMv:s,traceFf:1400,vilMaxMv:500,vihMinMv:1260,iilUa:850,iihUa:650,inputFf:4400});
  ratings.push({...proof,cell:'DIO33',mode:'output',standard:'LVCMOS33',nominalMv:3300,supplyMv:t,driveUa:8000,
   volMaxMv:slow?340:295,vohMinMv:slow?2690:2860,iolUa:6500,iohUa:slow?5200:6000,maxLoadFf:slow?12000:14000});
  links.push({...link,ports:[...outputs],mode:'output',supplyMv:t,traceFf:2200,vilMaxMv:775,vihMinMv:2450,iilUa:3500,iihUa:2900,inputFf:9000});
 }
 return {schema:'pinplan-levels/1',corners,ratings,links};
}

