import { asicCSV } from './asic.mjs';

const bondVisual = (() => {
  const xml=value=>String(value??'').replace(/[<>&"']/g,s=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[s]));
  const valid=(x,y)=>Number.isFinite(x)&&Number.isFinite(y);
  const number=v=>Number((+v).toFixed(3));
  const unit=v=>Number.isFinite(v)?String(number(v)):'—';
  const position=(x,y)=>valid(x,y)?unit(x)+', '+unit(y):'未提供';
  function draw(project,geometry,issues,{selected='',wireId='',interactive=false,labels=true}={}){
    const a=project.asic;
    const cols={normal:'#128975',fault:'#dc4946',pending:'#cb8619',selected:'#196ac7',unused:'#a7b6bc'};
    const pads=new Map(a.pads.map(p=>[p.pad,p])),lib=new Map(a.cells.map(c=>[c.cell,c]));
    const owners=new Map(project.pins.filter(p=>p.pad).map(p=>[p.pad,p.pin]));
    const links=new Map(geometry.wires.map(w=>[w.pin,w]));
    const multi=!!project.oa?.openings,byWire=new Map(),wireFaults=new Map();
    if(multi)for(const w of geometry.wires)byWire.set(w.wire,w);
    const pinFaults=new Map(),padFaults=new Map();
    for(const i of issues){
      if(multi&&i.wires?.length){
        for(const id of i.wires)if(wireFaults.get(id)!=='error')wireFaults.set(id,i.level);
        continue;
      }
      for(const pin of i.pins||[])if(pinFaults.get(pin)!=='error')pinFaults.set(pin,i.level);
      for(const pad of i.pads||[])if(padFaults.get(pad)!=='error')padFaults.set(pad,i.level);
    }
    const tone=(pin,pad)=>{
      const flags=[pinFaults.get(pin),padFaults.get(pad)];
      if(flags.includes('error'))return cols.fault;
      if(flags.includes('unknown'))return cols.pending;
      if(pin&&pin===selected)return cols.selected;
      return links.has(pin)?cols.normal:cols.unused;
    };
    let extentX=Math.max(a.packageWidth||0,a.dieWidth||0)/2,extentY=Math.max(a.packageHeight||0,a.dieHeight||0)/2;
    for(const p of [...a.pads,...a.leads])if(valid(p.x,p.y)){
      extentX=Math.max(extentX,Math.abs(p.x));extentY=Math.max(extentY,Math.abs(p.y));
    }
    const scale=Math.min(270/Math.max(extentX,1e-6),250/Math.max(extentY,1e-6)),X=x=>number(320+x*scale),Y=y=>number(280-y*scale);
    const line=(x,y,u,v,stroke,width=1,attr='')=>`<path d="M${x} ${y}L${u} ${v}" fill="none" stroke="${stroke}" stroke-width="${width}" ${attr}/>`;
    const box=(x,y,w,h,fill,attr='')=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" ${attr}/>`;
    const text=(x,y,content,color='#586e77',size=14,attr='')=>`<text x="${x}" y="${y}" text-anchor="middle" dominant-baseline="central" fill="${color}" font-size="${size}" ${attr}>${xml(content)}</text>`;
    const dot=(x,y,r,fill,attr='')=>`<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" ${attr}/>`;
    const wrap=(pin,title,content,id='')=>`<g ${interactive&&pin?`data-bond="${xml(pin)}" ${id?'data-wire="'+xml(id)+'"':''} role="button" aria-label="${xml(title)}"`:''}><title>${xml(title)}</title>${content}</g>`;
    const pw=number(a.packageWidth*scale),ph=number(a.packageHeight*scale);
    const dw=number(a.dieWidth*scale),dh=number(a.dieHeight*scale);
    let frame='',lines='',ends='',markers='',selectedLine='';
    if(pw&&ph){
      frame+=box(320-pw/2,280-ph/2,pw,ph,'#edf3f3','rx="12" stroke="#bccfce" stroke-width="1.5"');
      if(pw>65&&ph>65)frame+=dot(320-pw/2+13,280-ph/2+13,4,'#688684');
    }
    if(dw&&dh){
      frame+=box(320-dw/2,280-dh/2,dw,dh,'#203c40','rx="3" stroke="#132f31" stroke-width="1.4"');
      if(dw>65&&dh>65)frame+=box(320-dw/2+7,280-dh/2+7,dw-14,dh-14,'none','rx="1" stroke="#4a6568" stroke-dasharray="4 4"');
      if(dw>135&&dh>80){
        frame+=text(320,264,'DIE','#a1bdbb',13,'letter-spacing="3" font-weight="600"');
        frame+=text(320,288,unit(a.dieWidth)+' × '+unit(a.dieHeight),'#f4fcfb',dw>=200?19:14,'font-weight="600"');
        frame+=text(320,310,'µm','#acc6c4',13);
      }
    }
    const short=w=>(multi?w.wire+' · '+w.windowId+' · ':'')+w.ports.join(' / ')+'  ·  '+w.pad+' → '+w.pin;
    let contacts='';
    for(const w of geometry.wires){
      if(!valid(w.x1,w.y1)||!valid(w.x2,w.y2))continue;
      const coords=[X(w.x1),Y(w.y1),X(w.x2),Y(w.y2)],active=multi?w.wire===wireId:w.pin===selected;
      const fault=wireFaults.get(w.wire);
      const ink=fault==='error'?cols.fault:fault==='unknown'?cols.pending:multi&&active?cols.selected:tone(w.pin,w.pad);
      let stroke=active?line(...coords,cols.selected,10,'opacity=".17"'):'';
      stroke+=line(...coords,ink,active?3.7:ink===cols.normal?2.45:3.1,'stroke-linecap="round"');
      if(interactive)stroke+=line(...coords,'transparent',12,'pointer-events="stroke"');
      const body=wrap(w.pin,short(w)+'  ·  '+unit(w.length)+' µm  ·  '+unit(w.angle)+'°',stroke,w.wire);
      if(multi){
        const [cx,cy,lx,ly]=coords,ww=number(w.window.width*scale),wh=number(w.window.height*scale);
        contacts+=wrap(w.pin,short(w)+(project.die?' · 裸片焊点 ':' · 焊窗 ')+position(w.x1,w.y1)+' → 落点 '+position(w.x2,w.y2),
          box(number(cx-ww/2),number(cy-wh/2),ww,wh,'#fff6dc','stroke="#795b28" stroke-width=".55"')+
          dot(cx,cy,1.8,ink,'stroke="#fff" stroke-width=".6"')+dot(lx,ly,2.7,'#fff',`stroke="${ink}" stroke-width="1.45"`),w.wire);
      }
      if(active)selectedLine+=body;else lines+=body;
    }
    for(const p of pads.values()){
      if(!valid(p.x,p.y))continue;
      const pin=owners.get(p.pad),cell=lib.get(p.cell),vertical=['E','W'].includes(p.side);
      const x=X(p.x),y=Y(p.y),color=tone(pin,p.pad);
      let body='';
      if(cell?.width&&cell?.depth&&p.side){
        const width=number((vertical?cell.depth:cell.width)*scale),height=number((vertical?cell.width:cell.depth)*scale);
        body+=box(number(x-width/2),number(y-height/2),width,height,'#ffdea0','stroke="#785b2a" stroke-width=".8" rx=".8"');
      }
      const wire=links.get(pin),win=wire?.window;
      if(multi){
        if(!wire)body+=text(x,y,'?',cols.pending,11,'font-weight="bold"');
      }else if(project.oa?.windows){
        if(valid(win?.x,win?.y)){
          const cx=X(win.x),cy=Y(win.y),ww=number(win.width*scale),hh=number(win.height*scale);
          body+=box(number(cx-ww/2),number(cy-hh/2),ww,hh,'#fff6dc','stroke="#745419" stroke-width=".6"');
          body+=dot(cx,cy,2.7,color,'stroke="white" stroke-width=".65"');
        }else if(wire)body+=text(x,y,'?',color,11,'font-weight="bold"');
      }else body+=dot(x,y,3.8,color,'stroke="white" stroke-width="1"');
      if(pin&&pin===selected)body+=dot(x,y,11,'none','stroke="#6bb6ff" stroke-width="2.5"');
      if(!multi&&!project.oa?.windows&&p.locked&&scale*90>5)body+=box(x-1.6,y-1.6,3.2,3.2,'#fff');
      const origin=!multi&&win?' · 焊窗 '+(win.code?'待核对':position(win.x,win.y)+' µm · '+win.orient):'';
      ends+=wrap(pin,p.pad+' · '+p.cell+' · ('+position(p.x,p.y)+') µm'+origin,body);
    }
    const labelStep=Math.max(1,Math.ceil(a.leads.length/88));
    // Resolve dense labels in screen space only. The lead and all wire
    // endpoints stay at their metric coordinates in both SVG variants.
    const verticalEdge=p=>Math.abs(p.x)/(extentX||1)>=Math.abs(p.y)/(extentY||1);
    const annotations=new Map();
    if(multi&&labels){
      const edges=new Map();
      for(const [i,p] of a.leads.entries()){
        if(!valid(p.x,p.y)||(i%labelStep!==0&&selected!==p.pin))continue;
        const vertical=verticalEdge(p),edge=vertical?'x'+Math.sign(p.x):'y'+Math.sign(p.y);
        if(!edges.has(edge))edges.set(edge,[]);
        edges.get(edge).push({p,at:vertical?Y(p.y):X(p.x)});
      }
      for(const group of edges.values()){
        group.sort((a,b)=>a.at-b.at);
        const vertical=verticalEdge(group[0].p),limit=vertical?560:640;
        const gap=Math.min(vertical?19:25,(limit-44)/Math.max(1,group.length-1));
        // Merge overlapping groups and center each one on its original labels.
        const blocks=[];
        for(const [i,r] of group.entries()){
          const b={first:i,n:1,center:r.at};
          while(blocks.length){
            const left=blocks.at(-1);
            if(b.center-left.center>=gap*(b.n+left.n)/2)break;
            blocks.pop();b.first=left.first;
            b.center=(b.center*b.n+left.center*left.n)/(b.n+left.n);b.n+=left.n;
          }
          blocks.push(b);
        }
        for(const b of blocks){
          const first=Math.min(limit-22-gap*(group.length-b.first-1),Math.max(22+gap*b.first,b.center-gap*(b.n-1)/2));
          for(let j=0;j<b.n;j++){
            const i=b.first+j,r=group[i];
            const space=Math.min(r.at-(group[i-1]?.at??-Infinity),(group[i+1]?.at??Infinity)-r.at);
            annotations.set(r.p,{pos:number(first+j*gap),width:number(Math.max(3,Math.min(12,space-1)))});
          }
        }
      }
    }
    for(const [i,p] of a.leads.entries()){
      if(!valid(p.x,p.y))continue;
      const x=X(p.x),y=Y(p.y),w=links.get(p.pin);
      const eastWest=verticalEdge(p),guide=annotations.get(p),width=guide?.width??12;
      const sx=eastWest?Math.sign(p.x):0,sy=eastWest?0:-Math.sign(p.y);
      const active=selected===p.pin,color=tone(p.pin,w?.pad);
      const title=w?(multi?'管脚 '+p.pin+' · 标称落点':short(w)):p.pin+' · 未绑定';
      let body=box(number(x-(eastWest?10:width/2)),number(y-(eastWest?width/2:10)),eastWest?20:width,eastWest?width:20,color,'rx="2.4" stroke="white" stroke-width="1.2"');
      if(active)body+=dot(x,y,14,'none','stroke="#196ac7" stroke-width="2.2"');
      if(labels&&(i%labelStep===0||active)){
        const tx=eastWest?320+sx*(extentX*scale+17):guide?.pos??x;
        const ty=eastWest?guide?.pos??y:280+sy*(extentY*scale+15);
        if(guide&&Math.abs(guide.pos-(eastWest?y:x))>1)
          body+=line(number(x+sx*11),number(y+sy*11),number(tx-sx*12),number(ty-sy*10),'#799397',1.2);
        body+=text(tx,ty,p.pin.length>8?p.pin.slice(0,7)+'…':p.pin,active?cols.selected:w?'#284247':'#859699',p.pin.length>4?9:15,'font-weight="600"');
      }
      ends+=wrap(p.pin,title+' · ('+position(p.x,p.y)+') µm',body);
    }
    // A crossing halo marks the actual 2D intersection, not the midpoint of the wires.
    for(const issue of issues.filter(i=>i.code==='WIRE_CROSS').slice(0,180)){
      const [m,n]=multi?(issue.wires||[]).map(id=>byWire.get(id)):issue.pins.map(id=>links.get(id));
      if(!m||!n)continue;
      const u=m.x2-m.x1,v=m.y2-m.y1,c=n.x2-n.x1,d=n.y2-n.y1,det=u*d-v*c;
      if(!det)continue;
      const t=((n.x1-m.x1)*d-(n.y1-m.y1)*c)/det;
      if(t<0||t>1)continue;
      const cx=X(m.x1+t*u),cy=Y(m.y1+t*v);
      markers+=dot(cx,cy,9,'#fff','stroke="#d94139" stroke-width="2.3"')+text(cx,cy,'×','#d94139',16,'font-weight="700"');
    }
    if(!frame&&!ends)frame=text(320,280,'请先填写尺寸或导入坐标');
    const chart=frame+lines+selectedLine+ends+contacts+`<g pointer-events="none">${markers}</g>`;
    const extra=interactive?'':text(320,-16,project.name.slice(0,38)+'  ·  俯视键合图  /  µm','#163e40',16,'font-weight="bold"')+
       text(320,581,`完整投影 ${geometry.summary.complete}/${geometry.summary.total}     交叉 / 接触 ${geometry.summary.crossings}     全工程问题 ${issues.reduce((n,i)=>n+(i.count??1),0)} 项`,'#425f64',12)+
       text(320,604,`顶视 · 中心原点 · X 向右，Y 向上   |   ${bondSources(a)}   |   二维示意，非签核`,'#51676d',11)+
       text(320,619,project.die?'逐线投影 · 从偏移后的裸片焊点到封装落点 · 仅绘制完整线段':multi?'逐线投影 · 从指定焊窗中心到偏移后的封装落点 · 仅绘制完整线段':project.oa?.windows?'键合起点为计划焊窗中心 · 问号处不计入投影':'键合起点按 PAD 外框中心估算','#51676d',11);
    return `<svg xmlns="http://www.w3.org/2000/svg" class="bondDrawing" viewBox="${interactive?'0 0 640 560':'0 -40 640 666'}" width="${interactive?'100%':'1280'}" height="${interactive?'100%':'1332'}" font-family="Segoe UI,Microsoft YaHei,sans-serif" aria-label="键合线二维投影"><title>${xml(project.name)} · 顶视键合图</title>${interactive?'':box(0,-40,640,666,'white')}${chart}${extra}</svg>`;
  }
  return {draw};
})();

export function bondSources(asic){
  const found=new Set([...asic.pads,...asic.leads].map(p=>p.source));
  return [['demo','示例'],['candidate','候选'],['manual','手填'],['imported','导入']].filter(([key])=>found.has(key)).map(x=>x[1]).join(' + ')||'未提供坐标';
}

export function bondingSVG(project,geometry,issues,options={}){
  return bondVisual.draw(project,geometry,issues,options);
}

// atan2 can differ by one ulp between browser and CLI runtimes.
// Round exported degrees only, well below the 1e-9 degree rule tolerance.
export function bondAngleForFile(value){
  return Number.isFinite(value)?Number(value.toFixed(12)):null;
}

export function bondArtifacts(project,geometry,issues){
  const a=project.asic;
  const rows=['ports,pad,cell,pin,side,padX_um,padY_um,leadX_um,leadY_um,length2D_um,angle_deg,crossings,locked,padSource,leadSource,issueCodes'];
  if(project.oa?.windows)rows[0]+=',windowX_um,windowY_um,orient,windowStatus';
  const multi=!!project.oa?.openings;
  if(multi)rows[0]='wire,window,primaryPin,leadDx_um,leadDy_um,windowX_um,windowY_um,orient,'+rows[0];
  if(project.die)rows[0]+=',startX_um,startY_um';
  const pads=new Map(a.pads.map(p=>[p.pad,p])),leads=new Map(a.leads.map(p=>[p.pin,p]));
  const byPin=new Map(),byWire=new Map();
  for(const i of issues){
    const targeted=multi&&i.wires?.length,index=targeted?byWire:byPin;
    for(const id of (targeted?i.wires:i.pins)){
      if(!index.has(id))index.set(id,new Set());
      index.get(id).add(i.originalCode||i.code);
    }
  }
  const csvAtom=v=>typeof v==='number'?String(v):'"'+String(v??'').replaceAll('"','""')+'"';
  for(const w of geometry.wires){
    const pad=pads.get(w.pad),lead=leads.get(w.pin);
    const windowFields=project.oa?.windows?[w.x1,w.y1,w.window?.orient,w.window?(w.window.code||'OK'):'WINDOW_UNRESOLVED']:[];
    const start=multi?[w.wire,w.windowId,w.primaryPin,w.leadDx,w.leadDy,project.die?w.window?.x:w.x1,project.die?w.window?.y:w.y1,w.window?.orient]:[];
    const codes=new Set([...(byPin.get(w.pin)||[]),...(byWire.get(w.wire)||[])]);
    rows.push([...start,w.ports.join('|'),w.pad,pad?.cell,w.pin,pad?.side,pad?.x,pad?.y,w.x2,w.y2,w.length,bondAngleForFile(w.angle),w.crossings,
      pad?.locked,pad?.source,lead?.source,[...codes].join('|'),...windowFields,...(project.die?[w.x1,w.y1]:[])].map(csvAtom).join(','));
  }
  return {'bonding.svg':bondingSVG(project,geometry,issues)+'\n','bonding.csv':rows.join('\r\n')+'\r\n',
    'cells.csv':asicCSV('cells',a.cells),'pads.csv':asicCSV('pads',a.pads),'leads.csv':asicCSV('leads',a.leads)};
}
