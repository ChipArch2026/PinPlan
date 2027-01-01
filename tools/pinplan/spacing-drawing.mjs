import { spacingPair } from './spacing-check.mjs';

// The plan view is rotated, never stretched across the wire. The lower
// detail uses its own linear scale along the shortest separation direction.
const ppSpacingArt=(()=>{
 const e=s=>String(s??'').replace(/[<>&"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
 const n=v=>Number.isFinite(v)?String(+v.toFixed(4)):'—',short=s=>s.length>16?s.slice(0,15)+'…':s;
 const muted='#557076',ink='#24464b',teal='#087965',blue='#3974a0',red='#bf4136',gray='#9a681e';
 const color=s=>s==='error'?red:s==='ok'?teal:gray;
 const label=(x,y,t,c=muted,sz=14,anchor='middle',bold=500)=>`<text x="${n(x)}" y="${n(y)}" fill="${c}" font-size="${sz}" text-anchor="${anchor}" font-weight="${bold}">${e(t)}</text>`;
 const line=(x,y,u,v,c,width=1,extra='')=>`<path d="M${n(x)} ${n(y)}L${n(u)} ${n(v)}" fill="none" stroke="${c}" stroke-width="${n(width)}" ${extra}/>`;
 const disk=(x,y,r,c)=>`<circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" fill="${c}"/>`;
 const fonts='font-family="Segoe UI,Microsoft YaHei,sans-serif"';
 function draw(g,pair){
  const one=pair?.wireA,two=pair?.wireB;
  const title=pair?one+' 与 '+two+' · 线身投影及外缘净距':'线对待核对';
  let s=`<svg xmlns="http://www.w3.org/2000/svg" class="spacingDrawing" viewBox="0 0 640 256" width="100%" height="100%" role="img" aria-label="${e(title)}" ${fonts}>`;
  if(!pair)return s+label(320,130,'至少需要两根可比较的键合线',muted,17)+'</svg>';
  const items=[one,two].map((id,i)=>{
   const get=rows=>rows.find(r=>r.wire===id);
   return {w:get(g.wires),r:get(g.spacing.rows),p:get(g.projection.rows),c:i?blue:teal};
  });
  const a=items[0].w;
  s+=label(16,22,'旋转顶视图 · 等比例',muted,13,'start')+label(624,22,'裸片端 → 封装端',muted,13,'end');
  if(items.every(({w})=>[w.x1,w.y1,w.x2,w.y2].every(Number.isFinite))){
   const L=Math.hypot(a.x2-a.x1,a.y2-a.y1),u=L?(a.x2-a.x1)/L:1,v=L?(a.y2-a.y1)/L:0;
   let left=Infinity,right=-Infinity,bottom=-Infinity,top=Infinity;
   for(const item of items){
    const {w,r,p}=item;
    item.points=[[w.x1,w.y1,p.diePosition],[w.x2,w.y2,p.landPosition]].map(([x,y,d])=>{
     const h=x-a.x1,k=y-a.y1,X=h*u+k*v,Y=h*v-k*u,R=(r.diameter??0)/2+(d??0);
     left=Math.min(left,X-R);right=Math.max(right,X+R);top=Math.min(top,Y-R);bottom=Math.max(bottom,Y+R);
     return {X,Y,R};
    });
   }
   const scale=Math.min(500/Math.max(1e-8,right-left),98/Math.max(1e-8,bottom-top));
   for(const {points,r,p,c} of items){
    const [f,t]=points.map(o=>({x:320+scale*(o.X-(left+right)/2),y:84+scale*(o.Y-(top+bottom)/2),r:o.R*scale}));
    const dx=t.x-f.x,dy=t.y-f.y,d=Math.hypot(dx,dy);
    if([r.diameter,p.diePosition,p.landPosition].every(Number.isFinite)){
     s+=`<g class="spacingHull" opacity=".29">${disk(f.x,f.y,f.r,c)}${disk(t.x,t.y,t.r,c)}`;
     if(d>Math.abs(f.r-t.r)){
      const h=(f.r-t.r)/d,k=Math.sqrt(Math.max(0,1-h*h));
      const pt=(o,sign)=>n(o.x+o.r*(h*dx-sign*k*dy)/d)+','+n(o.y+o.r*(h*dy+sign*k*dx)/d);
      s+=`<polygon points="${pt(f,1)} ${pt(t,1)} ${pt(t,-1)} ${pt(f,-1)}" fill="${c}"/>`;
     }
     s+='</g>';
    }
    if(r.diameter!=null)s+=line(f.x,f.y,t.x,t.y,c,Math.max(.5,r.diameter*scale),'stroke-linecap="round" opacity=".8"');
    s+=line(f.x,f.y,t.x,t.y,r.diameter?'#fff':c,1.3,'stroke-dasharray="6 4"')+disk(f.x,f.y,2.4,c)+disk(t.x,t.y,2.4,c);
   }
  }else s+=label(320,86,'投影坐标待补充',gray,16);
  s+=line(14,141,626,141,'#d9e7e5')+label(16,162,'最坏净距 · 局部放大',muted,13,'start')+
   label(624,162,'单位 µm',muted,13,'end');
  const [r,t]=items.map(x=>x.r);
  const name=v=>short(v.wire)+'   Ø '+n(v.diameter);
  if(pair.gap==null){
   s+=label(145,207,name(r),teal,16,'middle',650)+label(495,207,name(t),blue,16,'middle',650)+label(320,207,'资料待补充',gray,14);
  }else{
   const total=pair.distance+(r.diameter+t.diameter)/2,scale=432/Math.max(total,r.diameter,t.diameter,1e-12);
   const cx=320-pair.distance*scale/2,cy=320+pair.distance*scale/2;
   const band=(x,w,c)=>`<rect x="${n(x-w/2)}" y="192" width="${n(w)}" height="23" rx="3" fill="${c}" fill-opacity=".85"/>`+
    line(x,188,x,220,ink,1,'stroke-dasharray="3 3"');
   const start=cx+r.diameter*scale/2,end=cy-t.diameter*scale/2,col=color(pair.status);
   s+=band(cx,r.diameter*scale,teal)+band(cy,t.diameter*scale,blue);
   s+=line(start,186,start,220,col,1.4)+line(end,186,end,220,col,1.4)+line(start,203,end,203,col,1.5);
   const mid=(start+end)/2;
   s+=label(mid,184,n(pair.gap),col,16,'middle',700);
   s+=label(16,241,name(r),teal,15,'start',650)+label(624,241,name(t),blue,15,'end',650);
   if(pair.gap<0)s+=label(320,241,'投影重叠',red,14,'middle',650);
  }
  return s+'</svg>';
 }
 function sheet(p,g){
  const {rows}=g.spacing,width=1340,height=96+Math.ceil(rows.length/2)*350;
  let s=`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" ${fonts}><rect width="100%" height="100%" fill="white"/>`;
  s+=label(24,36,short(p.name)+' · 键合线间净距',ink,22,'start',650)+label(24,65,'逐线显示最紧邻线。缺值时优先展示同脚线。上图为线身及位移包络，下图按线径与最坏中心距独立缩放。',muted,15,'start');
  for(const [i,r] of rows.entries()){
   const peer=spacingNeighbor(g,r),pair=peer?spacingPair(g,r.wire,peer):null;
   const text=short(r.wire)+'  /  '+short(peer||'—');
   s+=`<g transform="translate(${10+670*(i%2)} ${86+350*Math.floor(i/2)})"><rect width="650" height="336" rx="9" stroke="#dce8e7" fill="#f7fbfa"/>`;
   s+=label(18,28,text,ink,17,'start',650)+label(630,28,{ok:'通过',error:'冲突',unknown:'待定'}[r.status],color(r.status),16,'end',650);
   s+=draw(g,pair).replace('width="100%" height="100%"','x="5" y="36" width="640" height="256"');
   s+=label(18,318,'标称 '+n(pair?.nominalGap)+'     最坏 '+n(pair?.gap)+'     要求 '+n(pair?.required)+'     余量 '+n(pair?.margin)+' µm',ink,15,'start')+'</g>';
  }
  return s+'</svg>\n';
 }
 return {draw,sheet};
})();
export function spacingNeighbor(g,r){
 const rows=g.spacing.rows;
 return r.peer||r.nearest||rows.find(t=>t.wire!==r.wire&&t.pin===r.pin)?.wire||rows.find(t=>t.wire!==r.wire)?.wire||'';
}
export function spacingDrawing(g,pair){return ppSpacingArt.draw(g,pair)}
export function spacingSheet(project,geometry){return ppSpacingArt.sheet(project,geometry)}
