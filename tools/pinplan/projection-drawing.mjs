// Orthographic top view in physical coordinates. The two disks and the
// quadrilateral between their external tangents form the swept segment.
const ppProjectionInk=(()=>{
 const e=s=>String(s??'').replace(/[<>&"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
 const num=(v,n=3)=>Number.isFinite(v)?String(+v.toFixed(n)):'—';
 const clip=s=>s.length>17?s.slice(0,16)+'…':s;
 const ink='#294b50',muted='#547077',teal='#087965',purple='#7255b2',red='#c34234';
 const status={ok:'通过',error:'冲突',unknown:'待定'};
 const color=s=>s==='error'?red:s==='ok'?teal:'#94630f';
 const label=(x,y,t,c=ink,sz=14,anchor='middle',bold=500)=>`<text x="${num(x)}" y="${num(y)}" fill="${c}" font-size="${sz}" text-anchor="${anchor}" font-weight="${bold}">${e(t)}</text>`;
 const circle=(x,y,r,c,extra='')=>`<circle cx="${num(x)}" cy="${num(y)}" r="${num(r)}" fill="${c}" ${extra}/>`;
 const line=(u,v,x,y,c,width,more='')=>`<path d="M${num(u)} ${num(v)}L${num(x)} ${num(y)}" fill="none" stroke="${c}" stroke-width="${width}" ${more}/>`;
 const textStyle='font-family="Segoe UI,Microsoft YaHei,sans-serif"';
 const located=w=>w&&[w.x1,w.y1,w.x2,w.y2].every(Number.isFinite);
 function drawing(w,r,side,other,q){
  const title='键合线 '+r.wire+' · 顶视投影 · '+status[r.status];
  let svg=`<svg xmlns="http://www.w3.org/2000/svg" class="projDrawing" width="100%" height="100%" viewBox="0 0 600 252" role="img" aria-label="${e(title)}" ${textStyle}>`;
  if(!located(w))return svg+label(300,126,'投影端点坐标待补充',muted,17)+'</svg>';
  const partner=located(other)&&q;
  let left=Infinity,right=-Infinity,bottom=Infinity,top=-Infinity;
  for(const [a,b] of partner?[[w,r],[other,q]]:[[w,r]]){
   for(const [x,y,d] of [[a.x1,a.y1,b.diePosition??0],[a.x2,a.y2,b.landPosition??0]]){
    left=Math.min(left,x-d);right=Math.max(right,x+d);bottom=Math.min(bottom,y-d);top=Math.max(top,y+d);
   }
  }
  const scale=Math.min(348/Math.max(1e-8,right-left),178/Math.max(1e-8,top-bottom));
  const X=x=>300+(x-(left+right)/2)*scale,Y=y=>126-(y-(top+bottom)/2)*scale;
  const x=X(w.x1),y=Y(w.y1),u=X(w.x2),v=Y(w.y2);
  function stroke(a,b,c,main){
   const x1=X(a.x1),y1=Y(a.y1),x2=X(a.x2),y2=Y(a.y2);
   const p=b.diePosition*scale,t=b.landPosition*scale,L=Math.hypot(x2-x1,y2-y1);
   let draw='';
   if(Number.isFinite(b.diePosition)&&Number.isFinite(b.landPosition)&&(p||t)){
    const col=main?purple:c;
    draw+=`<g class="projHull" opacity=".53" stroke="${col}" stroke-width="1.7" stroke-linejoin="round">${circle(x1,y1,p,col)}${circle(x2,y2,t,col)}`;
    if(L>Math.abs(p-t)){
     const A=(p-t)/L,B=Math.sqrt(Math.max(0,1-A*A)),dx=(x2-x1)/L,dy=(y2-y1)/L;
     const at=(i,z)=>num((i?x2:x1)+(i?t:p)*(A*dx-z*B*dy))+','+num((i?y2:y1)+(i?t:p)*(A*dy+z*B*dx));
     draw+=`<polygon points="${at(0,1)} ${at(1,1)} ${at(1,-1)} ${at(0,-1)}" fill="${col}"/>`;
    }
    draw+='</g>';
   }
   draw+=line(x1,y1,x2,y2,c,main?1.65:1.75,main?'':'stroke-dasharray="6 3"');
   for(const [xx,yy] of [[x1,y1],[x2,y2]])draw+=circle(xx,yy,main?5.4:3.5,c,'stroke="white" stroke-width="1.5"');
   return draw;
  }
  const n=({W:[-1,0],E:[1,0],N:[0,-1],S:[0,1]})[side];
  if(n&&Number.isFinite(r.angle)&&Math.hypot(u-x,v-y)>12){
   const [dx,dy]=n,D=Math.min(145,dx<0?x-12:dx>0?588-x:dy<0?y-12:240-y);
   const a=Math.atan2(dy,dx),b=Math.atan2(v-y,u-x),turn=Math.atan2(Math.sin(b-a),Math.cos(b-a));
   const R=Math.min(53,D*.7,Math.hypot(u-x,v-y)*.65);
   svg+=line(x,y,x+dx*D,y+dy*D,'#829b9b',1.5,'stroke-dasharray="6 5"');
   if(R>9&&Math.abs(turn)>.02){
    svg+=`<path d="M${num(x+dx*R)} ${num(y+dy*R)} A${num(R)} ${num(R)} 0 0 ${turn>0?1:0} ${num(x+R*Math.cos(b))} ${num(y+R*Math.sin(b))}" stroke="#cb8a37" fill="none" stroke-width="1.8"/>`;
    if(R>37&&Math.abs(turn)>.49)svg+=label(x+96*Math.cos(a+turn/2),y+96*Math.sin(a+turn/2)+5,num(r.angle,2)+'°','#95611a',14);
   }
  }
  if(partner)svg+=stroke(other,q,red,false);
  svg+=stroke(w,r,teal,true);
  function end(xx,yy,isDie,sign,value){
   const start=xx+sign*10,at=xx+sign*34,anchor=sign>0?'start':'end';
   return line(start,yy,at-sign*5,yy,'#7f9b9b',1.25)+label(at,yy-3,isDie?'裸片端':'封装端',ink,15,anchor,650)+
    label(at,yy+17,value==null?'位移待定':'≤ '+num(value)+' µm',muted,13,anchor);
  }
  const sign=x>=u?1:-1;
  svg+=end(x,y,true,sign,r.diePosition)+end(u,v,false,-sign,r.landPosition);
  svg+=label(16,23,'顶视图 · +Y ↑   +X →',muted,12,'start');
  svg+=label(584,241,partner?'风险邻线 '+clip(q.wire):'标称 '+num(r.length)+' µm',partner?red:muted,13,'end');
  return svg+'</svg>';
 }
 function sheet(p,g){
  const rows=g.projection.rows,byId=list=>new Map(list.map(r=>[r.wire,r]));
  const wires=byId(g.wires),idx=byId(rows),sides=new Map(p.asic.pads.map(r=>[r.pad,r.side]));
  const width=1280,height=100+Math.ceil(rows.length/2)*372;
  let out=`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" ${textStyle}><rect width="100%" height="100%" fill="white"/>`;
  out+=label(24,37,clip(p.name)+' · 投影公差联检',ink,23,'start',650);
  out+=label(24,70,'绿线为标称投影，紫色为球心位移包络，红虚线为首条风险邻线。每图独立缩放。长度上限 '+num(p.asic.maxLength)+' µm，偏角上限 '+num(p.asic.maxAngle)+'°。',muted,15,'start');
  for(const [i,r] of rows.entries()){
   const name=clip(r.wire)+'  ·  '+clip(r.pad)+'  →  '+clip(r.pin)+' 号脚';
   out+=`<g transform="translate(${10+640*(i%2)} ${90+372*Math.floor(i/2)})"><rect width="620" height="358" rx="9" stroke="#dce8e7" fill="#f7fbfa"/>`;
   out+=label(18,30,name,ink,17,'start',650)+label(600,30,status[r.status],color(r.status),16,'end',650);
   out+=drawing(wires.get(r.wire),r,sides.get(r.pad),wires.get(r.firstRisk),idx.get(r.firstRisk))
    .replace('width="100%" height="100%"','x="10" y="36" width="600" height="252"');
   out+=label(18,310,'投影长 '+num(r.minLength)+' – '+num(r.maxLength)+' µm      偏角 '+num(r.minAngle)+' – '+num(r.maxAngle)+'°',ink,15,'start');
   out+=label(18,339,'长度余量 '+num(r.lengthMargin)+' µm      角度余量 '+num(r.angleMargin)+'°      标称交叉 '+r.crossings+'      新增风险 '+r.possibleCrossings,muted,14,'start')+'</g>';
  }
  return out+'</svg>\n';
 }
 return {drawing,sheet};
})();
export function projectionDrawing(w,r,side,other,q){return ppProjectionInk.drawing(w,r,side,other,q)}
export function projectionSheet(project,geometry){return ppProjectionInk.sheet(project,geometry)}
