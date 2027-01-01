// Separate coordinate frames. Don't draw a copper connection between boards.
// Stored geometry is integral nanometres in KiCad's downwards-Y board frame.
function ioPCBCopper(gpio=22,carrier='qfn22',back=()=>ioPCB()){
 ppPCBUI.checked(({copper,lands,demo})=>{
  const {btn,strip,table,row}=ppElectricalUi;
  const labels={qfn22:'QFN 2.2',wlcspA2:'WLCSP A2',qfn32:'QFN 3.2',demo:'TT123 2.2.6'};
  const names=['F.Cu','B.Cu'],colors=['#fa995b','#55c4ed'];
  let layer=-1;
  const mm=(n,d=3)=>Number((n/1e6).toFixed(d));
  function draw(key,t,mode){
   const parts=lands.boards[key],src=parts[t.start],dst=parts[t.end];
   const coords=[t.startPoint,t.endPoint,...t.route.flatMap(([,a,b,c,d])=>[[a,b],[c,d]])];
   const xs=coords.map(c=>c[0]),ys=coords.map(c=>c[1]);
   const xmin=Math.min(...xs),xmax=Math.max(...xs),ymin=Math.min(...ys),ymax=Math.max(...ys);
   const full=[(xmin+xmax)/2,(ymin+ymax)/2];
   const [cx,cy]=mode==='start'?t.startPoint:mode==='end'?t.endPoint:mode==='turn'?(t.viaPoints[0]||t.throughPads.map(v=>[v.x,v.y])[0]||full):full;
   const scale=mode==='all'?Math.max((xmax-xmin+1800000)/415,(ymax-ymin+1800000)/200,9000):24000;
   const x=n=>(n-cx)/scale+244,y=n=>(n-cy)/scale+132;
   const fits=i=>layer===-1||layer===i;
   const circle=(a,b,r,fill)=>`<circle cx="${x(a)}" cy="${y(b)}" r="${r/scale}" fill="${fill}"/>`;
   const pad=([a,b],p,c)=>`<rect x="${x(a-p.width/2)}" y="${y(b-p.height/2)}" width="${p.width/scale}" height="${p.height/scale}" rx="${p.radius/scale}" fill="${c}"/>`;
   let ink='';
   for(const i of [1,0])if(fits(i)){
    ink+='<g fill="none" stroke="'+colors[i]+'" stroke-linecap="round">';
    for(const [j,a,b,c,d,w] of t.route)if(i===j)ink+=`<path stroke-width="${w/scale}" d="M${x(a)} ${y(b)}L${x(c)} ${y(d)}"/>`;
    ink+='</g>';
    for(const [j,a,b,w,h,u,v] of t.faceRings)if(j===i)ink+=pad([a,b],{width:w,height:h,radius:Math.min(w,h)/2},colors[i])+circle(a,b,Math.min(u,v)/2,'#0e242e');
    for(const [point,p] of [[t.startPoint,src],[t.endPoint,dst]])if(p.layers.includes(names[i]))ink+=pad(point,p,colors[i]);
   }
   for(const [a,b,d,h] of [...t.viaPoints,...t.throughPads.map(p=>[p.x,p.y,p.diameter,p.drill])])ink+=circle(a,b,d/2,'#fee69e')+circle(a,b,h/2,'#0e242e');
   for(const [point,p,letter] of [[t.startPoint,src,'A'],[t.endPoint,dst,'B']]){
    if(layer!==-1&&!p.layers.includes(names[layer]))continue;
    const [a,b]=point;
    if(p.drill)ink+=circle(a,b,p.drill/2,'#0e242e');
    const px=x(a),py=y(b),dir=px>244?-1:1,oy=py>132?-1:1;
    const dx=Math.max(15,p.width/scale/2+6),dy=Math.max(15,p.height/scale/2+6);
    ink+=`<g stroke="#cfe4e5" stroke-width="1"><path d="M${px} ${py}l${dir*dx} ${oy*dy}"/><circle cx="${px+dir*dx}" cy="${py+oy*dy}" r="9" fill="#153642"/></g><text x="${px+dir*dx}" y="${py+oy*dy+4}" text-anchor="middle" fill="#f3fbfc" font-size="12">${letter}</text>`;
   }
   const len=[.1,.2,.5,1,2,5,10,20,50].filter(n=>n*1e6/scale<80).at(-1)||.1;
   const hasLayer=layer===-1||t.layers.includes(names[layer])||[src,dst].some(p=>p.layers.includes(names[layer]));
   return `<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${esc(labels[key]+' · '+t.start+' 至 '+t.end)}" viewBox="0 0 488 268">
    <defs><pattern id="grid${key}" width="22" height="22" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r=".75" fill="#43606a"/></pattern></defs>
    <rect width="488" height="268" fill="#102c37"/><rect width="488" height="268" fill="url(#grid${key})"/>
    ${ink}<g fill="#bed6df" font-size="11"><path stroke="#bed6df" stroke-width="1.5" d="M16 249v4h${len*1e6/scale}v-4"/><text x="${24+len*1e6/scale}" y="256">${len} mm</text>
    <text x="472" y="256" text-anchor="end">${esc(layer===-1?'F.Cu + B.Cu':names[layer])}</text></g>
    ${hasLayer?'':'<text x="244" y="130" text-anchor="middle" fill="#cfdee3">此面没有选中路径</text>'}</svg>`;
  }
  function card(key,t){
   const p=lands.boards[key],hops=t.vias+t.throughPads.length;
   return `<section class="pcCuCard">
    <div class="eeTop"><div><h3>${esc(labels[key])}</h3><span>${esc(t.net)}</span></div>
    <select data-zoom="${key}" aria-label="${esc(labels[key])} 视野">${options([['all','全路径'],['start','放大 A'],['end','放大 B'],...(hops?[['turn','首处换层']]:[])],'all')}</select></div>
    <div id="pcCu_${key}" class="pcVector">${draw(key,t,'all')}</div>
    <div class="pcPins"><div><span>A　${esc(p[t.start].layers.join(' / '))}</span><b>${esc(t.start)}</b></div><i>→</i>
    <div><span>B　${esc(p[t.end].layers.join(' / '))}</span><b>${esc(t.end)}　${esc(t.endFunction)}</b></div></div>
    <p>${t.segments} 段　·　${t.vias} 个换层过孔　·　中心线 ${mm(t.copperLengthNm)} mm</p>
    ${t.throughPads.length?'<p>通过镀通焊盘 '+esc(t.throughPads.map(p=>p.name).join('、'))+' 换层。</p>':''}
    ${t.faceRings.length?'<p>路径用到同层孔环，未在该处换层。</p>':''}
    ${t.endcaps?.length?'<p>圆形线帽铜面重叠，中心线端点有 18.948 µm 间隔。</p>':''}
    <details><summary>同网端子与分段坐标</summary><p>${esc(t.terminals.join('、'))}</p>
    ${t.bridges.length?'<p>另有铜焊桥跨网到 '+esc(t.bridges.join('、'))+'，不继续穿过电阻。</p>':''}
    ${table(['层','起点 mm','终点 mm','宽 µm'],t.route.map(([i,a,b,c,d,w])=>row([names[i],mm(a,6)+', '+mm(b,6),mm(c,6)+', '+mm(d,6),w/1000])).join(''))}
    </details></section>`;
  }
  const route=key=>copper.boards[key].rows.find(t=>t.gpio===gpio);
  function paint(){
   const a=route(carrier),b=route('demo'),match=carrier!=='qfn32',g=demo.gpio.find(t=>t.gpio===gpio);
   $('#pcCuIntro').innerHTML=strip([['原板用户端口',esc(g.userPort||'管理 / 其他')],['载板端点',esc(a.end)],['底板入口',esc(b.start)],['底板同网端子',b.terminals.length]]);
   $('#pcCuPair').innerHTML=match?`<span>${esc(a.start)}　→　${esc(a.end)}</span><b>旧版配对</b><span>${esc(b.start)}　→　${esc(b.end)}</span>`:
    '<span>3.2 的连接器分配已变化。下方按同一 GPIO 编号对照两块独立板，不能按旧表装配。</span>';
   $('#pcCuPair').classList.toggle('pcMismatch',!match);
   $('#pcCuCards').innerHTML=card(carrier,a)+card('demo',b);
   for(const el of modal.querySelectorAll('[data-zoom]'))el.onchange=()=>{
    const k=el.dataset.zoom;$('#pcCu_'+k).innerHTML=draw(k,route(k),el.value);
   };
   for(const el of modal.querySelectorAll('[data-a="pcCuLayer"]'))el.setAttribute('aria-pressed',+el.dataset.layer===layer?'true':'false');
   $('#pcCuGPIO').value=String(gpio);
   $('#pcCuLegend').textContent='同网端子　'+b.terminals.join('、')+(b.bridges.length?'　·　另有铜焊桥跨网至 '+b.bridges.join('、')+'，未跨越电阻。':'');
  }
  show('实板铜线 · 四张固定板图',`<div class="ppElec pcRoot" id="pcCopper">
   <div class="eeTop"><div class="eeActions"><select id="pcCuBoard" aria-label="载板版本">${options(Object.entries(labels).slice(0,3),carrier)}</select>
    ${btn('pcCuStep','上一条','data-step="-1"')}<select id="pcCuGPIO" aria-label="选择 GPIO">${options(demo.gpio.map(t=>[String(t.gpio),'GPIO '+t.gpio+'　'+t.net]),String(gpio))}</select>${btn('pcCuStep','下一条','data-step="1"')}</div>
    <div class="eeActions">${btn('pcCuHelp','板级核对')+btn('pcCuBack','返回')}</div></div>
   <div id="pcCuIntro"></div>
   <div class="eeTop"><div class="pcCases">${btn('pcCuLayer','两面','data-layer="-1"')+btn('pcCuLayer','正面 F.Cu','data-layer="0"')+btn('pcCuLayer','背面 B.Cu','data-layer="1"')}</div>
    <div class="pcLegend"><span>正面</span><span>背面</span><span>换层</span></div></div>
   <div id="pcCuPair"></div><div class="pcCuGrid" id="pcCuCards"></div>
   <p id="pcCuLegend"></p>
   <p>每板独立缩放，板坐标向右、向下为正。只绘制选定路径与两端焊盘，换层点保留孔环。中心线长度不含垂直孔高、焊盘内转移及连接器。 </p>
   <div class="eeTop"><div><b>4 块板 · 152 条主路径 · 221 对同网端子</b></div><div class="eeActions">${btn('pcCuCSV','路径表 CSV')+btn('pcCuJSON','当前几何 JSON')}</div></div>
   <p>结果来自所列版本的板图铜面重建，未验证装配、开关状态、串阻电气、阻抗、回流或实物。导入自己的板图时只读取端子与网络声明。</p>
  </div>`,{
   pcCuStep:el=>{gpio=(gpio+38+Number(el.dataset.step))%38;paint()},
   pcCuLayer:el=>{layer=Number(el.dataset.layer);paint()},
   pcCuBack:back,pcCuHelp:()=>ioPCBCase(carrier,()=>ioPCBCopper(gpio,carrier,back)),
   pcCuCSV:()=>download('pcb-copper.csv',pcbCopperFiles(copper)['pcb-copper.csv']),
   pcCuJSON:()=>{
    const extract=k=>({key:k,source:copper.sources[k],path:route(k),lands:[route(k).start,route(k).end].map(name=>({name,...lands.boards[k][name]}))});
    download('pcb-gpio-'+gpio+'.json',JSON.stringify({schema:'pinplan-pcb-copper-selection/1',gpio,frame:copper.frame,units:copper.units,layers:copper.layers,
     scope:copper.scope,legacyPair:carrier!=='qfn32',approved:false,boards:[extract(carrier),extract('demo')]},null,2)+'\n');
   }
  },'','','large');
  $('#pcCuGPIO').onchange=e=>{gpio=Number(e.target.value);paint()};
  $('#pcCuBoard').onchange=e=>{carrier=e.target.value;paint()};
  paint();
 });
}
