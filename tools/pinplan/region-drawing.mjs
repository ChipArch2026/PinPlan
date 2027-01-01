import { regionFootprint } from './region-geometry.mjs';

// Each SVG has a private clip and hatch. The visible inset is the inner
// half of a round-joined stroke, so concave corners keep their true radius.
export function regionDrawing(project,group,row,interactive=false,uid='main'){
 const r=group.find(q=>q.pin===row.pin&&q.wire===row.wire)||row;
 const xml=v=>String(v??'').replace(/[<>&"']/g,s=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[s]));
 const n=v=>Number(v.toFixed(5)),f=v=>Number.isFinite(v)?String(Number(v.toFixed(3))):'—';
 const short=v=>v.length>14?v.slice(0,13)+'…':v,ok=Number.isFinite;
 const key=q=>q.wire||q.pin,tag=String(uid).replace(/[^a-zA-Z0-9_-]/g,'');
 const text=(x,y,s,c='#385c5f',sz=14,anchor='middle',attrs='')=>`<text x="${n(x)}" y="${n(y)}" fill="${c}" text-anchor="${anchor}" dominant-baseline="central" font-size="${sz}" ${attrs}>${xml(s)}</text>`;
 const path=(d,c,w=1.3,attr='')=>`<path d="${d}" fill="none" stroke="${c}" stroke-width="${n(w)}" ${attr}/>`;
 const line=(x,y,a,b,c,w,attr)=>path(`M${n(x)} ${n(y)}L${n(a)} ${n(b)}`,c,w,attr);
 const start=`<svg xmlns="http://www.w3.org/2000/svg" class="landDrawing regionDrawing" viewBox="0 0 560 330" width="100%" height="100%" role="img" aria-label="${xml('封装脚 '+r.pin+' · '+key(r)+' · 轮廓、禁区及焊点')}" font-family="Segoe UI,Microsoft YaHei,sans-serif">`;
 const {outline,keepouts}=regionFootprint(project,r);
 if(!outline?.length)return start+text(280,152,'可用区域待核对','#9c611c',18)+text(280,185,'请补充基准点、区域偏移和外轮廓。')+'</svg>';
 const located=group.filter(q=>ok(q.x)&&ok(q.y));
 let l=Infinity,b=Infinity,h=-Infinity,t=-Infinity;
 function include(x,y,d=0){l=Math.min(l,x-d);h=Math.max(h,x+d);b=Math.min(b,y-d);t=Math.max(t,y+d)}
 for(const [x,y] of outline)include(x,y);
 const extent=q=>q.diameter?q.diameter/2+(q.allowance||0):0;
 for(const q of located)include(q.x,q.y,extent(q));
 const s=Math.min(292/Math.max(1e-10,h-l),268/Math.max(1e-10,t-b));
 const X=x=>n(254+(x-(h+l)/2)*s),Y=y=>n(160-(y-(b+t)/2)*s);
 const d=pts=>'M'+pts.map(([x,y])=>X(x)+' '+Y(y)).join('L')+'Z';
 const border=d(outline),zone='area'+tag,stripe='stripe'+tag;
 const colors={ok:'#087b68',error:'#c03c35',unknown:'#a86d12'};
 const crisp='font-weight="650" paint-order="stroke" stroke="#fff" stroke-width="3" stroke-linejoin="round"';
 const inset=(r.minEdge||0)*2*s;
 let img=`<defs><clipPath id="${zone}"><path d="${border}"/></clipPath><pattern id="${stripe}" patternUnits="userSpaceOnUse" width="7" height="7" patternTransform="rotate(32)"><rect width="7" height="7" fill="#ffe2dd"/><path d="M1 0V7" stroke="#cf5c52" stroke-width="2.2"/></pattern></defs>`;
 img+=`<g clip-path="url(#${zone})"><path d="${border}" fill="${ok(r.minEdge)?'#dcf1e9':'#e8eeed'}"/>`;
 if(inset)for(const edge of [border,...keepouts.map(k=>d(k.points))])img+=path(edge,'#f8e5bb',inset,'stroke-linejoin="round"');
 img+=line(X(l),Y(r.cy),X(h),Y(r.cy),'#8db6ab',1,'stroke-dasharray="4 5"')+
  line(X(r.cx),Y(b),X(r.cx),Y(t),'#8db6ab',1,'stroke-dasharray="4 5"');
 for(const k of keepouts)img+=`<path d="${d(k.points)}" stroke="#ad493c" stroke-width="1.5" fill="url(#${stripe})"><title>${xml(k.id)}</title></path>`;
 img+='</g>'+path(border,'#35665e',1.8,'stroke-linejoin="round"');
 const nearest=keepouts.find(k=>k.id===r.keepoutId)||keepouts[0];
 if(nearest){
  const pt=nearest.points.reduce((a,p)=>a[0]<p[0]?a:p),x=X(pt[0]),y=Y(pt[1]);
  if(x>=92&&x<410&&y>9&&y<304){
   const ly=Math.max(26,Math.min(274,y-15));
   img+=line(x,y,103,ly,'#b34e41')+line(103,ly,24,ly,'#b34e41')+
    text(24,ly-12,short(nearest.id),'#a43831',14,'start',crisp)+text(24,ly+14,'禁入区','#a24e45',12,'start');
  }
 }
 const circle=(q,active)=>{
  const x=X(q.x),y=Y(q.y),rr=(q.diameter||0)*s/2,col=colors[q.status],ink=active&&rr?col:'#fff';
  const attr=interactive?` data-a="landDot" data-id="${xml(key(q))}" tabindex="0" role="button" aria-label="选中 ${xml(key(q))}"`:'';
  return `<g${attr}><title>${xml(key(q)+' · '+(rr?'Ø '+f(q.diameter)+' µm':'直径待定'))}</title>`+
    (rr&&q.allowance>0?`<circle class="tolEnvelope" cx="${x}" cy="${y}" r="${n(extent(q)*s)}" fill="#8061c8" fill-opacity=".19" stroke="#6747a9" stroke-width="2" stroke-dasharray="5 3"/>`:
    active&&rr&&!Object.hasOwn(q,'allowance')?`<circle cx="${x}" cy="${y}" r="${n(rr+4)}" fill="none" stroke="${col}" stroke-opacity=".22" stroke-width="3"/>`:'')+
    (rr?`<circle cx="${x}" cy="${y}" r="${n(rr)}" fill="${ink}" stroke="${col}" stroke-width="2.1"/>`:
      `<circle cx="${x}" cy="${y}" r="9" stroke="#a9701e" fill="#fff5da" stroke-dasharray="3 2"/>`)+
    (rr?line(x-4,y,x+4,y,active?'#fff':col)+line(x,y-4,x,y+4,active?'#fff':col):text(x,y,'?',col,13))+'</g>';
 };
 for(const q of located)if(q!==r)img+=circle(q,false);
 if(located.includes(r))img+=circle(r,true);
 const labels=located.length<=5?[...located]:[r,...located.filter(q=>q!==r).slice(0,4)].filter(q=>ok(q.x)&&ok(q.y));
 labels.sort((a,b)=>b.y-a.y||a.x-b.x);
 let prev=-23;
 for(const [i,q] of labels.entries()){
  const x=X(q.x)+(q.diameter?s*extent(q):10),y=Y(q.y),c=colors[q.status];
  const ly=Math.max(prev+47,Math.min(284-47*(labels.length-1-i),y));prev=ly;
  img+=line(x,y,404,y,c)+line(404,y,422,ly-6,c)+line(422,ly-6,434,ly-6,c);
  img+=text(440,ly-11,short(key(q)),c,15,'start',crisp)+text(440,ly+9,q.diameter?'Ø '+f(q.diameter)+' µm':'直径待定','#536b70',13,'start');
 }
 if(r.edgePoint?.every(ok)&&ok(r.edge)&&r.diameter&&ok(r.x)&&ok(r.y)){
  const [a,e]=r.edgePoint,u=X(a),v=Y(e),x=X(r.x),y=Y(r.y),len=Math.sqrt((x-u)**2+(y-v)**2);
  const c=r.edge< -1e-7||r.margin < -1e-7?'#bf3b34':'#096e61';
  if(len>1e-6){
   const dx=(u-x)/len,dy=(v-y)/len,side=r.edge+extent(r)<0?-1:1;
   const k=x+side*dx*extent(r)*s,j=y+side*dy*extent(r)*s;
   img+=line(u,v,k,j,c,2)+line(u-5*dy,v+5*dx,u+5*dy,v-5*dx,c,2)+line(k-5*dy,j+5*dx,k+5*dy,j-5*dx,c,2);
   const cx=(u+k)/2,cy=(v+j)/2;
   const right=dy<0,tx=cx+(right?20:-20),ty=Math.max(16,Math.min(288,cy+(Math.abs(dy)<.7?-14:dx*(right?22:-22))));
   img+=line(cx,cy,tx,ty,c,1)+text(tx+(right?3:-3),ty,f(r.edge),c,15,right?'start':'end',crisp);
  }
 }
 img+=text(17,312,(r.shape==='polygon'?outline.length+' 点多边形':'矩形')+'  ·  '+f(r.angle)+'°','#4d7174',13,'start')+
  text(540,312,'顶视  ·  +X →  +Y ↑  ·  µm','#5c787b',12,'end');
 return start+img+'</svg>';
}
