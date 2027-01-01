// Top view in die-centred µm. OA bboxes are already in the parent view's
// axes. Applying instance orientation again would rotate them twice.
export function oaComparisonSVG(project,audit,{pin='',interactive=false}={}) {
  const num=Number.isFinite, n=x=>+x.toFixed(5);
  const esc=s=>String(s??'').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g,'').replace(/[<>&"']/g,
    c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&apos;'}[c]));
  const fmt=v=>!num(v)?'—':Math.abs(v)>0&&Math.abs(v)<.001?v.toExponential(2):String(+v.toFixed(3));
  const signed=v=>num(v)&&v>0?'+'+fmt(v):fmt(v);
  function clip(s,limit) {
    let width=0, out='';
    for (const c of String(s)) {
      width+=c.charCodeAt(0)>127?1:.68;
      if(width>limit-1) return out+'…';
      out+=c;
    }
    return out;
  }
  const rect=(x,y,w,h,fill,attr='')=>
    `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" fill="${fill}" ${attr}/>`;
  const text=(x,y,s,color,size,weight=500)=>
    `<text x="${n(x)}" y="${n(y)}" text-anchor="middle" dominant-baseline="central" fill="${color}" font-size="${size}" font-weight="${weight}">${esc(s)}</text>`;
  const title=esc((project.name||'PinPlan')+' · OA 外框与计划中心 · 顶视 · 实际减计划');
  const svg=body=>`<svg xmlns="http://www.w3.org/2000/svg" class="oaDrawing" viewBox="0 0 560 460" width="${interactive?'100%':'1120'}" height="${interactive?'100%':'920'}" font-family="Segoe UI,Microsoft YaHei,sans-serif" aria-label="${title}"><title>${title}</title>${rect(0,0,560,460,'#f8fbfb','rx="10"')}${body}</svg>`;
  const a=project.asic||{},oa=project.oa||{},rows=audit?.rows||[];
  const empty=(main,hint)=>svg(text(280,209,main,'#21474b',20,650)+text(280,244,hint,'#526e72',14));
  if(![a.dieWidth,a.dieHeight].every(v=>num(v)&&v>0)) return empty('缺少裸片宽高','请在 ASIC 资料中填写裸片尺寸');
  const origin=num(oa.originX)&&num(oa.originY);
  if(!rows.length) return empty('暂无 OA 对照记录',origin?'请检查端口与 PAD 映射':'请导入 OA 快照并填写 OA 裸片中心');
  const instances=new Map((oa.instances||[]).map(i=>[i.name,i]));
  const plans=new Map((a.pads||[]).map(p=>[p.pad,p]));
  const state={consistent:'一致',error:'冲突',unknown:'待定'};
  const counts={consistent:0,error:0,unknown:0};
  const items=[];
  let maxX=a.dieWidth/2,maxY=a.dieHeight/2,noPlan=0,noBox=0;
  for (const row of rows) {
    const id=String(row.pin??''),p=plans.get(row.pad),i=instances.get(row.instance);
    const focus=!!pin&&id===String(pin),status=Object.hasOwn(state,row.status)?row.status:'unknown';
    counts[status]++;
    const plan=num(p?.x)&&num(p?.y)?p:null;
    const valid=origin&&i&&[i.x1,i.x2,i.y1,i.y2,row.actualX,row.actualY].every(num)&&i.x2>i.x1&&i.y2>i.y1;
    const box=valid?{x:i.x1-oa.originX,y:i.y2-oa.originY,w:i.x2-i.x1,h:i.y2-i.y1}:null;
    if(plan) {
      maxX=Math.max(maxX,Math.abs(plan.x));
      maxY=Math.max(maxY,Math.abs(plan.y));
    } else noPlan++;
    if(box) {
      maxX=Math.max(maxX,Math.abs(box.x),Math.abs(box.x+box.w));
      maxY=Math.max(maxY,Math.abs(box.y),Math.abs(box.y-box.h));
    } else noBox++;
    items.push({row,id,focus,plan,box,status,rank:focus?3:status==='error'?2:status==='unknown'?1:0});
  }
  // One scale on both axes, including out-of-die features. Never clamp a
  // physical point onto the die or extrapolate an absent OA origin.
  const cx=280,cy=216,scale=Math.min(210/maxX,164/maxY);
  if(!num(scale))return empty('裸片尺寸超出绘图范围','请核对尺寸与坐标单位');
  const X=x=>cx+x*scale,Y=y=>cy-y*scale;
  const w=a.dieWidth*scale,h=a.dieHeight*scale;
  let frame=rect(cx-w/2,cy-h/2,w,h,'#173b3e','stroke="#0e3135" stroke-width="1.5"');
  if(w>110&&h>110) frame+=rect(cx-w/2+37,cy-h/2+37,w-74,h-74,'#1c4144','rx="6" stroke="#4a696b" stroke-dasharray="4 5"');
  const ordered=items.sort((a,b)=>b.rank-a.rank);
  const selected=ordered.find(m=>m.focus);
  const visible=ordered.filter(m=>m.plan||m.box);
  const limit=768,drawn=visible.slice(0,limit);
  const warning=[];
  if(visible.length>limit)warning.push('超出绘图上限，未绘 '+(visible.length-limit)+' 条');
  if(!origin) warning.push('缺少 OA 裸片中心，未绘实际外框');
  else if(noBox)warning.push('缺 OA 外框或中心 '+noBox);
  if(noPlan)warning.push('缺计划坐标 '+noPlan);
  const labels={N:[],S:[],W:[],E:[]},groups=[],plansLayer=[],arrows=[];
  const delta=m=>m.plan&&m.box&&num(m.row.dx)&&num(m.row.dy)
    ?'ΔX '+signed(m.row.dx)+'   ΔY '+signed(m.row.dy)+' µm':'坐标差值待定';
  let hiddenLabels=0,compact=w<245||h<205;
  for (const m of drawn) {
    const {row,id,focus,box,plan,status}=m;
    const x=box?X(row.actualX):X(plan.x), y=box?Y(row.actualY):Y(plan.y);
    const ax=plan?X(plan.x):x,ay=plan?Y(plan.y):y;
    const bw=box?box.w*scale:0,bh=box?box.h*scale:0;
    const info=[id?'管脚 '+id:'未绑定管脚',row.port,row.pad,row.instance,state[status],
      plan?'计划 ('+fmt(plan.x)+', '+fmt(plan.y)+')':'缺计划坐标',
      box?'实际 ('+fmt(row.actualX)+', '+fmt(row.actualY)+')':'缺 OA 外框或中心',delta(m)].filter(Boolean).join(' · ');
    const attr=interactive&&id?`data-a="oaPin" data-id="${esc(id)}" tabindex="0" role="button" aria-label="${esc(info)}" cursor="pointer"`:'';
    let body='';
    if(box) body+=rect(X(box.x),Y(box.y),bw,bh,'#58c9b3','fill-opacity=".22" stroke="#58c9b3" stroke-width="1.55"');
    if(focus) {
      const fw=Math.max(9,bw)+6,fh=Math.max(9,bh)+6;
      body+=rect(x-fw/2,y-fh/2,fw,fh,'none','rx="3" stroke="#64e4ff" stroke-width="2.1"');
    }
    if(plan) plansLayer.push(`<circle cx="${n(ax)}" cy="${n(ay)}" r="${focus?3.9:3.1}" fill="#f7d17c" stroke="#173b3e" stroke-width="1.2"/>`);
    // A perpendicular bend reverses with the vector. Opposite swaps get
    // separate paths and arrowheads while their endpoints remain exact.
    const dx=x-ax,dy=y-ay,len=Math.hypot(dx,dy);
    if(plan&&box&&len>=.00001) {
      const bend=Math.min(15,len*.4),qx=(ax+x)/2-dy/len*bend,qy=(ay+y)/2+dx/len*bend;
      // Move the readout above the die if a long displacement could cross it.
      if(Math.min(ax,qx,x)<cx+110&&Math.max(ax,qx,x)>cx-110&&
          Math.min(ay,qy,y)<cy+77&&Math.max(ay,qy,y)>cy-77) compact=true;
      const t=Math.hypot(x-qx,y-qy),ux=(x-qx)/t,uy=(y-qy)/t;
      const head=Math.min(6.7,len*.2),gap=Math.min(4.2,len*.14);
      const tx=x-ux*gap,ty=y-uy*gap,bx=tx-ux*head,by=ty-uy*head;
      arrows.push(`<path d="M${n(ax)} ${n(ay)} Q${n(qx)} ${n(qy)} ${n(x)} ${n(y)}" fill="none" stroke="#ff7568" stroke-width="${focus?2.7:1.9}"/>`+
        `<path d="M${n(tx)} ${n(ty)} L${n(bx+uy*head*.59)} ${n(by-ux*head*.59)} L${n(bx-uy*head*.59)} ${n(by+ux*head*.59)} Z" fill="#ff7568"/>`);
    }
    // Put the number at the actual site. When only a plan exists, its
    // centre remains selectable. Do not mask a neighbouring swapped bbox.
    const vertical=Math.abs(x-cx)*h>=Math.abs(y-cy)*w;
    const side=vertical?(x<cx?'W':'E'):(y<cy?'N':'S');
    const label=clip(id,vertical?5.3:4.6),font=label.length>3?12:15;
    const lw=Math.max(25,label.length*font*.68+8);
    const lx=vertical?cx+Math.sign(x-cx||1)*(maxX*scale+32):x;
    const ly=vertical?y:cy+Math.sign(y-cy||1)*(maxY*scale+25);
    const c=vertical?ly:lx,r=vertical?11.5:lw/2+1;
    const show=id&&!labels[side].some(b=>Math.abs(c-b.c)<r+b.r);
    if(show) {
      labels[side].push({c,r});
      if(attr)body+=`<line x1="${n(x)}" y1="${n(y)}" x2="${n(lx)}" y2="${n(ly)}" stroke="transparent" stroke-width="16" pointer-events="stroke"/>`;
      body+=rect(lx-lw/2,ly-11,lw,22,focus?'#096573':'#f8fbfb','rx="6"')+
        text(lx,ly,label,focus?'#ffffff':status==='error'?'#ad3833':'#324f55',font,focus?700:600);
    } else if(id) hiddenLabels++;
    if(attr)body+=rect(x-6,y-6,12,12,'transparent','pointer-events="all"');
    if(Math.abs(x-cx)<115+bw/2&&Math.abs(y-cy)<77+bh/2||Math.abs(ax-cx)<115&&Math.abs(ay-cy)<77)compact=true;
    groups.push(`<g ${attr}><title>${esc(info)}</title>${body}</g>`);
  }
  if(hiddenLabels)warning.push('省略脚号 '+hiddenLabels);
  const headline=selected?'管脚 '+selected.id+'  ·  '+state[selected.status]:'OA 端口对照';
  const main=selected?selected.row.port||'未命名端口':rows.length+' 条记录';
  const middle=selected?delta(selected):'一致 '+counts.consistent+' · 冲突 '+counts.error+' · 待定 '+counts.unknown;
  const sub=selected?selected.row.instance||'缺实例绑定':a.dieWidth+' × '+a.dieHeight+' µm';
  const note=selected?'实际 − 计划':'顶视  ·  X 向右，Y 向上';
  const summary=compact?text(cx,9,clip(headline,10)+'   '+clip(main,8)+'   '+middle,'#224c51',11,600):
    text(cx,cy-59,clip(headline,15),'#b3cfcd',14,550)+
    text(cx,cy-25,clip(main,9.5),'#f5fffd',23,700)+
    text(cx,cy+6,middle,'#9de9da',Math.min(14,(w-98)/(middle.length*.67)),600)+
    rect(cx-26,cy+26,52,1,'#547579')+
    text(cx,cy+45,clip(sub,15),'#e1efee',14,600)+text(cx,cy+68,note,'#b6d0d0',12);
  return svg(frame+`<g pointer-events="none">${summary}</g>`+groups.reverse().join('')+
    `<g pointer-events="none">${arrows.reverse().join('')}${plansLayer.reverse().join('')}</g>`+
    (warning.length?text(cx,434,warning.slice(0,2).join(' · '),'#925123',12,600)+
      text(cx,450,warning.slice(2).join(' · '),'#925123',12,600):''));
}
