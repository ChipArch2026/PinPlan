import { regionCSV } from './region-input.mjs';
import { regionDrawing } from './region-drawing.mjs';
import { landingCSV } from './landing-input.mjs';

const ppLandingInk=(()=>{
 const xml=v=>String(v??'').replace(/[<>&"']/g,s=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[s]));
 const n=v=>Number((+v).toFixed(4)),finite=Number.isFinite;
 const f=v=>finite(v)?String(n(v)):'—';
 const color={ok:'#087b68',error:'#c54339',unknown:'#b16c13'};
 const short=v=>v.length>13?v.slice(0,12)+'…':v;
 const tx=(x,y,t,ink='#365c60',size=14,anchor='middle',more='')=>`<text x="${n(x)}" y="${n(y)}" fill="${ink}" font-size="${size}" text-anchor="${anchor}" dominant-baseline="central" ${more}>${xml(t)}</text>`;
 const line=(x,y,u,v,c='#789f9c',attr='')=>`<path d="M${n(x)} ${n(y)}L${n(u)} ${n(v)}" fill="none" stroke="${c}" stroke-width="1.25" ${attr}/>`;
 const box=(x,y,w,h,fill,attr='')=>`<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" fill="${fill}" ${attr}/>`;
 function drawing(group,r,interactive=false){
  // Preview data can come from an independent normalized project copy.
  r=group.find(q=>q.pin===r.pin&&q.wire===r.wire)||r;
  const {width:w,height:h,cx,cy,diameter:d,minEdge:e}=r;
  const title='封装脚 '+r.pin+' · '+(r.wire||r.pad)+' · 落点局部顶视图';
  const start=`<svg xmlns="http://www.w3.org/2000/svg" class="landDrawing" viewBox="0 0 560 330" width="100%" height="100%" role="img" aria-label="${xml(title)}" font-family="Segoe UI,Microsoft YaHei,sans-serif"><title>${xml(title)}</title>`;
  if(![w,h,cx,cy].every(finite))return start+tx(280,142,'暂时无法绘制可用区域','#93601c',18)+tx(280,179,'请补充该脚的标称坐标、区域偏移和宽高。')+'</svg>';
  const located=group.filter(q=>finite(q.x)&&finite(q.y));
  const radius=(d||0)/2;
  let left=-w/2,right=w/2,top=h/2,bottom=-h/2;
  for(const q of located){
   left=Math.min(left,q.x-cx-radius);right=Math.max(right,q.x-cx+radius);
   top=Math.max(top,q.y-cy+radius);bottom=Math.min(bottom,q.y-cy-radius);
  }
  const s=Math.min(294/Math.max(1e-10,right-left),237/Math.max(1e-10,top-bottom));
  const X=v=>244+(v-(left+right)/2)*s,Y=v=>175-(v-(top+bottom)/2)*s;
  const x=X(-w/2),y=Y(h/2),ww=w*s,hh=h*s,midX=X(0),midY=Y(0);
  let img=box(x,y,ww,hh,'#e1f2eb','stroke="#297b70" stroke-width="1.7"');
  if(finite(e)){
   img+=box(x,y,ww,hh,'#f7e9ca','stroke="#917747" stroke-width="1.6"');
   if(w>=2*e&&h>=2*e)img+=box(x+e*s,y+e*s,(w-2*e)*s,(h-2*e)*s,'#e0f3eb','stroke="#628e79" stroke-width="1.3" stroke-dasharray="5 4"');
  }
  img+=line(x-9,midY,x+ww+9,midY,'#a5bdb6','stroke-dasharray="4 4"')+line(midX,y-8,midX,y+hh+8,'#a5bdb6','stroke-dasharray="4 4"');
  // Width and height dimensions use the same local scale as the circles.
  const dimY=y-18,dimX=x-17;
  img+=line(x,dimY,x+ww,dimY)+line(x,dimY-5,x,dimY+6)+line(x+ww,dimY-5,x+ww,dimY+6)+tx(midX,dimY-13,f(w)+' µm');
  img+=line(dimX,y,dimX,y+hh)+line(dimX-5,y,dimX+6,y)+line(dimX-5,y+hh,dimX+6,y+hh);
  img+=tx(dimX-14,midY,f(h)+' µm','#365c60',14,'middle',`transform="rotate(-90 ${n(dimX-14)} ${n(midY)})"`);
  const marker=(q,active)=>{
   const u=X(q.x-cx),v=Y(q.y-cy),ink=color[q.status],rr=radius*s;
   const attr=interactive?` data-a="landDot" data-id="${xml(q.wire||q.pin)}" tabindex="0" role="button" aria-label="选中 ${xml(q.wire||q.pin)}"`:'';
   return `<g${attr}><title>${xml((q.wire||q.pin)+' · ('+f(q.x)+', '+f(q.y)+') µm')}</title>`+
    (active&&d?`<circle cx="${n(u)}" cy="${n(v)}" r="${n(rr+4)}" fill="none" stroke="${ink}" stroke-opacity=".3" stroke-width="3"/>`:'')+
    (d?`<circle cx="${n(u)}" cy="${n(v)}" r="${n(rr)}" fill="${active?ink:'#fff'}" stroke="${ink}" stroke-width="2.2"/>`:'')+
    line(u-4,v,u+4,v,active&&d?'#fff':ink)+line(u,v-4,u,v+4,active&&d?'#fff':ink)+'</g>';
  };
  for(const q of located)if(q!==r)img+=marker(q,false);
  if(located.includes(r)){
   const u=X(r.x-cx),v=Y(r.y-cy),ink=color[r.status],rad=radius*s;
   img+=marker(r,true);
   const elbow=Math.min(423,Math.max(402,u+rad+12));
   img+=line(u+rad,v,elbow,v,ink)+line(elbow,v,elbow+9,v-9,ink);
   img+=tx(elbow+14,v-13,short(r.wire||r.pin),ink,15,'start','font-weight="700"');
   img+=tx(elbow+14,v+9,d?'Ø '+f(d)+' µm':'直径待定','#516b70',13,'start');
   if(finite(r.edge)){
    const c=r.edge<(e??0)-1e-7?'#c54339':'#087b68';
    let a=u,b=v,k=u,l=v;
    if(r.edge===r.top){b-=rad;l=y}
    else if(r.edge===r.bottom){b+=rad;l=y+hh}
    else if(r.edge===r.left){a-=rad;k=x}
    else{a+=rad;k=x+ww}
    const vert=a===k,dx=vert?6:0,dy=vert?0:6;
    img+=line(a,b,k,l,c)+line(a-dx,b-dy,a+dx,b+dy,c)+line(k-dx,l-dy,k+dx,l+dy,c);
    const anchor=(vert?u<midX:r.edge===r.left)?'end':'start';
    const px=vert?u+(anchor==='end'?-13:13):(a+k)/2;
    const py=vert?(b+l)/2:b-15;
    img+=tx(px,py,f(r.edge),c,15,vert?anchor:'middle','font-weight="700" paint-order="stroke" stroke="#fff" stroke-width="3"');
   }
   // For a same-lead spacing violation, annotate the two circular
   // extremities along their center line. Do not mix different local scales.
   const other=r.nearest&&located.find(q=>(q.wire||q.pin)===r.nearest);
   if(other&&finite(r.gap)&&(r.gap < -1e-7||r.gapMargin < -1e-7)){
    const du=X(other.x-cx)-u,dv=Y(other.y-cy)-v,len=Math.sqrt(du*du+dv*dv);
    if(len>0){
     const x1=u+du*rad/len,y1=v+dv*rad/len,x2=u+du*(len-rad)/len,y2=v+dv*(len-rad)/len;
     const a=(x1+x2)/2,b=(y1+y2)/2,c=color.error;
     img+=line(x1,y1,x2,y2,c)+line(a,b,a-27,b+13,c)+
      tx(a-31,b+13,'球距 '+f(r.gap),c,14,'end','font-weight="700" paint-order="stroke" stroke="#fff" stroke-width="3"');
    }
   }
  }else img+=tx(244,175,'球心坐标待定','#966215',16);
  img+=tx(20,312,'顶视  ·  +X →   +Y ↑','#70878b',12,'start')+tx(540,312,'单位 µm','#70878b',12,'end');
  return start+img+'</svg>';
 }
 function sheet(p,data){
  const groups=new Map();
  for(const r of data.rows){
   if(!groups.has(r.pin))groups.set(r.pin,[]);
   groups.get(r.pin).push(r);
  }
  const cols=Math.min(3,Math.max(1,groups.size)),width=cols*560,height=86+Math.max(1,Math.ceil(groups.size/cols))*412;
  let svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="Segoe UI,Microsoft YaHei,sans-serif">`+
   box(0,0,width,height,'#fff')+tx(20,24,'PinPlan  ·  '+p.name.slice(0,26)+'  /  封装落点','#143d39',19,'start','font-weight="700"')+
   tx(20,53,'每脚独立缩放，突出显示冲突或最小余量的线。全部数值见逐线检查表。','#647b7e',13,'start');
  let i=0;
  for(const [pin,items] of groups){
   const rank={error:0,unknown:1,ok:2};
   const r=[...items].sort((a,b)=>rank[a.status]-rank[b.status]||(a.margin??Infinity)-(b.margin??Infinity))[0];
   const x=i%cols*560,y=75+Math.floor(i/cols)*412;i++;
   svg+=`<g transform="translate(${x} ${y})">`+box(8,0,544,400,'#f8fbfa','stroke="#d4e5e0" rx="8"')+
    tx(25,26,'脚 '+short(pin)+'   ·   '+short(r.wire||r.pad)+'   /   '+items.length+' 根线',color[r.status],16,'start','font-weight="600"')+
    (p.regions?regionDrawing(p,items,r,false,'sheet'+i):drawing(items,r)).replace('width="100%" height="100%"','x="0" y="40" width="560" height="330"')+
    tx(280,378,'边缘净距 '+f(r.edge)+'   ·   边缘余量 '+f(r.margin)+'   ·   最近球距 '+f(r.gap)+' µm')+'</g>';
  }
  if(!i)svg+=tx(280,180,'无键合线可核对');
  return svg+'</svg>\n';
 }
 return {drawing,sheet};
})();

export function landingDrawing(group,row,interactive=false,p=null,uid='main'){
 return p?.regions?regionDrawing(p,group,row,interactive,uid):ppLandingInk.drawing(group,row,interactive);
}

export function landingArtifacts(p,data){
 const keys=['wire','pad','pin','x','y','cx','cy','width','height','diameter','minEdge','minGap','left','right','bottom','top','edge','margin','gap','nearest','gapRule','gapMargin','worstGapMargin','worstNeighbor','status','codes'];
 const extra={};
 if(p.regions){
  keys.push('shape','angle','diameterSource','outerEdge','keepoutEdge','keepoutId','limiting','edgeX','edgeY');
  for(const name of ['shapes','keepouts','balls'])extra[name+'.csv']=regionCSV(name,p.regions[name]);
 }
 const quote=v=>{
  if(Array.isArray(v))v=v.join('|');
  if(v==null)return '';
  if(Number.isFinite(v))return String(v);
  return '"'+String(v).replaceAll('"','""')+'"';
 };
 return {...extra,'landing.csv':landingCSV(p.landing),'landing-check.csv':[keys.join(','),...data.rows.map(r=>keys.map(k=>quote(k==='edgeX'?r.edgePoint?.[0]:k==='edgeY'?r.edgePoint?.[1]:r[k])).join(','))].join('\r\n')+'\r\n',
 'landing.svg':ppLandingInk.sheet(p,data)};
}
