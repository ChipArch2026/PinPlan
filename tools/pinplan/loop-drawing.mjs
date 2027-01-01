import { loopPair } from './loop-check.mjs';

// Orthographic viewing and nearest-section magnification use the same
// polyline vertices as the solver. No sampled spline or screen-space distance.
const ppLoopArt=(()=>{
 const e=s=>String(s??'').replace(/[<>&"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
 const n=v=>Number.isFinite(v)?String(+v.toFixed(4)):'—';
 const short=s=>s.length>16?s.slice(0,15)+'…':s;
 const muted='#536e73',ink='#213f45',teal='#087965',blue='#3974a0',red='#bf4237',amber='#94621b',purple='#7556b6';
 const label=(x,y,t,c=muted,sz=14,anchor='middle',bold=500)=>`<text x="${n(x)}" y="${n(y)}" fill="${c}" font-size="${sz}" text-anchor="${anchor}" font-weight="${bold}">${e(t)}</text>`;
 const path=(p,c,w=1,attr='')=>`<path d="M${p.map(([x,y])=>n(x)+' '+n(y)).join('L')}" fill="none" stroke="${c}" stroke-width="${n(w)}" stroke-linecap="round" stroke-linejoin="round" ${attr}/>`;
 const dot=(p,c,r=3,edge='white',w=1.5)=>`<circle cx="${n(p[0])}" cy="${n(p[1])}" r="${n(r)}" fill="${c}" stroke="${edge}" stroke-width="${w}"/>`;
 const fonts='font-family="Segoe UI,Microsoft YaHei,sans-serif"';
 const color=st=>st==='error'?red:st==='ok'?teal:amber;
 const sub=(p,q)=>p.map((x,i)=>x-q[i]),mul=(p,k)=>p.map(x=>x*k);
 const unit=p=>mul(p,1/(Math.hypot(...p)||1)),prod=(p,q)=>p.reduce((s,v,i)=>s+v*q[i],0);
 function section(items,pair){
  if(!pair?.pointA||!pair.pointB)return label(320,130,'缺少完整路径，无法定位最近点',amber,16);
  const [a,b]=items,[p,q]=[pair.pointA,pair.pointB],d=pair.distance;
  const col=color(pair.status);
  const x=d>1e-10?unit(sub(q,p)):[1,0,0];
  const tang=sub(a.path[pair.segmentA],a.path[pair.segmentA-1]);
  const perp=u=>sub(u,mul(x,prod(u,x)));
  const y=unit(Math.hypot(...perp(tang))>1e-8?perp(tang):perp(Math.abs(x[2])<.9?[0,0,1]:[0,1,0]));
  const origin=p.map((v,i)=>(v+q[i])/2),scale=372/Math.max(1,d+(a.d+b.d)/2,a.d,b.d);
  const at=v=>[320+prod(sub(v,origin),x)*scale,132-prod(sub(v,origin),y)*scale];
  let s=`<svg x="0" y="32" width="640" height="196" viewBox="0 32 640 196" overflow="hidden">`;
  for(const item of items.slice().reverse()){
   const pts=item.path.map(at);
   if(item.d)s+=path(pts,item.c,item.d*scale,'opacity=".24"');
   s+=path(pts,item.c,2.4,'stroke-dasharray="6 4"');
  }
  const u=at(p),v=at(q);
  s+=path([u,v],col,2.2,'class="loopWitness"')+dot(u,teal,5)+dot(v,blue,5);
  if(pair.gap!=null){
   const l=u[0]+a.d*scale/2,r=v[0]-b.d*scale/2;
   s+=path([[l,113],[l,151]],col,2)+path([[r,113],[r,151]],col,2)+path([[l,132],[r,132]],col,3);
  }
  return s+'</svg>'+label(16,21,'最近点局部放大 · 沿最短连线量取',ink,14,'start',600)+label(624,21,'中心距 '+n(d)+' µm',muted,14,'end')+
   label(320,254,'线身净距 '+n(pair.gap)+' µm',col,18,'middle',650);
 }
 function draw(g,pair,view={},id=pair?.wireA){
  const first=pair?.wireA||id,other=pair?.wireB;
  const title=(first||'')+(other?' 与 '+other:'')+' · 三维线弧与最近点';
  let s=`<svg xmlns="http://www.w3.org/2000/svg" class="loopDrawing" viewBox="0 0 640 270" width="100%" height="100%" role="img" aria-label="${e(title)}" ${fonts}>`;
  const items=[first,other].filter(Boolean).map((wire,i)=>{
   const r=g.loops.rows.find(t=>t.wire===wire);
   return {...r,c:i?blue:teal,d:g.spacing.rows.find(t=>t.wire===wire)?.diameter??0};
  });
  if(view.near)return s+section(items,pair)+'</svg>';
  const all=items.flatMap(t=>t.path||[]);
  if(!all.length)return s+label(320,137,'端点 Z 或中间点待补充',amber,17)+'</svg>';
  const ref=items.find(t=>t.path).path,a=ref[0],b=ref.at(-1);
  const theta=Math.atan2(b[1]-a[1],b[0]-a[0]);
  const rot=theta+(view.yaw??.32),el=view.pitch??.59;
  const u=Math.cos(rot),v=Math.sin(rot),w=Math.sin(el),h=Math.cos(el);
  const raw=([x,y,z])=>[x*u+y*v,(x*v-y*u)*w-z*h,(x*v-y*u)*h+z*w];
  const floor=Math.min(...all.map(p=>p[2])),upper=Math.max(...all.map(p=>p[2]));
  const cs=Math.cos(theta),sn=Math.sin(theta);
  const along=all.map(([x,y])=>x*cs+y*sn),across=all.map(([x,y])=>y*cs-x*sn);
  const length=Math.max(1,Math.max(...along)-Math.min(...along),Math.max(...across)-Math.min(...across),upper-floor);
  const x0=Math.min(...along)-length*.035,x1=Math.max(...along)+length*.035;
  const y0=Math.min(...across)-length*.055,y1=Math.max(...across)+length*.055;
  const base=(i,j)=>{const x=x0+(x1-x0)*i,y=y0+(y1-y0)*j;return [x*cs-y*sn,x*sn+y*cs,floor]};
  const corners=[base(0,0),base(1,0),base(1,1),base(0,1)];
  const bounds=[...all,...corners].map(raw),xs=bounds.map(p=>p[0]),ys=bounds.map(p=>p[1]);
  const lo=Math.min(...xs),hi=Math.max(...xs),bottom=Math.min(...ys),top=Math.max(...ys);
  const scale=Math.min(538/Math.max(hi-lo,.001),213/Math.max(top-bottom,.001));
  const map=p=>{const [x,y,t]=raw(p);return [326+(x-(lo+hi)/2)*scale,136+(y-(bottom+top)/2)*scale,t]};
  const outline=corners.map(map);
  s+=`<polygon points="${outline.map(p=>n(p[0])+','+n(p[1])).join(' ')}" fill="#e1eeec" fill-opacity=".72" stroke="#bfd6d3"/>`;
  for(let i=1;i<12;i++)s+=path([map(base(i/12,0)),map(base(i/12,1))],'#c7ddda',.8);
  for(let i=1;i<4;i++)s+=path([map(base(0,i/4)),map(base(1,i/4))],'#c7ddda',.8);
  const edges=[];
  for(const t of items){
   if(!t.path)continue;
   const projected=t.path.map(map),shadow=t.path.map(([x,y])=>map([x,y,floor]));
   s+=path(shadow,t.c,1.55,'opacity=".45" stroke-dasharray="4 4"');
   projected.forEach((p,i)=>{
    s+=path([p,shadow[i]],'#8da9aa',1,'stroke-dasharray="3 4"');
    if(i)edges.push({c:t.c,p:projected[i-1],q:p,z:p[2]+projected[i-1][2],width:Math.max(2.4,Math.min(11,t.d*scale))});
   });
   if(t===items[0]&&t.height>0&&h>.05){
    const peak=t.path.reduce((m,p)=>m[2]>p[2]?m:p);
    const start=map(peak),end=map([peak[0],peak[1],Math.max(t.dieZ,t.landZ)]);
    const c=t.heightMargin!=null&&t.heightMargin< -1e-7?red:purple;
    s+=path([start,end],c,1.6,'stroke-dasharray="4 3"')+path([[end[0]-5,end[1]],[end[0]+5,end[1]]],c,2);
   }
  }
  for(const t of edges.sort((a,b)=>a.z-b.z)){
   s+=path([t.p,t.q],'white',t.width+1.6)+path([t.p,t.q],t.c,t.width)+path([t.p,t.q],'#ffffff',t.width*.22,'opacity=".35"');
  }
  for(const t of items){
   if(!t.path)continue;
   t.path.forEach((v,i)=>{const terminal=i===0||i===t.path.length-1;s+=dot(map(v),terminal?t.c:'white',terminal?5.8:3.3,terminal?'white':t.c,1.8)});
  }
  if(pair?.pointA&&pair.pointB){
   const p=map(pair.pointA),q=map(pair.pointB),c=color(pair.status);
   s+=path([p,q],c,2.5,'class="loopWitness"')+dot(p,'white',4.4,c,2.4)+dot(q,'white',4.4,c,2.4);
  }
  const axes=[[[1,0,0],'X','#ba5a40'],[[0,1,0],'Y','#168572'],[[0,0,1],'Z','#4c70a1']];
  for(const [dir,txt,col] of axes){
   const [dx,dy]=raw(dir);
   if(Math.hypot(dx,dy)<.12)continue;
   s+=path([[42,232],[42+dx*24,232+dy*24]],col,1.7)+label(42+dx*34,236+dy*34,txt,col,12,'middle',650);
  }
  s+=label(14,20,view.pitch===Math.PI/2?'俯视 · 正交投影':view.pitch===0?'侧视 · 正交投影':'三维线弧 · 正交投影',muted,13,'start');
  s+=label(626,20,items.some(t=>!t.path)?'部分路径待补充':'弧高 '+n(items[0].height)+' µm',items.some(t=>!t.path)?amber:items[0].heightMargin< -1e-7?red:ink,14,'end',600);
  s+=label(626,259,'净距 '+n(pair?.gap)+' µm',color(pair?.status),14,'end',600);
  return s+'</svg>';
 }
 function sheet(p,g){
  const {rows}=g.loops,width=1340,height=96+Math.ceil(rows.length/2)*372;
  let s=`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" ${fonts}><rect width="100%" height="100%" fill="white"/>`;
  s+=label(24,36,short(p.name)+' · 三维线弧与最近点',ink,22,'start',650)+label(24,65,'逐线显示最紧邻线。绿色为当前线，蓝色为对照线，圆环标示最近点。按输入的折线中心线计算，未叠加端点公差和线扫。',muted,15,'start');
  for(const [i,r] of rows.entries()){
   const peer=loopNeighbor(g,r),pair=peer?loopPair(g,r.wire,peer):null;
   s+=`<g transform="translate(${10+670*(i%2)} ${86+372*Math.floor(i/2)})"><rect width="650" height="358" rx="9" stroke="#dce8e7" fill="#f7fbfa"/>`;
   s+=label(18,28,short(r.wire)+'  /  '+short(peer||'—'),ink,17,'start',650)+label(630,28,{ok:'通过',error:'冲突',unknown:'待定'}[r.status],color(r.status),16,'end',650);
   s+=draw(g,pair,{},r.wire).replace('width="100%" height="100%"','x="5" y="38" width="640" height="270"');
   s+=label(18,337,'线长 '+n(r.length)+'     弧高余量 '+n(r.heightMargin)+'     净距要求 '+n(pair?.required)+'     净距余量 '+n(pair?.margin)+' µm',ink,14,'start')+'</g>';
  }
  return s+'</svg>\n';
 }
 return {draw,sheet};
})();
export function loopNeighbor(g,r){
 const rows=g.loops.rows;
 return r.peer||r.nearest||rows.find(t=>t.wire!==r.wire&&t.pin===r.pin)?.wire||rows.find(t=>t.wire!==r.wire)?.wire||'';
}
export function loopDrawing(g,pair,view,id){return ppLoopArt.draw(g,pair,view,id)}
export function loopSheet(project,geometry){return ppLoopArt.sheet(project,geometry)}
