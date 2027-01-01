// Separate local geometry from the upper-layer-only baseline.
function ioSupplyReview(mode='core',choice=0,detail=0){
 const d=ppChipLayout,ring=ppQRails,core=ppCorePaths;
 const a=reviewSupplyPaths(d,ppChipProfiles,core,ring),s=a.summary;
 const um=n=>(n/1000).toFixed(3);
 const xy=p=>'('+um(p[0])+', '+um(p[1])+')';
 const buttons=(list,current,action)=>list.map(([k,label])=>`<button class="mini ${k===current?'tint':''}" data-a="${action}" data-key="${k}" aria-pressed="${k===current}">${esc(label)}</button>`).join('');
 const rows=(cols,items)=>`<div class="ioScroll"><table id="supplyRows"><thead><tr>${cols.map(c=>'<th>'+esc(c)+'</th>').join('')}</tr></thead><tbody>${items.map(t=>'<tr>'+t.map(c=>'<td>'+esc(c)+'</td>').join('')+'</tr>').join('')}</tbody></table></div>`;
 function low(){
  const p=core.paths[choice],t=a.paths[choice],names=['M1','M2','M3','M4'],colors=['#067b6c','#8861af','#be7316','#3c6499'];
  const layer=r=>r[1]===20?names[r[0]-68]:'VIA'+(r[0]-67);
  const title=(q,i)=>q.net+' · 测点 '+(i+1);
  function plot(){
   const cut=p.rects[detail===1?1:11],cx=(cut[2]+cut[4])/2,cy=(cut[3]+cut[5])/2;
   const box=detail?[cx-6500,cy-4000,cx+6500,cy+4000]:core.window;
   const [l,b,r,h]=box,scale=488/(r-l),x=v=>16+(v-l)*scale,y=v=>14+(h-v)*scale;
   const sorted=p.rects.map((v,i)=>({v,i})).sort((a,b)=>(b.v[1]===20)-(a.v[1]===20)||b.v[0]-a.v[0]);
   const shapes=sorted.map(({v:q,i})=>{
    const [z,type,u,v,U,V,idx]=q;
    if(u>=r||U<=l||v>=h||V<=b)return '';
    const X=x(Math.max(u,l)),Y=y(Math.min(V,h)),w=(Math.min(U,r)-Math.max(u,l))*scale,H=(Math.min(V,h)-Math.max(v,b))*scale;
    return `<rect x="${X}" y="${Y}" width="${w}" height="${H}" fill="${type===44?'#172d33':colors[z-68]}" fill-opacity="${type===44?1:.76}" stroke="${type===44?'#fff':colors[z-68]}" stroke-width="${detail ? .75 : .22}"><title>${i+1} · ${layer(q)} · BOUNDARY ${idx}</title></rect>`;
   }).join('');
   const mark=(probe,label,c)=>{
    const nx=x(probe[1]),ny=y(probe[2]);
    return `<circle cx="${nx}" cy="${ny}" r="5" stroke="white" stroke-width="2" fill="${c}"/><text x="${nx}" y="${ny+(ny<58?23:-12)}" text-anchor="${nx>421?'end':nx<96?'start':'middle'}" fill="${c}" font-weight="700" font-size="15" paint-order="stroke" stroke="#f6fafb" stroke-width="4">${label}</text>`;
   };
   return `<svg viewBox="0 0 520 ${(h-b)*scale+30}" role="img" aria-label="${p.net} 实际低层通路"><rect x="16" y="14" width="488" height="${(h-b)*scale}" fill="#f3f8f8" stroke="#c6d9dc"/>${shapes}${detail?'':mark(p.start,'原测点','#a83a1f')+mark(p.anchor,'已核锚点','#075c52')}</svg>`;
  }
  return `<div class="ioTools ioChipTabs">${buttons(core.paths.map((t,i)=>[i,title(t,i)]),choice,'ioSupplyPick')}</div>
  <div class="ioEvidenceSplit"><div class="ioEvidenceFigure">${plot()}
  <div class="ioLegend">${names.map((n,i)=>'<span><i style="background:'+colors[i]+'"></i>'+n+'</span>').join('')}<span><i style="background:#172d33"></i>切孔</span></div>
  <div class="ioTools ioChipTabs">${buttons([[0,'250 × 150 µm'],[1,'放大起点孔列'],[2,'放大锚点孔列']],detail,'ioSupplyDetail')}</div></div>
  <div><h3>${esc(title(p,choice))} · 经 M1 接回供电</h3>
  <p>整片 M4 测点 ${xy(p.start.slice(1))} µm，经 7 个金属矩形、6 个切孔到达 M4 锚点 ${xy(p.anchor.slice(1))} µm。</p>
  <p>锚点与外部焊盘 ${xy(p.external.slice(1))} µm 同属上层分量 ${p.external[3]}。M1 横条的 Y 范围为 ${um(t.m1[1])} 到 ${um(t.m1[3])} µm。</p>
  <div class="note">原提取只含 M3–M5，确认 ${s.upperMatched} / ${s.core}。在局部窗口加入 M2 仍不足，加入 M1 后补齐 3 条通路。图中只画本条路径，重叠孔列逐层见下表。</div></div></div>
  <h3>原始图形和核对顺序 · 整片坐标 µm</h3>
  ${rows(['序号','层','左下角','右上角','原始 BOUNDARY'],p.rects.map((r,i)=>[i+1,layer(r),xy(r.slice(2)),xy(r.slice(4)),r[6]]))}`;
 }
 function extra(){
  const r=ring.rails[choice],measured=a.rails[choice],contact=measured.contacts.find(t=>t.gpio===detail);
  const profile=ppChipProfiles.rows.find(t=>t.gpio===detail),ins=d.instances[contact.index];
  const order=ring.order,pos=order.indexOf(contact.index);
  const color=choice?'#6655ad':'#087b70';
  const scale=420/80000,x=v=>36+v*scale,y=v=>103-(v-r.label[1])*scale;
  const master=r.masters.find(m=>m.master===ins.master);
  const shapes=master.shapes.map((q,i)=>{
   const pts=[];for(let j=0;j<q.length;j+=2)pts.push(x(q[j])+','+y(q[j+1]));
   return '<polygon points="'+pts.join(' ')+'" fill="'+color+'" fill-opacity=".72" stroke="'+color+'" stroke-width=".8"><title>M4 · 图形 '+(i+1)+'</title></polygon>';
  }).join('');
  const ref=j=>d.instances[order[(pos+j+order.length)%order.length]];
  return `<div class="ioTools ioChipTabs">${buttons(ring.rails.map((q,i)=>[i,q.terminal]),choice,'ioSupplyPick')}</div>
  <div class="ioEvidenceSplit"><div class="ioEvidenceFigure"><label class="field">按管脚查看 M4 标签<select id="qrGpio">${options(ppChipProfiles.rows.map(g=>[String(g.gpio),'GPIO '+g.gpio+'　·　'+g.ball+'　·　'+g.side]),String(detail))}</select></label>
  <svg viewBox="0 0 494 184" role="img" aria-label="未经旋转的主单元 M4 标签与条带"><rect x="36" y="34" width="420" height="122" fill="#f3f8f8" stroke="#c6d9dc"/>
  <text x="36" y="22" font-size="14" fill="#385662">${esc(r.terminal)} · M4 71/20</text>${shapes}
  ${r.baseLabels.map(([u,v])=>`<circle cx="${x(u)}" cy="${y(v+ring.baseOffset[1])}" r="3.9" fill="#ffcd5c" stroke="#292959"/>`).join('')}
  <path d="M${x(r.label[0])},${y(r.label[1])} l-18,-36 h-39" fill="none" stroke="#8c341f" stroke-width="1.5"/><circle cx="${x(r.label[0])}" cy="${y(r.label[1])}" r="4.3" fill="#aa4426" stroke="white"/>
  <text x="${x(r.label[0])-63}" y="68" text-anchor="end" font-size="14" fill="#8c341f">包装宏标签</text>
  <text x="36" y="176" font-size="13" fill="#40596b">0</text><text x="456" y="176" font-size="13" text-anchor="end" fill="#40596b">80 µm</text></svg>
  <p>图为未旋转的局部主单元。黄色为底层标签，红色为包装宏标签。实测探点坐标采用实例的 ${ins.orient} 朝向。</p></div>
  <div><h3>GPIO${detail} · ${esc(profile.ball)} · ${esc(ins.name)}</h3><p>环上标签 ${xy([contact.x,contact.y])} µm，距芯片边缘 ${um(r.inset)} µm。</p>
  <p>门级 <b>${esc(r.gateNet)}</b><br>DEF <b>${esc(r.defNet)}</b></p>
  <p>前一实例 ${esc(ref(-1).name)}<br>后一实例 ${esc(ref(1).name)}</p>
  <div class="note">本轨 ${measured.masters} 种主单元，${measured.seams} 处接缝。复核了方向相反的接缝中心和 200 nm 宽的公共条带。Q 轨与普通 VDDIO、VSSIO 分列，请点「整片接入」复核外接路径。</div></div></div>
  <h3>独立 chip_io 的 38 个端子 · 整片原点坐标 µm</h3>
  ${rows(['GPIO','实例','方向','标签 X','标签 Y'],measured.contacts.map(t=>[t.gpio,d.instances[t.index].name,d.instances[t.index].orient,um(t.x),um(t.y)]))}`;
 }
 show('Caravel · 供电通路复核',`<div class="ioTools ioChipTabs"><button class="mini" data-a="ioSupplyBack">返回分层供电</button>
 ${buttons([['core','内核低层路径'],['rails','附加 Q 轨']],mode,'ioSupplyMode')}
 <button class="mini tint" data-a="ioSupplyTop">整片接入</button><button class="mini" data-a="ioSupplyReport">保存复核结果</button>
 <button class="mini" data-a="ioSupplyRaw">保存本页几何</button></div>
 <div class="ioSiteStat"><div><span>内核标注 · 合并后</span><b>${s.combined} / ${s.core}</b></div>
 <div><span>独立环内 Q 轨端子</span><b>${s.extra} / 76</b></div><div><span>整片上层外接</span><b>另页复核</b></div></div>
 ${mode==='core'?low():extra()}<div class="note">${a.revision.slice(0,12)} · 表中只记录有路径的点。尚未排除其他短接，未验证电流承载、噪声、ESD 或整片工艺规则。</div>`,{
  ioSupplyTop:()=>ioUpperSupply(),ioSupplyBack:()=>ioChipReview(),ioSupplyMode:b=>ioSupplyReview(b.dataset.key),
  ioSupplyPick:b=>ioSupplyReview(mode,+b.dataset.key,mode==='rails'?detail:0),
  ioSupplyDetail:b=>ioSupplyReview(mode,choice,+b.dataset.key),
  ioSupplyReport:()=>download('supply-audit.json',JSON.stringify(a,null,2)+'\n'),
  ioSupplyRaw:()=>download(mode==='core'?'caravel-core-paths.json':'caravel-q-rails.json',JSON.stringify(mode==='core'?core:ring,null,2)+'\n')
 },'','','large');
 if(mode==='rails')$('#qrGpio').onchange=e=>ioSupplyReview(mode,choice,+e.target.value);
}

function ioUpperSupply(scope='whole'){
 const base=reviewSupplyPaths(ppChipLayout,ppChipProfiles,ppCorePaths,ppQRails);
 const a=reviewUpperSupply(ppChipLayout,base,ppUpperQ),group=a[scope];
 const all=scope==='whole',cols=['Q 轨','主网','本层分量','GPIO 数','外部标注','M5 中心 µm'];
 const items=group.rails.flatMap(t=>(t.ports.length?t.ports:[null]).map(p=>[
  t.terminal,t.linked,t.component,t.contacts,p?.name??'本层未取点',p?'('+(p.x/1000).toFixed(3)+', '+(p.y/1000).toFixed(3)+')':'—'
 ]));
 function map(){
  const X=x=>50+x*.000089,Y=y=>478-y*.000089;
  const colors=['#067563','#6754a8'];
  const dots=group.rails.map((r,j)=>{
   const q=base.rails.find(t=>t.terminal===r.terminal);
   const contacts=q.contacts.map(t=>`<circle cx="${X(t.x)}" cy="${Y(t.y)}" r="${j?2.45:4.7}" fill="${colors[j]}" stroke="#fff" stroke-width=".5"><title>${r.terminal} · GPIO${t.gpio}</title></circle>`).join('');
   const ports=r.ports.map(t=>{
    const x=X(t.x),y=Y(t.y),dx=x<180?14:-14,dy=y<55?23:y>440?-12:5;
    return `<rect x="${x-6}" y="${y-6}" width="12" height="12" rx="1" fill="${colors[j]}" stroke="white"/><text x="${x+dx}" y="${y+dy}" text-anchor="${dx>0?'start':'end'}" font-size="15" font-weight="700" fill="${colors[j]}" paint-order="stroke" stroke="#fff" stroke-width="4">${esc(t.name)}</text>`;
   }).join('');
   return contacts+ports;
  }).join('');
  return `<svg viewBox="0 0 420 500" role="img" aria-label="上层测点分布，圆点为 GPIO 端子，方点为外部焊盘">
  <rect x="50" y="${Y(5188000)}" width="${3588000*.000089}" height="${5188000*.000089}" stroke="#b3c9ce" fill="#f3f8f8"/>
  ${dots}<g text-anchor="middle" fill="#264856"><text x="210" y="216" font-size="21" font-weight="700">${esc(group.root)}</text>
  <text x="210" y="242" font-size="15">M3 – M5 · ${group.components} 个分量</text>
  <text x="210" y="270" font-size="14">圆点为 M4 端子</text><text x="210" y="292" font-size="14">${all?'方点为 M5 外部焊盘':'当前不含外部标注'}</text></g></svg>`;
 }
 const button=(k,label)=>`<button class="mini ${scope===k?'tint':''}" data-a="ioUpperScope" data-key="${k}" aria-pressed="${scope===k}">${label}</button>`;
 show('Caravel · Q 轨整片接入',`<div class="ioTools ioChipTabs"><button class="mini" data-a="ioUpperBack">返回附加 Q 轨</button>
 ${button('embedded','仅取嵌入的 chip_io')}${button('whole','整片 caravel')}
 <button class="mini tint" data-a="ioOpenClamps">钳位单元路径</button><button class="mini" data-a="ioUpperReport">保存整片结果</button><button class="mini" data-a="ioUpperRaw">保存取点记录</button></div>
 <div class="ioSiteStat"><div><span>本层实测点</span><b>${group.points.toLocaleString('en-US')}</b></div>
 <div><span>Q 轨端子有通路</span><b>76 / 76</b></div><div><span>本层外部供电标注</span><b>${group.external}</b></div></div>
 <div class="ioEvidenceSplit"><div class="ioEvidenceFigure">${map()}<div class="ioLegend"><span><i style="background:#067563"></i>VDDIO_Q</span><span><i style="background:#6754a8"></i>VSSIO_Q</span></div></div>
 <div><h3>分别接到 IO 电源和地</h3><p>先按 M3、M4、M5 金属及层间切孔提取分量，再核对端子。VDDIO_Q 与 vddio 同分量，VSSIO_Q 与 vssio 同分量。两组彼此分离。</p>
 <p>${all?'6,490 个主网端子、76 个 Q 轨端子和 18 个外部标注均已命中。两条 Q 轨各可追到两个 M5 外部供电标注。':'仅取整片文件中的 PAD 子层次，包含 6,490 个主网端子和 76 个 Q 轨端子。切换到整片查看外部焊盘。'}</p>
 <p>图中显示实际测点，标记尺寸经过放大。两轨间距小，同一管脚的两个端子会重叠。分量编号仅在本层级内可比。</p>
 <div class="note">相同分量只证明存在金属通路。工艺适用性、低层异网短接、噪声、ESD 与电流承载仍需单独验证。</div></div></div>
 <div class="ioScroll"><table id="upperRows"><thead><tr>${cols.map(t=>'<th>'+esc(t)+'</th>').join('')}</tr></thead><tbody>${items.map(row=>'<tr>'+row.map(t=>'<td>'+esc(t)+'</td>').join('')+'</tr>').join('')}</tbody></table></div>
 <p>${all?'同一轨在表中按外部焊盘分行，GPIO 数量不重复累计。':''}归档版本 ${a.revision.slice(0,12)}。</p>`,{
  ioOpenClamps:()=>ioClampReview(),ioUpperScope:b=>ioUpperSupply(b.dataset.key),ioUpperBack:()=>ioSupplyReview('rails'),
  ioUpperReport:()=>download('upper-supply-audit.json',JSON.stringify(a,null,2)+'\n'),
  ioUpperRaw:()=>download('caravel-upper-q.json',JSON.stringify(ppUpperQ,null,2)+'\n')
 },'','','large');
}

function ioClampReview(index=246,side='left',zoom=0){
 const d=ppClampPaths;
 const merged=reviewUpperSupply(ppChipLayout,reviewSupplyPaths(ppChipLayout,ppChipProfiles,ppCorePaths,ppQRails),ppUpperQ);
 const checked=reviewClampBridges(ppChipLayout,ppQRails,merged,d);
 const selected=d.paths.find(t=>t.index===index&&t.side===side);
 const peer=d.paths.find(t=>t.index===index&&t.side!==side);
 const report=checked.paths.find(t=>t.index===index&&t.side===side);
 const ids=[246,586,178,722],f=n=>(n/1000).toFixed(3);
 const choose=(action,list,active)=>list.map(([k,label])=>`<button class="mini ${k===active?'tint':''}" aria-pressed="${k===active}" data-a="${action}" data-key="${k}">${esc(label)}</button>`).join('');
 const xy=([x,y])=>'('+f(x)+', '+f(y)+')';
 const label=q=>q.datatype===44?'VIA3':q.layer===70?'M3':'M4';
 function draw(){
  const target=selected.shapes[zoom===1?2:4].box;
  const cx=(target[0]+target[2])/2,cy=(target[1]+target[3])/2;
  const [l,b,r,h]=zoom?[cx-2800,cy-2400,cx+2800,cy+2400]:[-6500,-6500,81500,86000];
  const scale=Math.min(392/(r-l),375/(h-b)),ox=(428-(r-l)*scale)/2,oy=12;
  const X=x=>ox+(x-l)*scale,Y=y=>oy+(h-y)*scale;
  const rect=(q,color,fillOpacity,title)=>{
   const [x,y,u,v]=q;
   return `<rect x="${X(x)}" y="${Y(v)}" width="${(u-x)*scale}" height="${(v-y)*scale}" fill="${color}" fill-opacity="${fillOpacity}" stroke="${color}" stroke-width=".8"><title>${esc(title)}</title></rect>`;
  };
  const path=(p,highlight)=>{
   const m=p.shapes[3],poly=m.polygon.map(([x,y])=>X(x)+','+Y(y)).join(' ');
   return `<g opacity="${highlight?1:.27}"><polygon points="${poly}" fill="#bcd8e4" stroke="#4382a0" stroke-width="1"><title>M3 原始多边形</title></polygon>
   ${rect(m.box,'#487a9c',.48,'M3 内含矩形')}
   ${[0,6,1,5,2,4].map(i=>{const s=p.shapes[i];return rect(s.box,s.datatype===44?'#2e2039':i<3?'#007769':'#bf7222',s.datatype===44?1:.72,label(s)+' · '+s.ordinal)}).join('')}</g>`;
  };
  const markers=zoom?'':[['qPoint','Q 轨','#00695d'],['mainPoint','主轨','#9c5413'],['tapPoint','M3 测点','#365d86']].map(([key,title,c])=>{
   const [u,v]=selected[key],x=X(u),y=Y(v),left=side==='left';
   return `<circle cx="${x}" cy="${y}" r="4.3" stroke="#fff" fill="${c}" stroke-width="1.6"/>
   <text x="${x+(left?10:-10)}" y="${y+4}" text-anchor="${left?'start':'end'}" fill="${c}" font-weight="700" font-size="15" paint-order="stroke" stroke="#fff" stroke-width="4">${title}</text>`;
  }).join('');
  return `<svg viewBox="0 0 428 402" role="img" aria-label="钳位主单元内的两条实际金属通路">
  <defs><clipPath id="clipClamp"><rect x="${ox}" y="${oy}" width="${(r-l)*scale}" height="${(h-b)*scale}"/></clipPath></defs>
  <rect x="${ox}" y="${oy}" width="${(r-l)*scale}" height="${(h-b)*scale}" fill="#f3f8f8" stroke="#bfd3db"/>
  <g clip-path="url(#clipClamp)">${path(peer,false)}${path(selected,true)}</g>${markers}</svg>`;
 }
 const list=selected.shapes.map((q,i)=>`<tr><td>${i+1}</td><td>${label(q)}${q.derived?' 内含矩形':''}</td><td>${xy(q.box)}</td><td>${xy(q.box.slice(2))}</td><td>${esc(q.cell)}</td><td>${q.ordinal}</td></tr>`).join('');
 show('Caravel · 钳位单元内的供电路径',`<div class="ioTools ioChipTabs"><button class="mini" data-a="ioClampBack">返回整片接入</button>
 ${choose('ioClampInstance',ids.map(k=>[k,ppChipLayout.instances[k].name.replace('mgmt_','').replace('_hvclamp_pad','')]),index)}
 <button class="mini" data-a="ioClampReport">保存路径复核</button><button class="mini" data-a="ioClampRaw">保存局部几何</button></div>
 <div class="ioSiteStat"><div><span>钳位实例</span><b>${checked.summary.instances}</b></div><div><span>左右通路</span><b>${checked.summary.paths}</b></div><div><span>VIA3 切孔</span><b>${checked.summary.cuts}</b></div></div>
 <div class="ioEvidenceSplit"><div class="ioEvidenceFigure">
 <div class="ioTools ioChipTabs">${choose('ioClampSide',[['left','主单元左端'],['right','主单元右端']],side)}</div>
 ${draw()}
 <div class="ioTools ioChipTabs">${choose('ioClampZoom',[[0,'两侧通路'],[1,'Q 轨切孔'],[2,'主轨切孔']],zoom)}</div>
 </div><div><h3>${esc(selected.instance)}</h3><p>${esc(selected.master)} · 实例旋转 ${report.rotation}°</p>
 <p>从绿色 ${selected.terminal} 的 M4 接片，经 VIA3 下到蓝色 M3 导体，再经另一处 VIA3 回到橙色 ${selected.primary.toUpperCase()} 主轨。两个切孔的边长都是 200 nm。</p>
 <p>整片坐标 µm<br>Q 轨 ${xy(report.qPoint)}<br>主轨 ${xy(report.mainPoint)}<br>M3 测点 ${xy(report.tapPoint)}</p>
 <p>原始包装宏第 ${report.assignmentLine} 行将两个端子相连，门级连接和局部金属路径相符。单元左右两端各有一条通路。</p>
 <div class="note">图中是未旋转的主单元局部坐标。深蓝色矩形完全位于原 M3 多边形内，计算时保留边界和凹口。路径证明不包含放电电流或钳位性能。</div></div></div>
 <h3>沿通路的七个图形 · 局部坐标 µm</h3><div class="ioScroll"><table id="clampRows"><thead><tr><th>顺序</th><th>图层</th><th>左下角</th><th>右上角</th><th>来源单元</th><th>原始序号</th></tr></thead><tbody>${list}</tbody></table></div>`,{
  ioClampBack:()=>ioUpperSupply(),ioClampInstance:b=>ioClampReview(+b.dataset.key,side,zoom),
  ioClampSide:b=>ioClampReview(index,b.dataset.key,zoom),ioClampZoom:b=>ioClampReview(index,side,+b.dataset.key),
  ioClampReport:()=>download('rail-bridge-audit.json',JSON.stringify(checked,null,2)+'\n'),
  ioClampRaw:()=>download('caravel-rail-bridges.json',JSON.stringify(d,null,2)+'\n')
 },'','','large');
}


