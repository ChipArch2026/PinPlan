import { dieCSV } from './landing-input.mjs';
import { landingDrawing } from './landing-output.mjs';

const ppDualInk=(()=>{
 const ok=Number.isFinite,fmt=v=>ok(v)?String(Number(v.toFixed(4))):'—';
 const esc=v=>String(v??'').replace(/[<>"'&]/g,k=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[k]));
 const short=v=>Array.from(String(v??'')).length>16?Array.from(String(v)).slice(0,15).join('')+'…':v;
 const round=v=>Number(v.toFixed(5));
 const col={ok:'#087a67',error:'#be3c36',unknown:'#a66a13'};
 const text=(x,y,label,color='#426461',size=15,anchor='middle',weight=500)=>`<text x="${round(x)}" y="${round(y)}" font-size="${size}" text-anchor="${anchor}" dominant-baseline="central" fill="${color}" font-weight="${weight}">${esc(label)}</text>`;
 const line=(x,y,a,b,color,width=1,attr='')=>`<path d="M${round(x)} ${round(y)}L${round(a)} ${round(b)}" stroke="${color}" fill="none" stroke-width="${width}" ${attr}/>`;
 const rect=(x,y,w,h,fill,attr='')=>`<rect x="${round(x)}" y="${round(y)}" width="${round(w)}" height="${round(h)}" fill="${fill}" ${attr}/>`;
 const font='font-family="Segoe UI,Microsoft YaHei,sans-serif"';
 function die(r){
  const start=`<svg xmlns="http://www.w3.org/2000/svg" class="dieDrawing" viewBox="0 0 560 330" width="100%" height="100%" role="img" aria-label="${esc(r.wire+' · '+r.pad+' · '+r.windowId+' 裸片焊点')}" ${font}>`;
  if(![r.cx,r.cy,r.width,r.height].every(ok))return start+text(280,152,'焊窗位置或尺寸待核对',col.unknown,18)+text(280,184,'请检查实例、焊窗与逐线映射。')+'</svg>';
  const located=[r.x,r.y].every(ok),radius=ok(r.diameter)?r.diameter/2:0;
  const outer=radius+(radius&&ok(r.allowance)?r.allowance:0);
  const dx=located?r.x-r.cx:0,dy=located?r.y-r.cy:0;
  const hw=r.width/2,hh=r.height/2;
  const a=Math.min(-hw,dx-outer),b=Math.max(hw,dx+outer),c=Math.min(-hh,dy-outer),d=Math.max(hh,dy+outer);
  const s=Math.min(338/Math.max(1e-10,b-a),222/Math.max(1e-10,d-c));
  const X=v=>round(259+(v-(a+b)/2)*s),Y=v=>round(162-(v-(c+d)/2)*s);
  const x=X(dx),y=Y(dy),l=X(-hw),t=Y(hh),w=r.width*s,h=r.height*s;
  const ink=col[r.status],edge=ok(r.minEdge)?r.minEdge*s:0;
  let img=rect(l,t,w,h,ok(r.minEdge)?'#f8e6bf':'#eaf0ef','stroke="#35665e" stroke-width="1.8"');
  if(ok(r.minEdge)&&w>2*edge&&h>2*edge)img+=rect(l+edge,t+edge,w-2*edge,h-2*edge,'#dcf1e9');
  img+=line(l,Y(0),l+w,Y(0),'#92b9b1',1,'stroke-dasharray="4 5"')+
       line(X(0),t,X(0),t+h,'#92b9b1',1,'stroke-dasharray="4 5"');
  if(r.fits){
   const u=r.usableWidth/2,v=r.usableHeight/2;
   if(u&&v)img+=rect(X(-u),Y(v),2*u*s,2*v*s,'#58aa9a22','stroke="#197867" stroke-width="1.7" stroke-dasharray="5 3"');
   else if(u||v)img+=line(X(-u),Y(-v),X(u),Y(v),'#197867',2,'stroke-dasharray="5 3"');
   else img+=`<circle cx="${X(0)}" cy="${Y(0)}" r="4" fill="#197867"/>`;
  }
  const top=t-15,left=l-15;
  img+=line(l,top,l+w,top,'#79948e')+line(l,top-5,l,top+5,'#79948e')+line(l+w,top-5,l+w,top+5,'#79948e')+
   text(l+w/2,top-13,fmt(r.width)+' µm','#426461',15)+line(left,t,left,t+h,'#79948e')+line(left-5,t,left+5,t,'#79948e')+line(left-5,t+h,left+5,t+h,'#79948e')+
   text(left-7,t+h/2,fmt(r.height),'#426461',15,'end');
  if(located){
   const rr=outer*s;
   if(outer>radius)img+=`<circle class="tolEnvelope" cx="${x}" cy="${y}" r="${round(rr)}" fill="#8061c8" fill-opacity=".19" stroke="#6747a9" stroke-width="2" stroke-dasharray="5 3"/>`;
   if(radius)img+=`<circle cx="${x}" cy="${y}" r="${round(radius*s)}" fill="${ink}" fill-opacity=".92" stroke="${ink}" stroke-width="2"/>`+
     line(x-5,y,x+5,y,'#fff',1.8)+line(x,y-5,x,y+5,'#fff',1.8);
   else img+=`<circle cx="${x}" cy="${y}" r="10" stroke="${ink}" fill="#fff5da" stroke-dasharray="3 2"/>`+text(x,y,'?',ink);
   if(ok(r.edge)){
    const index=[r.top,r.right,r.bottom,r.left].indexOf(r.edge);
    if(index>=0){
     const vertical=index%2===0,sign=index===0||index===3?-1:1;
     const near=(vertical?y:x)+sign*rr,bound=[t,l+w,t+h,l][index];
     const step=(u,v)=>vertical?[x+u,v]:[v,y+u];
     const p=step(0,near),q=step(0,bound),m=step(0,(near+bound)/2);
     const mark=r.margin< -1e-7||r.edge< -1e-7?col.error:col.ok;
     img+=line(...p,...q,mark,2)+line(...step(-6,near),...step(6,near),mark,1.8)+line(...step(-6,bound),...step(6,bound),mark,1.8);
     const tx=m[0]+(vertical?28:0),ty=m[1]+(vertical?0:-17),str=fmt(r.edge);
     img+=line(...m,tx,ty,mark)+rect(tx-(vertical?0:4.7*str.length)-4,ty-11,str.length*9.4+8,22,'#ffffffed','rx="4"')+
      text(tx,ty,str,mark,16,vertical?'start':'middle',650);
    }
   }
   const track=Math.min(246,Math.max(74,y+26));
   img+=line(x+rr*.866,y+rr*.5,438,track,ink,1.3)+line(438,track,452,track,ink,1.3)+
    text(458,track-11,short(r.wire),ink,15,'start',650)+text(458,track+10,radius?'Ø '+fmt(r.diameter):'直径待定','#536b70',14,'start');
  }else img+=text(259,162,'焊点位置待定',col.unknown,16);
  img+=text(17,312,short(r.pad)+'  ·  '+short(r.windowId),'#4d7174',13,'start')+
   text(540,312,'顶视  ·  +X →  +Y ↑  ·  µm','#5c787b',12,'end');
  return start+img+'</svg>';
 }
 function sheet(p,g,worst=false){
  const map=rows=>new Map(rows.map(r=>[r.wire,r]));
  const dieMap=map(g.die.rows),landMap=map(g.landing.rows);
  const count=g.dual.rows.length,cols=count>1?2:1,rows=Math.ceil(count/cols);
  const width=cols*880,height=96+Math.max(1,rows)*363;
  const view=(pic,x)=>pic.replace('width="100%" height="100%"',`x="${x}" y="57" width="420" height="247"`);
  let img=`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" ${font}>`+
   rect(0,0,width,height,'#fff')+text(22,28,'PinPlan  ·  '+short(p.name)+(worst?'   /   最坏净距联检':'   /   双端焊点联检'),'#143d39',21,'start',650)+
   text(22,59,worst?'左侧裸片，右侧封装。实心圆为标称焊点，紫色虚线为最大占用包络。每图独立缩放，单位 µm。':'每线左图为裸片焊窗，右图为封装落点。两图独立缩放。余量单位为 µm，完整数值见逐线表。','#647b7e',15,'start');
  if(!count)img+=text(width/2,200,'暂无逐线数据');
  for(const [i,row] of g.dual.rows.entries()){
   const d=dieMap.get(row.wire),l=landMap.get(row.wire);
   const name=short(row.wire)+'   ·   '+short(row.pad)+' / '+short(row.windowId)+'   →   '+short(row.pin)+' 号脚';
   img+=`<g transform="translate(${i%cols*880} ${83+Math.floor(i/cols)*363})">`+
    rect(10,0,860,351,'#f8fbfa','stroke="#d4e5e0" rx="8"')+text(30,26,name,col[row.status],18,'start',650)+
    text(844,26,{ok:'通过',error:'冲突',unknown:'待定'}[row.status],col[row.status],16,'end',650)+
    text(225,53,'裸片端','#355f59',14)+text(655,53,'封装端','#355f59',14)+
    line(440,50,440,330,'#d7e5e1')+view(die(d),15)+view(landingDrawing([l],l,false,p,'joint'+i),445)+
    [d,l].map((r,k)=>text(225+k*430,325,'边缘余量  '+fmt(r.margin)+'     ·     最小球间余量  '+fmt(r.worstGapMargin),col[r.status],15)).join('')+'</g>';
  }
  return img+'</svg>\n';
 }
 function csv(rows,names){
  const keys=names.split(',');
  const atom=v=>v==null?'':Array.isArray(v)?atom(v.join('|')):typeof v==='string'?'"'+v.replaceAll('"','""')+'"':String(v);
  return [names,...rows.map(row=>keys.map(k=>atom(row[k])).join(','))].join('\r\n')+'\r\n';
 }
 return {die,sheet,csv};
})();

export function toleranceSheet(p,t){
 return ppDualInk.sheet(p.regions?p:{...p,regions:{}},{die:t.die,landing:t.landing,dual:t},true);
}
export function endpointCSV(rows,fields){return ppDualInk.csv(rows,fields)}
export function dieDrawing(r){return ppDualInk.die(r)}
export function dualArtifacts(project,g){
 return {
  'die.csv':dieCSV(project.die),
  'die-check.csv':ppDualInk.csv(g.die.rows,'wire,pad,pin,windowId,cx,cy,width,height,dx,dy,x,y,diameter,minEdge,minGap,usableWidth,usableHeight,fits,left,right,bottom,top,edge,margin,gap,nearest,gapRule,gapMargin,worstNeighbor,worstGapMargin,status,codes'),
  'dual-check.csv':ppDualInk.csv(g.dual.rows,'wire,pad,pin,windowId,dieStatus,landStatus,status,dieMargin,landMargin,dieGapMargin,landGapMargin,limiting,margin'),
  'dual.svg':ppDualInk.sheet(project,g)
 };
}
