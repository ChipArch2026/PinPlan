import { sweepPair } from './spacing-check.mjs';
import { spacingNeighbor } from './spacing-drawing.mjs';

// The upper sketch illustrates lateral motion only. The two lower sections
// share a scale along the separation direction and show the actual bounds.
const ppSweepArt=(()=>{
 const e=s=>String(s??'').replace(/[<>&"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
 const n=v=>Number.isFinite(v)?String(+v.toFixed(4)):'—';
 const short=s=>s.length>16?s.slice(0,15)+'…':s;
 const muted='#526f76',ink='#213f45',teal='#087965',blue='#3974a0',red='#bc4439',amber='#94621b',purple='#7155ac';
 const label=(x,y,t,c=muted,sz=14,anchor='middle',bold=500)=>`<text x="${n(x)}" y="${n(y)}" fill="${c}" font-size="${sz}" text-anchor="${anchor}" font-weight="${bold}">${e(t)}</text>`;
 const path=(d,c,w=1,attr='')=>`<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" ${attr}/>`;
 const fonts='font-family="Segoe UI,Microsoft YaHei,sans-serif"';
 const color=st=>st==='error'?red:st==='ok'?teal:amber;
 function draw(g,pair){
  const title=pair?pair.wireA+' 与 '+pair.wireB+' · 两线横向偏移和净距下界':'线扫待核对';
  let s=`<svg xmlns="http://www.w3.org/2000/svg" class="sweepDrawing" viewBox="0 0 640 256" width="100%" height="100%" role="img" aria-label="${e(title)}" ${fonts}>`;
  if(!pair)return s+label(320,130,'至少需要两根可比较的键合线',muted,17)+'</svg>';
  const items=[pair.wireA,pair.wireB].map((id,i)=>({
   id,sw:g.sweep.rows.find(r=>r.wire===id).maxSweep,d:g.spacing.rows.find(r=>r.wire===id).diameter,c:i?blue:teal
  }));
  const [a,b]=items,h=Math.max(a.sw??0,b.sw??0,1e-12);
  s+=label(16,21,'横向偏移示意 · 非实际轨迹',muted,13,'start')+label(624,21,'最大偏移  /  µm',muted,13,'end');
  for(const [i,t] of items.entries()){
   const y=i?112:43,v=t.sw==null?0:(i?-1:1)*19*t.sw/h;
   const arc=`M54 ${y} Q256 ${n(y+2*v)} 458 ${y}`;
   s+=path(`M54 ${y}H458`,t.c,1.5,'stroke-dasharray="5 4" opacity=".65"');
   if(t.sw!=null){
    s+=path(arc,t.c,6,'stroke-linecap="round"')+path(arc,t.c,12,'opacity=".11"');
    if(Math.abs(v)>8){
     const u=Math.sign(v),q=y+v-4*u;
     s+=path(`M256 ${y}V${n(q)}m-4 ${-5*u}l4 ${5*u} 4 ${-5*u}`,purple,1.8);
    }
   }
   for(const x of [54,458])s+=`<circle cx="${x}" cy="${y}" r="6" fill="white" stroke="${t.c}" stroke-width="3"/>`;
   s+=label(550,y+5,n(t.sw),t.sw==null?amber:t.c,18,'middle',650);
  }
  s+=label(256,82,'两线合计 '+n(pair.totalSweep)+' µm',purple,14,'middle',600);
  s+=path('M14 135H626M320 148V245','#d6e4e3');
  const scale=pair.baseDistance!=null&&a.d!=null&&b.d!=null?
   252/Math.max(pair.baseDistance+(a.d+b.d)/2,a.d,b.d,1e-12):null;
  for(const [i,x] of [160,480].entries()){
   const dist=i?pair.distance:pair.baseDistance,gap=i?pair.gap:pair.baseGap;
   const col=gap==null||pair.required==null?amber:gap+1e-7<pair.required?red:teal;
   s+=label(x,158,i?'计入线扫 · 净距下界':'线扫前 · 最坏净距',muted,14);
   if(scale==null||dist==null||gap==null){s+=label(x,210,'资料待补充',amber,16);continue}
   const extent=dist*scale/2,ra=a.d*scale/2,rb=b.d*scale/2;
   const origin=x-(Math.min(-extent-ra,extent-rb)+Math.max(-extent+ra,extent+rb))/2;
   const cx=origin-extent,cy=origin+extent,start=cx+ra,end=cy-rb;
   for(const [p,r,c] of [[cx,ra,teal],[cy,rb,blue]]){
    s+=`<rect x="${n(p-r)}" y="181" width="${n(r*2)}" height="22" rx="3" fill="${c}" opacity=".83"/>`+
     path(`M${n(p)} 176v32`,ink,1,'stroke-dasharray="3 3"');
   }
   s+=path(`M${n(start)} 176v32M${n(end)} 176v32M${n(start)} 192H${n(end)}`,col,1.55);
   s+=label(x,236,n(gap)+' µm',col,19,'middle',650);
  }
  return s+'</svg>';
 }
 function sheet(p,g){
  const {rows}=g.sweep,width=1340,height=96+Math.ceil(rows.length/2)*350;
  let s=`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" ${fonts}><rect width="100%" height="100%" fill="white"/>`;
  s+=label(24,36,short(p.name)+' · 键合线横向偏移预检',ink,22,'start',650)+label(24,65,'逐线对照最紧邻线，缺值时优先展示同脚线。虚线为示意基准，弧线不代表真实轨迹。两幅局部净距图共用比例。',muted,15,'start');
  for(const [i,r] of rows.entries()){
   const peer=spacingNeighbor(g,r),pair=peer?sweepPair(g,r.wire,peer):null;
   s+=`<g transform="translate(${10+670*(i%2)} ${86+350*Math.floor(i/2)})"><rect width="650" height="336" rx="9" stroke="#dce8e7" fill="#f7fbfa"/>`;
   s+=label(18,28,short(r.wire)+'  /  '+short(peer||'—'),ink,17,'start',650)+label(630,28,{ok:'通过',error:'风险',unknown:'待定'}[r.status],color(r.status),16,'end',650);
   s+=draw(g,pair).replace('width="100%" height="100%"','x="5" y="36" width="640" height="256"');
   s+=label(18,318,'线扫前 '+n(pair?.baseGap)+'     下界 '+n(pair?.gap)+'     要求 '+n(pair?.required)+'     余量 '+n(pair?.margin)+' µm',ink,15,'start')+'</g>';
  }
  return s+'</svg>\n';
 }
 return {draw,sheet};
})();
export function sweepDrawing(g,pair){return ppSweepArt.draw(g,pair)}
export function sweepSheet(project,geometry){return ppSweepArt.sheet(project,geometry)}
