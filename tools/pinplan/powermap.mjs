// Orthogonal projection onto each side, in the same centred coordinate system
// as the zone checker. Pad glyph sizes are symbolic, not library dimensions.
export function powerSVG(project, {net='',pin='',interactive=false}={}) {
  const xml=v=>String(v??'').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'').replace(/[<>&"']/g,
    c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&apos;'}[c]));
  const n=v=>+v.toFixed(3);
  const clip=(s,limit)=>{
    let width=0, out='';
    for (const c of String(s)) {
      width+=c.charCodeAt(0)>127?1:0.66;
      if (width>limit-.9) return out+'…';
      out+=c;
    }
    return out;
  };
  const rect=(x,y,w,h,r,fill,attr='')=>
    `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="${r}" fill="${fill}" ${attr}/>`;
  const text=(x,y,s,fill,size,weight=500,extra='')=>
    `<text x="${n(x)}" y="${n(y)}" text-anchor="middle" dominant-baseline="central" fill="${fill}" font-size="${size}" font-weight="${weight}" ${extra}>${xml(s)}</text>`;
  const color={power:'#d97835',ground:'#536881',digital:'#148a79',analog:'#8059bb',mixed:'#97aab1',idle:'#87999e'};
  const names={power:'电源',ground:'地',digital:'数字',analog:'模拟',idle:'空闲',mixed:'混合'};
  const a=project.asic||{},rails=project.policy?.rails||[],zones=project.policy?.zones||[];
  const byPad=new Map((a.pads||[]).map(p=>[p.pad,p]));
  const byNet=new Map(rails.map(r=>[r.net,r]));
  const portRail=new Map(), spares=new Map(), bindings=new Map(), owner=new Map();
  for (const r of rails) {
    for (const id of r.slots||[]) spares.set(id,r);
    for (const name of r.ports||[]) portRail.set(name,r);
  }
  for (const port of project.ports||[]) {
    if (!port.pin) continue;
    if (!bindings.has(port.pin)) bindings.set(port.pin,[]);
    bindings.get(port.pin).push(port);
    if (portRail.has(port.name)) owner.set(port.pin,portRail.get(port.name));
  }
  const picked=byNet.get(net)||owner.get(pin)||(!bindings.has(pin)&&spares.get(pin));
  const topTitle=`${project.name||'PinPlan'} · 电源与数模分区 · 顶视示意`;
  const svg=body=>`<svg xmlns="http://www.w3.org/2000/svg" class="powerDrawing" viewBox="0 0 560 460" width="${interactive?'100%':'1120'}" height="${interactive?'100%':'920'}" font-family="Segoe UI,Microsoft YaHei,sans-serif" aria-label="${xml(topTitle)}"><title>${xml(topTitle)}</title>${interactive?'':rect(0,0,560,460,0,'#fbfcfc')}${body}</svg>`;
  if (![a.dieWidth,a.dieHeight].every(v=>Number.isFinite(v)&&v>0)) {
    return svg(text(280,216,'缺少裸片宽高','#25474a',19,600)+text(280,248,'请在 ASIC 资料中填写尺寸及 PAD 坐标','#607679',14));
  }
  const scale=Math.min(408/a.dieWidth,332/a.dieHeight);
  const w=Math.min(408,Math.max(182,a.dieWidth*scale||0)), h=Math.min(332,Math.max(182,a.dieHeight*scale||0));
  const cx=280,cy=230,left=cx-w/2,right=cx+w/2,top=cy-h/2,bottom=cy+h/2;
  const sides={W:[-1,0],E:[1,0],N:[0,-1],S:[0,1]};
  const vertical=side=>side==='W'||side==='E';
  const half=side=>(vertical(side)?a.dieHeight:a.dieWidth)/2;
  function point(side,t,distance) {
    const [dx,dy]=sides[side];
    return vertical(side)?[cx+dx*(w/2+distance),cy-t/a.dieHeight*h]:
      [cx+t/a.dieWidth*w,cy+dy*(h/2+distance)];
  }
  let frame=rect(left,top+4,w,h,13,'#153f40','opacity=".16"')+
    rect(left,top,w,h,13,'#173b3e','stroke="#0e3135" stroke-width="1.5"')+
    rect(left+5,top+5,w-10,h-10,9,'none','stroke="#466267" stroke-width=".8"')+
    rect(left+37,top+37,w-74,h-74,7,'#1c4144','stroke="#4a696b" stroke-dasharray="4 5"')+
    `<circle cx="${n(left+15)}" cy="${n(top+15)}" r="3" fill="#9eb7b6"/>`;
  for (const side of Object.keys(sides)) {
    const v=vertical(side), bound=half(side);
    const bar=(start,end,fill,thickness)=>{
      const [x,y]=point(side,v?end:start,10);
      const span=v?(end-start)/a.dieHeight*h:(end-start)/a.dieWidth*w;
      return rect(x-(v?thickness/2:0),y-(v?0:thickness/2),v?thickness:Math.max(.7,span),
        v?Math.max(.7,span):thickness,1.5,fill);
    };
    frame+=bar(-bound,bound,'#d7e2e2',3);
    for (const zone of zones) {
      if (zone.side!==side) continue;
      const lo=Math.max(-bound,zone.from??-bound),hi=Math.min(bound,zone.to??bound);
      if (lo>hi) continue;
      frame+=`<g data-zone="${side}"><title>${side} · ${names[zone.kind]}区 · ${lo} … ${hi} µm</title>${bar(lo,hi,color[zone.kind],6)}</g>`;
    }
  }
  const spots=[],counts={W:0,S:0,E:0,N:0};
  let hidden=0;
  for (const q of project.pins||[]) {
    const p=byPad.get(q.pad),id=q.pin,ports=bindings.get(id)||[],slot=!ports.length&&spares.get(id);
    if (!p && !ports.length && !slot) continue;
    if (!p || !Object.hasOwn(sides,p.side) || !Number.isFinite(p.x) || !Number.isFinite(p.y) ||
        Math.abs(p.x)>a.dieWidth/2 || Math.abs(p.y)>a.dieHeight/2) { hidden++; continue; }
    const kind=ports[0]?.kind;
    const type=!ports.length?'idle':kind==='io'||kind==='clock'?'digital':kind;
    const focus=id===pin,rail=owner.get(id)||slot,hot=!!picked&&picked===rail;
    const t=vertical(p.side)?p.y:p.x;
    const info=[id,p.pad,ports.map(r=>r.name).join(' / ')||'未分配',slot?'备用 · '+slot.net:rail?.net,
      (names[type]||'未分类')+' · '+p.side+' ('+p.x+', '+p.y+') µm'].filter(Boolean).join(' · ');
    spots.push({id,side:p.side,t,focus,hot,slot,type,info,rank:focus?4:hot?3:rail?2:ports.length?1:0});
    counts[p.side]++;
  }
  // Label priority is independent of pin order. Keep the highest-priority
  // pad on top when several symbols share nearly the same projected position.
  const labelled={W:[],S:[],E:[],N:[]};
  const glyphs=[];
  for (const m of spots.sort((a,b)=>b.rank-a.rank)) {
    const {side,t,id,hot,focus,info,slot,type}=m,v=vertical(side);
    const [x,y]=point(side,t,-19),[u,z]=point(side,t,34);
    const span=v?h:w, size=Math.max(2,Math.min(22,(span-32)/counts[side]*.73));
    const wid=v?20:size,ht=v?size:20;
    const active=hot||focus;
    const stroke=focus?'#64e4ff':hot?'#ffedbc':slot?'#edf4f6':'#ffffff65';
    const fill=color[type]||color.idle;
    const frameStroke=`stroke="${stroke}" stroke-width="${active?2:slot?1.4:.9}" ${slot?'stroke-dasharray="3 2"':''}`;
    const attr=interactive?`data-a="powerPin" data-id="${xml(id)}" tabindex="0" role="button" aria-label="${xml(info)}" cursor="pointer"`:'';
    let body=rect(x-wid/2,y-ht/2,wid,ht,Math.min(4,size/3),fill,frameStroke);
    if (size>10) body+=`<circle cx="${n(x)}" cy="${n(y)}" r="${active?3.5:2.4}" fill="${slot?'#3b5155':'#fff'}" opacity="${active?1:.75}"/>`;
    if (focus) body+=rect(x-wid/2-3,y-ht/2-3,wid+6,ht+6,6,'none','stroke="#64e4ff" stroke-width="1.6"');
    const label=clip(id,v?5.4:4.5),font=label.length>3?12:15;
    const labelWidth=Math.max(25,label.length*font*.66+7);
    const center=v?z:u, radius=v?11:labelWidth/2+1;
    if (!labelled[side].some(r=>Math.abs(center-r.center)<radius+r.radius)) {
      labelled[side].push({center,radius});
      if (active) body+=rect(u-labelWidth/2,z-11,labelWidth,22,6,focus?'#0c6976':'#d7ece6');
      body+=text(u,z,label,focus?'#fff':hot?'#0a6052':slot?'#708283':'#364f55',font,active?700:550);
    }
    // Include the gap between a visible number and the PAD in its hit area.
    // Keep dense unlabeled sites clickable only on the glyph itself.
    if(interactive&&body.includes('<text ')){
      const hit=`<line x1="${n(x)}" y1="${n(y)}" x2="${n(u)}" y2="${n(z)}" stroke="transparent" stroke-width="${n(Math.min(20,size))}" pointer-events="stroke"/>`;
      body=hit+body;
    }
    glyphs.push(`<g ${attr}><title>${xml(info)}</title>${body}</g>`);
  }
  const bound=[],free=[];
  if (picked) {
    for (const [id,r] of owner) if (r===picked) bound.push(id);
    for (const [id,r] of spares) if (r===picked&&!bindings.has(id)) free.push(id);
  }
  const contentWidth=w-84;
  const selectedPin=bindings.get(pin)?.[0], railName=picked?.net||selectedPin?.name||project.name||'PinPlan';
  const value=picked?.voltage??selectedPin?.voltage;
  const status=picked?(picked.kind==='power'?'电源网络':'地网络'):pin?'所选管脚':'供电与分区';
  const middle=picked||selectedPin ? value!==''&&value!=null?value+' V':'电压未声明' : a.dieWidth+' × '+a.dieHeight+' µm';
  const line1=picked?'已绑定  '+(bound.join(' · ')||'—'):pin?'管脚  '+pin:'已显示  '+spots.length+' 个 PAD';
  const line2=picked?'备用  '+(free.join(' · ')||'—'):hidden?'缺位置或越界  '+hidden+' 个':'顶视 · 中心原点';
  const compact=h<246,dy=compact?18:30;
  const centerLine=(offset,s,c,size,weight=500)=>{
    const units=Array.from(String(s)).reduce((total,ch)=>total+(ch.charCodeAt(0)>127?1:.66),0);
    const font=Math.min(size,Math.max(11,Math.floor(contentWidth/(units+1))));
    return text(cx,cy+offset,clip(s,contentWidth/font),c,font,weight);
  };
  const center=`<g pointer-events="none"><title>${xml([status,railName,middle,line1,line2].join(' / '))}</title>`+
    centerLine(-dy*2,status,'#b3cfcd',compact?11:14,500)+
    centerLine(-dy*.93,railName,'#f3fcfa',compact?17:Math.min(29,contentWidth/5),700)+
    centerLine(dy*.1,middle,'#98e2d4',compact?12:18,600)+
    rect(cx-26,cy+dy*.66,52,1,0,'#547579')+
    centerLine(dy*1.3,line1,'#e1efee',compact?11:15,600)+
    centerLine(dy*2.15,line2,'#b6d0d0',compact?10:13,500)+'</g>';
  return svg(frame+center+glyphs.reverse().join('')+
    (hidden&&picked?text(cx,449,'缺少位置或越界，未绘制 '+hidden+' 个管脚','#966322',12):''));
}
