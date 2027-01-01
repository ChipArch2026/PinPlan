const palette={io:'#43d3b1',clock:'#87b8ff',analog:'#c0a3f6',power:'#f2c46e',ground:'#f2c46e',reserved:'#86999f',idle:'#53676e',error:'#ff776e',unknown:'#ffa449'};
const labels={io:'数字 IO',clock:'时钟',analog:'模拟',power:'电源',ground:'地',reserved:'保留'};
const role=p=>!p.direction ? labels[p.kind] : ({input:'IN',output:'OUT',inout:'I/O'})[p.direction];
const volt=v=>v!==undefined && v!=='' ? v+' V':'—';
const assignments=id=>users.get(id)||[];
const pinTaken=id=>users.has(id)||wireUse.has(id);
const pinOwner=id=>assignments(id).map(p=>p.name).join(' / ')||(wireUse.has(id)?'打线占用 · '+wireUse.get(id).join(' / '):'');
function layoutOptions(){
  const pins=project.pins;
  const bga=pins.length && pins.every(p=>/^[A-Z]{1,2}[1-9]\d{0,2}$/.test(p.pin));
  const nx=new Set(pins.map(p=>p.pin.replace(/^[A-Z]+/,''))).size;
  const ny=new Set(pins.map(p=>p.pin.replace(/\d+$/,''))).size;
  const edge=pins.length>=8 && pins.length%4===0 && pins.every(p=>/^[1-9]\d*$/.test(p.pin)&& +p.pin<=pins.length);
  const types=[];
  if(bga && Math.max(nx,ny)<=Math.min(nx,ny)*3) types.push(['bga','BGA 球位']);
  if(edge && pins.length<=256) types.push(['edge','四边逆时针']);
  types.push(['list','按表序排列']);
  if(bga&&!types.some(t=>t[0]==='bga')) types.push(['bga','按球位标签排列']);
  if(edge&&pins.length>256) types.push(['edge','四边逆时针']);
  if(!types.some(t=>t[0]===layout)) layout=types[0][0];
  $('#layout').innerHTML=options(types,layout);
}
function getDiagram(){
  const n=project.pins.length;
  if(!n) return '<button data-a="import">'+icon('import')+'导入封装表</button>';
  let cols=Math.ceil(Math.sqrt(n)),rows=Math.ceil(n/cols),axes='',body='';
  const sides=layout==='edge', bga=layout==='bga';
  const step=42, pad=23;
  const txt=(x,y,v,color='#546c70',sz=13)=>`<text x="${x}" y="${y}" fill="${color}" font-size="${sz}" font-weight="600">${esc(v)}</text>`;
  let rowLabels,colLabels;
  if(bga){
    const unique=list=>Array.from(new Set(list));
    rowLabels=unique(project.pins.map(p=>p.pin.replace(/\d+$/,''))).sort((a,b)=>a.length-b.length||a.localeCompare(b));
    colLabels=unique(project.pins.map(p=>p.pin.replace(/^[A-Z]+/,''))).sort((a,b)=>+a-+b);
    cols=colLabels.length;rows=rowLabels.length;
  }
  if(sides) cols=rows=n/4+2;
  const w=cols*step,h=rows*step;
  if(bga){
    for(const [i,l] of rowLabels.entries()) axes+=txt(-17,step*(i+.5),l);
    for(const [i,l] of colLabels.entries()) axes+=txt(step*(i+.5),-17,l);
  }
  const edge=sides ? 33:0;
  let chip=`<rect x="${edge}" y="${edge+4}" width="${w-2*edge}" height="${h-2*edge}" rx="14" fill="#132529" opacity=".22"/>
  <rect x="${edge}" y="${edge}" width="${w-2*edge}" height="${h-2*edge}" rx="14" fill="url(#surface)" stroke="#192e32" stroke-width="1.5"/>
  <rect x="${edge+4}" y="${edge+4}" width="${w-2*edge-8}" height="${h-2*edge-8}" rx="11" stroke="#71878b" stroke-width=".8" opacity=".5" fill="none"/>`;
  if(bga)chip+='<path d="M-23 -7v-14h14Z" fill="#147a68"/>';
  if(sides) chip+=`<circle cx="55" cy="55" r="6" fill="#91acae"/>`+txt(w/2,h/2-9,n+' PINS','#eef6f5',Math.min(31,w/8))+txt(w/2,h/2+20,'TOP VIEW','#acc0c0',14);
  for(const [i,p] of project.pins.entries()){
    let a=i%cols,b=Math.floor(i/cols),rot=0;
    if(bga){const [,r,c]=p.pin.match(/^([A-Z]+)(\d+)$/);a=colLabels.indexOf(c);b=rowLabels.indexOf(r)}
    if(sides){
      const k=n/4,d=(+p.pin-1)%k+1,side=Math.floor((+p.pin-1)/k);
      [a,b]=[[0,d],[d,k+1],[k+1,k+1-d],[k+1-d,0]][side];rot=side%2*90;
    }
    const x=(a+.5)*step,y=(b+.5)*step;
    const used=pinTaken(p.pin), status=pinMarks.get(p.pin);
    const color=palette[status || (used||p.kind==='reserved'?p.kind:'idle')];
    const active=selectedPin===p.pin;
    const tag=p.kind==='reserved'?'×':status==='error'?'!':status==='unknown'?'?':p.polarity||'';
    const ring=active?'#fff':'#10292e';
    const contact=sides?`<rect class="contact" transform="rotate(${rot})" x="-19" y="-13" width="38" height="26" rx="4" fill="${color}" stroke="${ring}" stroke-width="${active?3:1}"/>`:
      `<circle r="14" fill="#13282d"/><circle class="contact" r="12" fill="${color}" stroke="${active?'#fff':'#ffffff32'}" stroke-width="${active?2:1}"/>`;
    body+=`<g class="pin" data-pin="${i}" role="button" aria-label="${esc(p.pin+' '+pinOwner(p.pin))}" tabindex="${n>150&&!active?-1:0}" transform="translate(${x} ${y})">
    <rect x="-20" y="-20" width="40" height="40" fill="transparent"/>
    ${active&&!sides?'<circle r="17.5" fill="none" stroke="#fff" stroke-width="1.6"/>':''}${contact}
    ${bga?txt(0,.3,tag,'#152f34',tag==='!'?17:12):txt(0,.2,p.pin.length>5?'…':p.pin,!used&&p.kind!=='reserved'?'#fff':'#162c32',p.pin.length>3?8:11)}</g>`;
  }
  return `<svg class="package" viewBox="${-pad-6} ${-pad-6} ${w+pad*2+9} ${h+pad*2+9}" aria-label="管脚排列示意" data-width="${w+54}" data-height="${h+54}"><defs><linearGradient id="surface" x2="0.9" y2="1"><stop stop-color="#314950"/><stop offset="1" stop-color="#1b3036"/></linearGradient></defs>${axes}${chip}${body}</svg>`;
}
function drawMap(){
  $('#map').innerHTML=getDiagram();
  $('.legend').innerHTML=[['io','数字 IO'],['clock','时钟'],['analog','模拟'],['power','电源/地'],['idle','空闲'],['reserved','保留'],['error','冲突'],['unknown','待定']].filter(([key])=>key!=='unknown'||[...pinMarks.values()].includes(key)).map(([key,title])=>`<span><i style="background:${palette[key]}"></i>${title}</span>`).join('');
  const p=pinById.get(selectedPin);
  if(p){
    const names=pinOwner(p.pin)||(p.kind==='reserved'?'保留':'空闲');
    const desc=[p.pad,labels[p.kind],p.bank&&'Bank '+p.bank,p.voltage&&volt(p.voltage)].filter(Boolean).join(' · ');
    $('#detail').innerHTML=`<span class="pinTag ellipsis">${esc(p.pin)}</span><div><div class="ellipsis" title="${esc(names)}"><b>${esc(names)}</b></div><small class="ellipsis" title="${esc(desc)}">${esc(desc)}</small></div><button data-a="pinEdit" class="link">${icon('edit',15)}编辑管脚</button>`;
  }else $('#detail').innerHTML=`<small>${project.pins.length?'点击图中管脚可定位端口，点击表中管脚号可改绑。':'导入封装表，或在「封装管脚」中逐个添加。'}</small>`;
}
function pinInfo(i){
 const p=project.pins[i];
 return [p.pin+'  ·  '+labels[p.kind]+(p.bank?'  ·  Bank '+p.bank:''),[p.pad,p.voltage&&volt(p.voltage),p.standards,p.pair&&p.pair+' '+p.polarity].filter(Boolean).join('  ·  '),pinOwner(p.pin)||(p.kind==='reserved'?'保留':'空闲')].filter(Boolean).join('\n');
}
