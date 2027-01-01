// Edit a single record against a snapshot. All input must pass the same
// canonical table parser used by file import. Never infer expected nets
// from observed ones or change another row on a duplicate identifier.
function ioPCBRow(kind,text,pcb,portNames,apply,cancel){
 const {btn}=ppElectricalUi;
 const empty=pcbTableCSV(kind,[]).trim();
 const items=!text.trim()||text.trim()===empty?[]:parsePCBTable(text,kind);
 const target=kind==='targets',pair=kind==='links',name=pair?'配对':target?'端口目标':'信号绑定';
 const label=c=>[c?.board,c?.ref&&c.ref+'.'+c.pin].filter(Boolean).join(' / ');
 const record=t=>pair?label(t.a)+' → '+label(t.b):t.port+'　'+(target?label(t.target):t.pin);
 const selectRow=options([['new','新增'+name],...items.map((t,i)=>[String(i),(i+1)+'　'+record(t)])],'new');
 const root=$('#pcRowBody');
 root.innerHTML=`<div class="eeTop"><div><label>编辑行 <select id="pcRowKey">${selectRow}</select></label></div>
  <div class="eeActions">${btn('pcRowCancel','放弃本行')+btn('pcRowSave','写入草稿','','mini tint')}</div></div>
  <div id="pcRowForm"></div><p id="pcRowHint"></p>`;
 const value=id=>$('#pr'+id).value.trim();
 const field=(id,title,v='',list=[])=>`<label>${esc(title)}<input id="pr${id}" autocomplete="off" value="${esc(v)}" list="prList${id}"></label>
  <datalist id="prList${id}">${list.slice(0,512).map(x=>'<option value="'+esc(x)+'"></option>').join('')}</datalist>`;
 const location=(id,v,preferred)=>field(id+'Board','板号',v?.board||preferred,pcb.boards.map(b=>b.id))+
  field(id+'Ref','位号',v?.ref)+field(id+'Pin','脚号',v?.pin);
 const address=id=>({board:value(id+'Board'),ref:value(id+'Ref'),pin:value(id+'Pin')});
 const index=()=>$('#pcRowKey').value==='new'?-1:Number($('#pcRowKey').value);
 const jsonField=(id,title,v)=>`<label>${title}<textarea id="pr${id}" spellcheck="false" rows="2" placeholder="可留空">${esc(v?JSON.stringify(v):'')}</textarea></label>`;
 const used=new Set(items.map(t=>t.port));
 function paint(){
  const cur=items[index()],first=pcb.device.board,other=pcb.boards.find(b=>b.id!==first)?.id||'';
  const base=pair?location('A',cur?.a,first)+location('B',cur?.b,other):
   field('Port','芯片端口',cur?.port,portNames.filter(p=>!used.has(p)))+
   (target?location('T',cur?.target,first)+field('Net','要求网络，可留空',cur?.target?.net):
    field('Ball','芯片脚号',cur?.pin,pcb.boards.find(b=>b.id===first)?.contacts.filter(c=>c.ref===pcb.device.ref).map(c=>c.pin)||[]));
  $('#pcRowForm').innerHTML=`<div class="pcFields">${base}</div>${target?'<details><summary>串阻及并接端子</summary>'+jsonField('Series','串联电阻数组 · 从芯片到目标',cur?.series)+jsonField('Also','并接目标数组',cur?.also)+'</details>':''}`;
  const ids=pair?['A','B']:target?['T']:[];
  const refresh=()=>{
   const messages=ids.map(id=>{
    const v=address(id),board=pcb.boards.find(b=>b.id===v.board);
    const list=board?.contacts||[];
    const set=(name,values)=>{$('#prList'+id+name).innerHTML=[...new Set(values)].slice(0,512).map(x=>'<option value="'+esc(x)+'"></option>').join('')};
    set('Ref',list.map(c=>c.ref));set('Pin',list.filter(c=>c.ref===v.ref).map(c=>c.pin));
    const c=list.find(c=>c.ref===v.ref&&c.pin===v.pin);
    return !board?'未载入该板':!v.ref&&!v.pin?'未指定触点':label(v)+'　'+(c?c.net??'明确无网':'未见触点');
   });
   $('#pcRowHint').textContent=(messages.length?'板图实读　'+messages.join('　·　')+'。':'')+(target?'要求网络按接口资料填写，留空只约束触点。':'脚号按原文匹配。');
  };
  for(const id of ids)for(const suffix of ['Board','Ref','Pin'])$('#pr'+id+suffix).oninput=refresh;
  refresh();
 }
 $('#pcRowKey').onchange=paint;
 paint();
 const save=()=>{
  const i=index(),other=items.filter((_,k)=>k!==i);
  let t;
  if(pair){
   t={a:address('A'),b:address('B')};
   const ends=[t.a,t.b];
   if(ends.some(c=>!c.board||!c.ref||!c.pin)||t.a.board===t.b.board)throw Error('配对需要两张不同板的完整触点。');
   if(ends.some(c=>c.board===pcb.device.board&&c.ref===pcb.device.ref))throw Error('芯片自身不能作为连接器。');
   if(other.some(r=>[r.a,r.b].some(c=>ends.some(e=>c.board===e.board&&c.ref===e.ref&&c.pin===e.pin))))throw Error('该触点已在另一组配对内。');
  }else{
   const port=value('Port');
   if(!port||other.some(r=>r.port===port))throw Error('端口必须填写且不能与其他行重复。');
   if(!target){
    const pin=value('Ball');
    if(!pin||other.some(r=>r.pin===pin))throw Error('信号脚号必须填写且不能与其他行重复。');
    t={port,pin};
   }else{
    const goal=address('T'),net=value('Net');
    if(!goal.board||!!goal.ref!==!!goal.pin||!goal.ref&&!net)throw Error('请填写板号和成对的位号、脚号，或板号和网名。');
    if(!goal.ref){delete goal.ref;delete goal.pin}
    if(net)goal.net=net;
    t={port,target:goal};
    for(const k of ['Series','Also'])if(value(k)){
     const list=parsePlanningJSON(value(k));
     if(!Array.isArray(list)||!list.length)throw Error('串阻和并接目标应为非空数组。');
     t[k.toLowerCase()]=list;
    }
   }
  }
  const next=items.slice();if(i===-1)next.push(t);else next[i]=t;
  const csv=pcbTableCSV(kind,next);parsePCBTable(csv,kind);
  apply(csv,next.length);
 };
 return {save,cancel};
}
