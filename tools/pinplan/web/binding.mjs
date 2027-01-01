// A trial changes only the contract. Applying a placement is a separate action.
function ioBindingReview(focus='',trial=null){
 const {btn,table,row,state,strip}=ppElectricalUi;
 const w=iopResult.input,v=trial||iopResult,a=v.after.binding,b=v.before.binding;
 const data=a?.rows||v.after.rows.map(r=>({port:r.port,pin:r.pin,pins:[],status:'unlisted',distanceUm:r.distance}));
 const wanted=focus||a?.issues[0]?.port||a?.rows.find(r=>r.maxDistanceUm!==null)?.port||iopPick;
 const picked=data.find(r=>r.port===wanted)||data[0];
 const pinText=r=>r?.pin||'—',dist=x=>x==null?'—':Number(x.toFixed(5));
 const badge=s=>s==='unlisted'?state('neutral','未限定'):state(s);
 const s=a?.summary;
 const note=s?.status==='error'?'有冲突':s?.status==='unknown'?'缺少资料':s?'已复核':'未启用';
 const source=v.input.binding?.source||'';
 const src=trial?trial.input:w;
 const preview=!!trial;
 const edit=n=>ioBindingReview(n,trial);
 show('封装脚约束 · '+w.project.name,`<div class="ppElec" id="ppBinding">
 <div class="eeTop"><div><h3>端口允许使用的封装脚</h3>${badge(s?.status||'unlisted')}</div>
 <div class="eeActions">${btn('biPkg','查 QFN64 参考表')}${btn('biStudy','MPW7 换位试算')}${!preview?btn('biImport','导入整表'):btn('biCancel','放弃试算')}</div></div>
 ${strip([['已列端口',(s?.listed??0)+' / '+data.length],['逐项满足',s?.passed??'—'],['封装表状态',note],['整体候选',v.ready?'可应用':'受限']])}
 ${a?`<p>${a.scope==='all'?'全部端口均需列出':'仅限制已列端口'}　·　${esc(source)}</p>`:''}
 ${a?.shortage?`<p class="biError">${esc(a.shortage.ports.join('、'))} 共 ${a.shortage.ports.length} 个端口，只能使用 ${esc(a.shortage.pins.join('、'))} 共 ${a.shortage.pins.length} 个脚。</p>`:''}
 ${a?.issues.length?`<div class="note">${a.issues.slice(0,3).map(t=>esc(t.message)).join('<br>')}</div>`:''}
 ${preview?`<p class="biTrial">试算中，工程未修改。${v.ready?'规划与复核已通过。':'仍需处理 '+esc(v.after.issues[0]?.message||'未满足的约束。')}</p>`:''}
 ${picked?`<div class="biEditor">
 <label>端口<select id="biPort">${options(data.map(r=>r.port),picked.port)}</select></label>
 <label>允许脚号，按空格或逗号分隔<input id="biPins" value="${esc(picked.pins.join(' '))}" placeholder="例如 22 23 24"></label>
 <label>距离上限 µm，可留空<input id="biMax" inputmode="decimal" value="${esc(picked.maxDistanceUm??'')}" placeholder="不限制"></label>
 <label>约束来源及版次<input id="biSource" maxlength="512" value="${esc(source)}" placeholder="如 主板 B 版"></label>
 </div><div class="eeActions">${btn('biTry','试算当前端口','','mini tint')}${a?btn('biDownload','下载当前约束')+btn('biCsv','逐项对照 CSV'):''}</div>`:'<p>请先载入端口。</p>'}
 <p>距离为模块到 PAD 中心的曼哈顿估算。限定脚号仍须满足电气、差分、锁定和键合约束。保存规则后另行应用候选。${!a?'首次添加只限定所列端口。':''}</p>
 <div id="biGrid"></div></div>`,{
  biImport:()=>ioInput('binding'),biPkg:()=>ioPackageReview(6,()=>ioBindingReview(picked?.port,trial)),
  biStudy:()=>ioExchangeReview(null,()=>ioBindingReview(picked?.port,trial)),
  biDownload:()=>download('binding.json',JSON.stringify(src.binding,null,2)+'\n'),
  biCsv:()=>download('binding-audit.csv',ioArtifacts(src).files['binding-audit.csv']),
  biCancel:()=>ioBindingReview(picked?.port),biSelect:el=>edit(data[Number(el.dataset.index)].port),
  biTry:()=>{
   const max=$('#biMax').value.trim(),pins=$('#biPins').value.trim().split(/[\s,，]+/).filter(Boolean);
   if(max&&!/^\d+(?:\.\d{1,3})?$/.test(max))throw Error('距离上限最多保留三位小数。');
   const binding=structuredClone(src.binding||{schema:'pinplan-binding/1',project:src.project.name,scope:'listed',rows:[]});
   binding.source=$('#biSource').value.trim();
   const change={port:picked.port,pins,...(max?{maxDistanceUm:Number(max)}:{})};
   const i=binding.rows.findIndex(t=>t.port===picked.port);
   if(i<0)binding.rows.push(change);else binding.rows[i]=change;
   ioBindingReview(picked.port,evaluateIO({...src,binding}));
  },
  submit:()=>{if(!trial)return;iopView='after';iopPick=picked.port;commit(w.project,'已更新封装脚约束，保留原始绑定',{ioView:true,ioSpec:trial.input})}
 },preview?'保存约束并重新规划':'','','large');
 if(!picked)return;
 const list=data.map((r,i)=>[r,i]).sort(([x],[y])=>Number(y===picked)-Number(x===picked));
 $('#biGrid').innerHTML=table(['端口','原脚','候选脚','允许脚号','距离 µm','上限 µm','余量 µm','状态'],list.map(([r,i])=>row([
  btn('biSelect',r.port,'data-index="'+i+'"'),esc(pinText(b?.rows[i]||v.before.rows[i])),esc(pinText(r)),esc(r.pins.join(' / ')||'—'),
  dist(r.distanceUm),dist(r.maxDistanceUm),dist(r.marginUm),badge(r.status)
 ],r===picked)).join(''));
 $('#biPort').onchange=e=>edit(e.target.value);
 for(const id of ['biMax','biPins','biSource'])$('#'+id).oninput=()=>{
  for(const el of modal.querySelectorAll('[data-a="submit"],[data-a="biDownload"],[data-a="biCsv"]'))el.disabled=true;
 };
}
