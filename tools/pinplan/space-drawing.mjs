import { spaceDetail } from './space-check.mjs';
import { prismFootprint } from './prism-check.mjs';

// Each view uses the same witness from the 3-D solver. Projected overlaps
// in the side/top view never determine clearance.
const ppSpaceArt=(()=>{
 const ok='#057862',blue='#356f99',slate='#516e76',ink='#15363e',orange='#af6212',red='#c3392e';
 const color=d=>d.status==='error'?red:d.status==='ok'?ok:orange;
 const enc=s=>String(s??'').replace(/[<>&"']/g,x=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&apos;'}[x]));
 const short=s=>{const t=Array.from(s||'');return t.length>15?t.slice(0,14).join('')+'…':s};
 const n=v=>Number.isFinite(v)?String(+v.toFixed(4)):'—';
 const fonts='font-family="Segoe UI,Microsoft YaHei,sans-serif"';
 const text=(x,y,t,c=ink,sz=14,a='start',w=500)=>`<text x="${x}" y="${y}" fill="${c}" font-size="${sz}" text-anchor="${a}" font-weight="${w}">${enc(t)}</text>`;
 const xy=p=>p.map(x=>+x.toFixed(3)).join(',');
 const line=(pts,c,w=1.5,dash='')=>`<polyline points="${pts.map(xy).join(' ')}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" ${dash?'stroke-dasharray="'+dash+'"':''}/>`;
 const rect=(x,y,w,h,fill,c='none')=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" stroke="${c}"/>`;
 const dot=([x,y],r,c,stroke='white')=>`<circle cx="${x}" cy="${y}" r="${r}" fill="${c}" stroke="${stroke}" stroke-width="1.7"/>`;
 const corners=r=>[[r.xMin,r.yMin],[r.xMin,r.yMax],[r.xMax,r.yMax],[r.xMax,r.yMin]];
 const known=a=>a.every(Number.isFinite);
 const symbol={cavity:'腔体',lid:'盖板',keepout:'禁入区',rotated:'旋转盒',prism:'棱柱'};
 const extended=t=>t.kind==='rotated'||t.kind==='prism';
 const solid=t=>extended(t)||t.kind==='keepout';
 const outline=t=>extended(t)?prismFootprint(t):known(corners(t).flat())?corners(t):null;
 const polygon=(q,c,w=1.5,stroke=orange)=>`<polygon points="${q.map(xy).join(' ')}" fill="${c}" stroke="${stroke}" stroke-width="${w}" stroke-linejoin="round"/>`;
 function feature(d){
  if(d.face?.startsWith('side:'))return '第 '+d.face.slice(5)+' 边';
  return {zMin:'底面',zMax:'顶面',inside:'实体内',box:'盒体'}[d.face]||'位置待定';
 }
 // A local orthographic view draws the actual polygon, including re-entrant
 // corners. Nearest coordinates are measured in XYZ, never on this projection.
 function local(t,d,r,path,flat,orbit={}){
  const poly=outline(t);
  if(!poly)return text(320,125,t.kind==='prism'?'待补充多边形轮廓':'待补充旋转角度和矩形范围',orange,17,'middle',600)+
   text(320,153,'点“编辑'+symbol[t.kind]+'”补齐坐标，或从结构表导入',slate,14,'middle');
  if(!flat&&!known([t.zMin,t.zMax]))return text(320,136,'待补齐上下表面 Z，仍可查看 XY 轮廓',orange,16,'middle');
  const yaw=flat?0:orbit.yaw??-.42,tilt=flat?Math.PI/2:orbit.tilt??.56;
  const co=Math.cos(yaw),si=Math.sin(yaw),st=Math.sin(tilt),ct=flat?0:Math.cos(tilt);
  const mid=flat?0:(t.zMin+t.zMax)/2;
  const raw=([x,y,z=mid])=>[x*co+y*si,(x*si-y*co)*st-(z-mid)*ct];
  const base=poly.map(([x,y])=>[x,y,flat?0:t.zMin]),cap=poly.map(([x,y])=>[x,y,flat?0:t.zMax]);
  const frames=orbit.reach;
  // A fixed camera frame prevents apparent motion from tracking the part.
  const ends=frames?.solids?.flatMap(t=>outline(t).flatMap(([x,y])=>[[x,y,flat?0:t.zMin],[x,y,flat?0:t.zMax]]));
  const pts=(ends||base.concat(cap)).map(raw),rad=r?.diameter/2||0;
  for(const point of frames?.points||[d?.point,orbit.otherPoint])if(point){
   const [u,v]=raw(point);pts.push([u-rad,v-rad],[u+rad,v+rad]);
  }
  const axes=[0,1].map(k=>pts.map(q=>q[k]));
  const [x0,y0]=axes.map(a=>Math.min(...a)),[x1,y1]=axes.map(a=>Math.max(...a));
  const k=Math.min(405/Math.max(.00001,x1-x0),(flat?161:181)/Math.max(.00001,y1-y0));
  const map=p=>{const [u,v]=raw(p);return [320+k*(u-(x1+x0)/2),134+k*(v-(y1+y0)/2)]};
  const bottom=base.map(map),top=cap.map(map),m=poly.length;
  const hit=d?.face?.startsWith('side:')?Number(d.face.slice(5))-1:-1;
  let s='';
  if(frames){
   const original=frames.solids[0],before=outline(original);
   for(const z of flat?[0]:[original.zMin,original.zMax]){
    const q=before.map(([x,y])=>map([x,y,z]));
    s+=line([...q,q[0]],'#667f8b',1.8,'5 4');
   }
   if(frames.path)s+=line(frames.path.map(map),'#4d8690',1.5,'5 5');
  }
  if(!flat){
   s+=polygon(bottom,'#ffe7c450',1.4,'#c68639');
   const walls=bottom.map((q,i)=>{
    const j=(i+1)%m;
    return {i,p:[q,bottom[j],top[j],top[i]],depth:q[1]+bottom[j][1]};
   }).sort((a,b)=>a.depth-b.depth);
   for(const wall of walls){
    s+=polygon(wall.p,wall.i===hit?'#f7ab4e9e':'#f6c88540',1.15,'#c89555');
   }
  }
  s+=polygon(top,flat?'#ffe3bacc':'#ffe6b7b0',1.7,'#b86e1e');
  if(hit>=0&&hit<m){
   const j=(hit+1)%m;
   s+=line([bottom[hit],bottom[j]],'#a9560c',3.3);
   if(!flat)s+=line([top[hit],top[j]],'#ad661f',2.2);
  }
  if(path&&d.point){
   const route=path.map(map);
   if(rad>0)s+=line(route,'#09836a39',2*rad*k);
   s+=line(route,'#097c68',2.4);
   const p=map(d.point),b=map(d.boundary),c=color(d);
   s+=line([p,b],'#ffffff',4.4)+line([p,b],c,2.1,'4 3')+dot(b,4.7,orange)+dot(p,5.1,c);
  }
  if(flat&&m<=16){
   const placed=[];
   for(const [i,p] of top.entries()){
    const a=top[(i+m-1)%m],b=top[(i+1)%m];
    const v=[p[0]-a[0],p[1]-a[1]],w=[p[0]-b[0],p[1]-b[1]];
    const u=v.map((z,j)=>z/(Math.hypot(...v)||1)+w[j]/(Math.hypot(...w)||1)),l=Math.hypot(...u)||1;
    const loc=[p[0]+u[0]*16/l,p[1]+u[1]*16/l];
    s+=dot(p,3.8,orange);
    if(!placed.some(q=>Math.hypot(q[0]-loc[0],q[1]-loc[1])<21)&&(!d?.point||Math.hypot(loc[0]-map(d.point)[0],loc[1]-map(d.point)[1])>15)){
     s+=dot(loc,10,'#fffaf1','#edca99')+text(loc[0],loc[1]+4,i+1,'#945014',12,'middle',700);placed.push(loc);
    }
   }
  }
  const origin=[52,210];
  for(const [v,caption,c] of [[[1,0,0],'X','#ae4f3d'],[[0,1,0],'Y',ok],[[0,0,1],'Z',blue]]){
   const x=v[0]*co+v[1]*si,y=(v[0]*si-v[1]*co)*st-v[2]*ct;
   if(Math.hypot(x,y)<.16)continue;
   s+=line([origin,[52+25*x,210+25*y]],c,1.8)+text(52+36*x,214+36*y,caption,c,12,'middle',650);
  }
  if(frames){
   const [dx,dy]=frames.shift,norm=Math.hypot(dx,dy);
   if(norm>1e-10){
    // Top-view compass is independent of the freely rotatable camera.
    const u=dx/norm,v=-dy/norm,cx=574,cy=114;
    const px=cx+24*u,py=cy+24*v;
    s+=dot([cx,cy],35,'#fffffff2','#d5e0df')+line([[cx-27,cy],[cx+27,cy]],'#cedbd9',1)+line([[cx,cy-27],[cx,cy+27]],'#cedbd9',1);
    s+=line([[cx,cy],[px,py]],orange,2.6)+line([[px-8*u+5*v,py-8*v-5*u],[px,py],[px-8*u-5*v,py-8*v+5*u]],orange,2.3)+dot([cx,cy],3,orange);
    s+=text(cx,72,'+Y',slate,12,'middle')+text(620,cy+4,'+X',slate,12,'middle')+text(cx,169,'位移方向',slate,13,'middle');
   }
  }
  const prefix=t.kind==='rotated'?(t.angle<0?'顺时针 ':'逆时针 ')+n(Math.abs(t.angle))+'°':m+' 个顶点';
  return '<svg x="0" y="30" width="640" height="209" viewBox="0 30 640 209" overflow="hidden">'+s+'</svg>'+
   text(16,258,prefix+(d?'  ·  '+feature(d):''),slate,14);
 }
 function plan(t){
  return `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" viewBox="0 0 640 270" ${fonts}>`+
   local(t,null,null,null,true)+text(16,21,'XY 轮廓 · 顶点顺序',slate,14)+
   text(624,258,'Z  '+n(t.zMin)+' 至 '+n(t.zMax)+' µm',ink,14,'end')+'</svg>';
 }
 function detail(g,r){
  const first=g.space.details.find(d=>d.wire===r.wire&&d.status===r.status);
  const id=(r.status==='unknown'||r.status==='error'&&!(r.margin< -1e-7))?
   first?.id||g.space.rules.find(t=>spaceDetail(g,r.wire,t.id)?.status===r.status)?.id:null;
  return spaceDetail(g,r.wire,id||r.peer||r.nearest||g.space.rules[0].id);
 }
 function near(d,r){
  const radius=r.diameter/2;
  if(!d.point||!Number.isFinite(d.distance)||!(radius>0))return text(320,135,'待补齐结构尺寸、路径和线径',orange,17,'middle');
  if(solid(d)&&d.distance===0)
   return rect(80,54,480,156,'#ffecda',orange)+dot([320,123],39,'#97d1bf',ok)+dot([320,123],4,ok)+text(320,188,'中心线接触或进入实体，中心距为 0',red,16,'middle',650);
  const low=Math.min(-radius,d.distance),high=Math.max(radius,d.distance);
  const scale=Math.min(75/radius,390/(high-low)),cx=320-(high+low)*scale/2;
  const edge=cx+radius*scale,wall=cx+d.distance*scale,tone=color(d);
  return rect(wall,49,605-wall,160,solid(d)?'#f9e9d8':'#d7e6ee')+line([[wall,48],[wall,210]],solid(d)?orange:blue,2.4)+
   dot([cx,129],radius*scale,'#69b69c66',ok)+dot([cx,129],4,ok)+
   line([[cx,129],[wall,129]],slate,1.3,'4 4')+dot([wall,129],4,solid(d)?orange:blue)+
   line([[edge,129],[edge,218],[wall,218],[wall,129]],tone,1.5)+
   line([[edge,211],[edge,225]],tone,2)+line([[wall,211],[wall,225]],tone,2)+
   text(cx,42,'线身半径 '+n(radius),ok,13,'middle',600)+text(wall+9,69,'边界',solid(d)?orange:blue,13)+
   text(320,245,'外缘净空 '+n(d.gap)+' µm',tone,16,'middle',650);
 }
 function top(g,r,d,path){
  const shapes=g.space.rules.filter(t=>t.kind!=='lid'&&outline(t)),points=shapes.flatMap(outline);
  for(const a of g.loops.rows)if(a.path)points.push(...a.path);
  if(!points.length)return text(320,132,'待补齐平面坐标',orange,16,'middle');
  let x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity;
  for(const [x,y] of points){x0=Math.min(x,x0);x1=Math.max(x,x1);y0=Math.min(y,y0);y1=Math.max(y,y1)}
  const k=Math.min(456/Math.max(1,x1-x0),204/Math.max(1,y1-y0));
  const map=([x,y])=>[320+k*(x-(x0+x1)/2),135-k*(y-(y0+y1)/2)];
  let s='';
  for(const t of shapes){
   const q=outline(t).map(map);
   if(t.kind==='cavity')s+=line([...q,q[0]],blue,1.8);
   else s+=polygon(q,'#f6c587',t.id===d.id?2:1,orange);
  }
  for(const a of g.loops.rows)if(a.path&&a.wire!==r.wire)s+=line(a.path.map(map),'#a2bbb9',1.8);
  if(path)s+=line(path.map(map),ok,3.8);
  if(d.point)s+=dot(map(d.point),5,color(d))+line([map(d.point),map(d.boundary)],color(d),2);
  return s+text(16,246,'X →    Y ↑',slate,13);
 }
 function side(g,r,d,path){
  if(!path)return text(320,133,'待补齐线弧路径',orange,16,'middle');
  const a=path[0],b=path.at(-1),dx=b[0]-a[0],dy=b[1]-a[1],l=Math.hypot(dx,dy);
  const along=([x,y])=>l?((x-a[0])*dx+(y-a[1])*dy)/l:x-a[0];
  const cavity=g.space.rules.find(t=>t.kind==='cavity'),lid=g.space.rules.find(t=>t.kind==='lid');
  const box=solid(d)?g.space.rules.find(t=>t.id===d.id):null;
  const xx=path.map(along),zz=path.map(p=>p[2]);
  if(d.boundary){xx.push(along(d.boundary));zz.push(d.boundary[2])}
  const bounds=box&&outline(box)&&known([box.zMin,box.zMax])?outline(box).map(along):null;
  if(bounds){xx.push(...bounds);zz.push(box.zMin,box.zMax)}
  for(const v of [cavity.zMin,lid.zMax])if(v!=null)zz.push(v);
  const x0=Math.min(...xx),x1=Math.max(...xx),z0=Math.min(...zz),z1=Math.max(...zz);
  const k=Math.min(536/Math.max(1,x1-x0),181/Math.max(1,z1-z0));
  const x=v=>320+(v-(x1+x0)/2)*k,y=v=>135-(v-(z0+z1)/2)*k;
  const map=p=>[x(along(p)),y(p[2])];
  let s='';
  for(const [v,title,sign] of [[lid.zMax,'盖板',-1],[cavity.zMin,'腔底',1]]){
   if(v==null)continue;
   const h=y(v);
   s+=rect(22,h+(sign===1?0:-9),596,9,'#d7e6ee')+line([[22,h],[618,h]],blue,1.4);
   s+=text(26,h+(sign===1?-7:20),title+' Z '+n(v),blue,13);
  }
  if(bounds){
   const left=x(Math.min(...bounds)),right=x(Math.max(...bounds)),h=y(box.zMax);
   s+=rect(left,h,right-left,y(box.zMin)-h,'#f8cb8fc9',orange);
   const rev=right>470;
   s+=text(rev?left-8:right+8,h+13,short(box.id),orange,13,rev?'end':'start',650);
  }
  const route=path.map(map);
  if(r.diameter)s+=line(route,'#2d927e55',Math.min(148,r.diameter*k));
  s+=line(route,ok,2.4)+route.map(p=>dot(p,3.7,ok)).join('');
  for(const [i,t] of [[0,'裸片端'],[route.length-1,'封装端']]){
   const [u,v]=route[i];s+=text(u,Math.min(243,v+22),t,ok,13,'middle',600);
  }
  if(d.point){
   const p=map(d.point),q=map(d.boundary),c=color(d);
   s+=line([p,q],c,2)+dot(q,3,c)+dot(p,7,'none',c)+dot(p,2.7,c);
   if(d.kind==='cavity'&&d.face!=='zMin')s+=line([[q[0],y(z0)],[q[0],y(z1)]],blue,1.5,'5 4');
  }
  return s;
 }
 function draw(g,d,view='side',orbit={}){
  const t=g.space.rules.find(x=>x.id===d.id);
  const r=g.space.rows.find(v=>v.wire===d.wire),path=g.loops.rows.find(v=>v.wire===d.wire).path;
  const head=orbit.reach?'偏移后轮廓 · 虚线为标称位置':view==='solid'?'三维局部 · 透明显示':view==='plan'?'轮廓放大 · XY':view==='top'?'俯视总图 · XY':view==='near'?'局部净空 · 沿最短连线':'沿线侧视 · 正交投影';
  let s=`<svg xmlns="http://www.w3.org/2000/svg" class="spaceDrawing" role="img" aria-label="${enc(r.wire+' · '+d.id+' · '+head)}" viewBox="0 0 640 270" width="100%" height="100%" ${fonts}>`;
  s+=text(16,21,head,slate,14)+text(624,21,symbol[d.kind]+' · '+short(d.id),ink,14,'end',650);
  s+=view==='solid'||view==='plan'?local(t,d,r,path,view==='plan',orbit):view==='near'?near(d,r):view==='top'?top(g,r,d,path):side(g,r,d,path);
  if(view!=='near')s+=text(622,258,d.gap==null?'净空待核对':'净空 '+n(d.gap)+' µm',color(d),15,'end',650);
  return s+'</svg>';
 }
 function sheet(g){
  const {rows}=g.space;
  let s=`<svg xmlns="http://www.w3.org/2000/svg" width="1340" height="${90+Math.ceil(rows.length/2)*365}" ${fonts}><rect width="100%" height="100%" fill="white"/>`;
  s+=text(22,35,'封装结构净空 · 逐线检查',ink,22,'start',650)+text(22,63,'标称折线与最大线径，单位 µm。优先显示未核对项或余量最紧的结构。按三维距离判定，图中投影交叠不代表碰撞。',slate,15);
  for(const [i,r] of rows.entries()){
   const d=detail(g,r);
   s+=`<g transform="translate(${10+670*(i%2)} ${86+365*Math.floor(i/2)})"><rect width="650" height="350" rx="8" fill="#f7fbfa" stroke="#dbe7e5"/>`;
   s+=text(18,27,short(r.wire)+' / '+short(d.id),ink,17,'start',650)+text(630,27,{ok:'通过',unknown:'待定',error:'冲突'}[r.status],color(r),16,'end',650);
   s+=draw(g,d,extended(d)?'solid':'side').replace('width="100%" height="100%"','x="5" y="34" width="640" height="270"');
   s+=text(18,328,'最大线径 '+n(r.diameter)+'     净空要求 '+n(d.required)+'     余量 '+n(d.margin)+' µm',ink,14)+'</g>';
  }
  return s+'</svg>\n';
 }
 return {draw,detail,sheet,plan};
})();
export function spaceSVG(geometry){return ppSpaceArt.sheet(geometry)}
export function spaceDrawing(g,d,view,orbit){return ppSpaceArt.draw(g,d,view,orbit)}
export function spacePlan(t){return ppSpaceArt.plan(t)}
export function spaceCritical(g,row){return ppSpaceArt.detail(g,row)}
