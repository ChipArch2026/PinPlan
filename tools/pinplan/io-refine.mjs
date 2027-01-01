// A second pass on an already bound ring. The one-dimensional state is
// the last PAD centre on a side. Do not mix its local optimum with a claim
// of global routing optimality: a full-project check follows this pass.
export function refineLimits(v){
 const exact=x=>Number.isFinite(x)&&Math.round(x*1000)/1000===x;
 if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!['step','radius','objective','preserveReturn','preserveBond','fillCost'].includes(k))||
    !['fillers','distance','tradeoff'].includes(v.objective)||!exact(v.step)||!exact(v.radius)||v.step<=0||v.radius<v.step||v.radius>250||v.radius>v.step*1024)
  throw Error('位置优化须指定 fillers、distance 或 tradeoff。步长和移动半径使用整数 nm，半径至少一个步长，最多 250 µm 和 1024 步。');
 if(v.preserveReturn!==undefined&&typeof v.preserveReturn!=='boolean')throw Error('preserveReturn 必须是布尔值。');
 if(v.preserveBond!==undefined&&typeof v.preserveBond!=='boolean')throw Error('preserveBond 必须是布尔值。');
 if(v.objective==='tradeoff'?(!exact(v.fillCost)||v.fillCost<=0||v.fillCost>10000):v.fillCost!==undefined)
  throw Error('折中方案需明确每个填充单元的折算距离，范围为 0.001 至 10000 µm。');
 return {step:v.step,radius:v.radius,objective:v.objective,...(v.preserveReturn!==undefined?{preserveReturn:v.preserveReturn}:{}),...(v.preserveBond!==undefined?{preserveBond:v.preserveBond}:{}),...(v.objective==='tradeoff'?{fillCost:v.fillCost}:{})};
}
export function bondProjection({rows,project}){
 const leads=new Map(project.asic.leads.map(q=>[q.pin,q])),lengths=new Map();
 let total=0;
 for(const {port,pin,x,y} of rows){
  const at=leads.get(pin);
  if(![x,y,at?.x,at?.y].every(Number.isFinite)||lengths.has(port))return null;
  const length=Math.hypot(x-at.x,y-at.y);
  total+=length;lengths.set(port,length);
 }
 return {lengths,total};
}
// If an independent side optimum consumes too much analog isolation,
// retry once from the original placement. For a fast/analog pair let u
// be its original unit separation vector. Bounding the sum of the two
// inward projections by d - floor implies ||new separation|| >= floor.
// Per-axis bounds are sufficient, not necessary. A successful first pass
// never sees them, and all measurements are repeated after the retry.
function isolationLimits(items,baseline,options,range,minimum){
 const fast=new Set(baseline.isolation.map(t=>t.fast));
 const analog=items.filter(t=>t.r.kind==='analog'),digital=items.filter(t=>fast.has(t.row.port));
 const touched=new Set();
 const room=(t,k)=>{
  if(t.fixed||!k)return 0;
  const sign=Math.sign(k),a=t.axis;
  // Both the distance-to-module and projection-to-lead constraints keep
  // a moving centre inside the interval between its old point and mirror.
  const allowed=Math.min(range,2*sign*(t.m[a]-t.q[a]),options.preserveBond?2*sign*(t.lead[a]-t.q[a]):Infinity);
  return Math.max(0,allowed)*Math.abs(k);
 };
 const cap=(t,k,allowed,limit)=>{
  if(!k||allowed<=limit+1e-10)return;
  const bound=limit*1000/k;
  if(k>0)t.high=Math.min(t.high,bound);else t.low=Math.max(t.low,bound);
  touched.add(t.row.port);
 };
 let pairs=0,restricted=0;
 for(const t of items){t.low=-Infinity;t.high=Infinity}
 for(const a of analog)for(const b of digital){
  pairs++;
  const length=Math.hypot(a.q.x-b.q.x,a.q.y-b.q.y);
  if(!length||length+1e-7<minimum)throw Error('初排隔离与复核基准不一致。');
  const slack=Math.max(0,length-minimum);
  if(slack>=range*2)continue;
  const ka=(b.q[a.axis]-a.q[a.axis])/length,kb=(a.q[b.axis]-b.q[b.axis])/length;
  const ea=room(a,ka),eb=room(b,kb);
  if(ea+eb<=slack+1e-10)continue;
  // An endpoint unable to move inward gives its unused share to the other.
  const budget=Math.min(ea,Math.max(slack/2,slack-eb));
  cap(a,ka,ea,budget);cap(b,kb,eb,slack-budget);restricted++;
 }
 return {pairs,restricted,ports:[...touched].sort()};
}
export function refineCandidate(input,baseline,perimeter,retry=null){
 const cfg=refineLimits(input.refine),{project:p,rows}=baseline,a=p.asic;
 const result={options:cfg,attempted:false,accepted:false,reason:'',changes:[],sides:[],transitions:0,locations:0};
 if(retry){
  result.isolationRetry={...retry,pairs:0,restricted:0,ports:[]};
  result.transitions=retry.firstTransitions;result.locations=retry.firstLocations;
 }
 const stop=reason=>({result:{...result,reason,changes:[]},project:null});
 if(!perimeter?.ok||!input.kit||baseline.issues.length||!rows.length||rows.length!==a?.pads.length||
    !baseline.bonding||baseline.bonding.complete!==rows.length||!Number.isFinite(baseline.bonding.longest)||
    !Number.isFinite(baseline.bonding.maxAngle)||p.oa||p.landing||p.wireLoops||p.anchors)
  return stop('仅对位置、端口、单元、键合与填充均完整的独立规划做沿边优化。');
 const by=(list,key)=>new Map(list.map(q=>[q[key],q]));
 const pads=by(a.pads,'pad'),cells=by(a.cells,'cell'),ports=by(p.ports,'name'),targets=by(input.modules,'name'),leads=by(a.leads,'pin');
 const old=by(input.project.asic?.pads||[],'pad'),paths=by(p.policy?.paths||[],'port'),rails=by(p.policy?.rails||[],'net'),assigned=by(rows,'port');
 if(new Set(rows.map(q=>q.pad)).size!==rows.length)return stop('端口和实例须一一对应。');
 const nm=t=>Math.round(t*1000),eps=1e-8,step=nm(cfg.step),count=Math.floor(nm(cfg.radius)/step);
 const maxBond=baseline.bonding.longest,maxAngle=baseline.bonding.maxAngle;
 const longestReturn=report=>report.returns?.length?Math.max(...report.returns.map(r=>r.distance)):null;
 const minIsolation=report=>report.isolation?.length?Math.min(...report.isolation.map(r=>r.distance)):null;
 const returnCap=cfg.preserveReturn?longestReturn(baseline):input.noise?.returnLimit;
 const summary=report=>({distance:report.summary.distance,weightedDistance:report.summary.weightedDistance,
   longest:report.bonding.longest,maxAngle:report.bonding.maxAngle,crossings:report.bonding.crossings,returnPeak:longestReturn(report),isolation:minIsolation(report)});
 const initialWire=bondProjection(baseline);
 if(!initialWire)return stop('端口与封装端的平面位置不完整。');
 result.before={...summary(baseline),fillers:perimeter.summary.fillers,bondTotal:initialWire.total};
 if(count>1024||result.locations+rows.length*(count*2+1)>160000)return stop('单轮候选位置超过 16 万个，请增大步长或缩小半径。');
 const widths=[...new Set(input.kit.fillers.map(t=>nm(t.width)))].sort((a,b)=>b-a);
 const gcd=(a,b)=>{while(b){const t=a%b;a=b;b=t}return a};
 const unit=widths.reduce(gcd,0);
 if(!unit)return stop('请提供可用的填充宽度。');
 const sizes=widths.map(t=>t/unit);
 // One shared table, including unreachable lengths. Starting gaps may
 // be zero, so reserve twice the entire displacement window on both ends.
 const maxGap=Math.max(0,...perimeter.gaps.map(g=>nm(g.length)))+2*count*step;
 const end=Math.floor(maxGap/unit);
 if(end>2000000||end*sizes.length>30000000)return stop('不同间隙的精确填充计算过大，未做近似替换。');
 const coins=new Int32Array(end+1).fill(100000000);coins[0]=0;
 for(let i=1;i<=end;i++)for(const w of sizes)if(w<=i&&coins[i-w]+1<coins[i])coins[i]=coins[i-w]+1;
 const price=g=>Number.isInteger(g)&&g>=0&&g%unit===0&&coins[g/unit]<100000000?coins[g/unit]:Infinity;
 const sideList=['W','S','E','N'],bySide=new Map(sideList.map(k=>[k,[]])),pairs=new Map();
 const inner=nm(input.kit.edge)+nm(input.kit.depth),minPitch=a.minPitch*1000,minGap=a.minGap*1000;
 const edgeReserve=inner+minGap,options=['distance','fillers','bond','moves','shift'];
 if(cfg.objective==='fillers')[options[0],options[1]]=[options[1],options[0]];
 function preferable(u,v){
  if(!v)return true;
  if(cfg.objective==='tradeoff'){
   const diff=u.distance-v.distance+cfg.fillCost*(u.fillers-v.fillers);
   if(Math.abs(diff)>eps)return diff<0;
  }
  for(const k of options)if(Math.abs(u[k]-v[k])>eps)return u[k]<v[k];
  return false;
 }
 for(const row of rows){
  const q=pads.get(row.pad),c=cells.get(row.cell),r=ports.get(row.port),m=targets.get(row.module),lead=leads.get(row.pin);
  if(!q||!r||!c||!m||!lead||!bySide.has(q.side)||![q.x,q.y,c.width,m.x,m.y,lead.x,lead.y,row.weight,row.distance].every(Number.isFinite))
   return stop('端口、模块、单元或封装坐标未齐。');
  const v=q.side==='W'||q.side==='E',axis=v?'y':'x',normal=v?'x':'y',span=nm(v?a.dieHeight:a.dieWidth),width=nm(c.width);
  const x=old.get(q.pad);
  const fixed=row.locked||q.locked||r.locked||['power','ground'].includes(r.kind)||['manual','imported'].includes(x?.source);
  const item={row,q,c,r,m,lead,axis,normal,span,width,fixed};
  bySide.get(q.side).push(item);
  if(r.pair){
   if(!pairs.has(r.pair))pairs.set(r.pair,[]);
   pairs.get(r.pair).push(item);
  }
 }
 for(const list of bySide.values())list.sort((l,r)=>l.q[l.axis]-r.q[r.axis]);
 for(const pair of pairs.values()){
  const [a,b]=pair,list=bySide.get(a.q.side);
  if(pair.length!==2||a.q.side!==b.q.side||a.fixed||b.fixed||Math.abs(list.indexOf(a)-list.indexOf(b))!==1)for(const t of pair)t.fixed=true;
 }
 if(retry)Object.assign(result.isolationRetry,isolationLimits([...bySide.values()].flat(),baseline,cfg,count*step/1000,retry.minimum));
 const next=structuredClone(p),newPads=by(next.asic.pads,'pad');
 result.attempted=true;
 for(const [side,list] of bySide){
  if(!list.length)continue;
  const span=list[0].span;
  let previous=null,frontier=null,work=0,locations=0;
  for(const item of list){
   const {row,q,r,m,lead,axis,normal,width,fixed}=item;
   const near=rails.get(paths.get(row.port)?.ground)?.ports.map(n=>assigned.get(n))||[];
   const limit=fixed?0:count,states=[];
   const zones=(p.policy?.zones||[]).filter(z=>z.side===side&&z.kind===(r.kind==='analog'?'digital':'analog'));
   const paired=!!r.pair&&previous?.r.pair===r.pair;
   for(let i=-limit;i<=limit;i++){
    const shift=i*step,center=Math.round(q[axis]*2000)+shift*2,x=center/2000;
    if(retry&&(shift<item.low-1e-7||shift>item.high+1e-7))continue;
    const left=(span+center-width)/2,right=left+width;
    if(!Number.isInteger(left)||left<inner||right>span-inner)continue;
    if(i&&(left<edgeReserve-eps||right>span-edgeReserve+eps))continue;
    const d=Math.abs(x-m[axis])+Math.abs(q[normal]-m[normal]);
    if(d>row.distance+eps)continue;
    const cross=Math.abs(q[normal]-lead[normal]),along=Math.abs(x-lead[axis]);
    const bond=Math.hypot(cross,along),angle=Math.atan2(along,cross)*180/Math.PI;
    if(bond>maxBond+eps||angle>maxAngle+eps)continue;
    if(cfg.preserveBond&&bond>initialWire.lengths.get(row.port)+eps)continue;
    if(i&&zones.some(z=>x>=(z.from??-Infinity)&&x<=(z.to??Infinity)))continue;
    if(i&&returnCap&&!near.some(g=>g&&Math.hypot(g[axis]-x,g[normal]-q[normal])<=returnCap+eps))continue;
    const cost=d*row.weight;
    let best;
    if(!frontier){
     const n=price(left-inner);
     if(Number.isFinite(n))best={distance:cost,fillers:n,bond,moves:Number(i!==0),shift:Math.abs(shift)};
    }else{
     if(result.transitions+work+frontier.length>12000000)return stop('候选组合超过 1200 万次相邻比较，请增大步长。');
     work+=frontier.length;
     let prior=null,pieces=Infinity;
     for(const a of frontier){
      if(center-a.center<2*minPitch-eps||left-a.right<minGap-eps)break;
      if(paired&&a.delta!==shift)continue;
      const n=price(left-a.right);
      if(!Number.isFinite(n))continue;
      const fillers=a.fillers+n;
      // The current location adds identical wire and motion costs to
      // every predecessor. Compare prefixes without allocating a row per edge.
      if(prior){
       const diff=a.distance-prior.distance;
       const trade=diff+(cfg.fillCost??0)*(fillers-pieces);
       if(cfg.objective==='tradeoff'&&Math.abs(trade)>eps){if(trade>0)continue}
       else if(cfg.objective==='fillers'&&fillers!==pieces){if(fillers>pieces)continue}
       else if(Math.abs(diff)>eps){if(diff>0)continue}
       else if(fillers!==pieces){if(fillers>pieces)continue}
       else if(Math.abs(a.bond-prior.bond)>eps){if(a.bond>prior.bond)continue}
       else if(a.moves!==prior.moves){if(a.moves>prior.moves)continue}
       else if(a.shift>=prior.shift)continue;
      }
      prior=a;pieces=fillers;
     }
     if(prior)best={distance:prior.distance+cost,fillers:pieces,bond:prior.bond+bond,moves:prior.moves+Number(i!==0),shift:prior.shift+Math.abs(shift),prev:prior};
    }
    if(best)states.push({...best,delta:shift,center,right,coord:x,dist:d,item});
   }
   if(!states.length)return stop(side+' 边找不到满足间距和精确填充的候选。');
   locations+=states.length;previous=item;frontier=states;
  }
  let best;
  for(const state of frontier){
   const n=price(span-inner-state.right);if(!Number.isFinite(n))continue;
   const item={...state,fillers:state.fillers+n};
   if(preferable(item,best))best=item;
  }
  if(!best)return stop(side+' 边末端无法以真实库宽度填满。');
  result.sides.push({side,locations,transitions:work,fillers:best.fillers,moved:best.moves,weightedDistance:best.distance});
  result.transitions+=work;result.locations+=locations;
  for(let t=best;t;t=t.prev){
   if(!t.delta)continue;
   const {q,axis,row,r}=t.item;
   newPads.get(q.pad)[axis]=t.coord;
   result.changes.push({side,pad:q.pad,port:row.port,pin:row.pin,pair:r.pair||'',axis,from:q[axis],to:t.coord,shift:t.delta/1000,before:row.distance,after:t.dist});
  }
 }
 if(!result.changes.length)return stop('当前步长、移动半径和保留条件下未找到更优位置，保留原方案。');
 return {result,project:next};
}
