function ioProgrammed(gpio,bit){
 const a=reviewProgrammed(ppProgrammed),s=a.summary;
 const row=a.rows[gpio??a.rows.find(q=>!q.match)?.gpio??0];
 const focus=row.bits[bit??row.bitDifferences[0]??0];
 const names={input:'输入',output:'输出',bidirectional:'双向',conditional:'按控制条件',unknown:'待核',analog:'模拟'};
 const port=row.userPort?esc(row.userPort)+' · '+names[row.userDirection]:'未接数据端';
 const coord=(x,y)=>(x/1000).toFixed(3)+'，'+(y/1000).toFixed(3);
 const [ox,oy]=a.oasisOffset;
 const group=(label,fn)=>`<div class="ioBitLine"><span>${label}</span>${[...row.bits].reverse().map(t=>{
  const diff=t.expected!==t.observed||t.expected!==t.gate;
  return `<button data-a="ioSelectBit" data-bit="${t.bit}" aria-label="${label} 第 ${t.bit} 位 ${fn(t)}" aria-pressed="${t.bit===focus.bit}" class="${diff?'ioBitDiff':''}">${fn(t)}</button>`;
 }).join('')}</div>`;
 const detail=focus.expected===focus.observed&&focus.expected===focus.gate?'三方相同':'存在差异';
 show('TinyTapeout MPW7 · 配置回读',`<div class="ioTools ioChipTabs"><button class="mini" data-a="ioBackCaravel">返回 Caravel</button>
 <button class="mini" data-a="ioConditions">控制路径与时序条件</button><button class="mini tint" data-a="ioFindBit">定位差异</button><button class="mini" data-a="ioEndpointReview">模块端点对照</button><button class="mini" data-a="ioSaveProgrammed">保存接点数据</button><button class="mini" data-a="ioSaveWords">保存逐位复核</button></div>
 <div class="ioSiteStat"><div>RTL 与门级 <b>${s.gateMatches} / ${s.gpios}</b></div><div>RTL 与版图 <b>${s.layoutMatches} / ${s.gpios}</b></div><div>版图相同位 <b>${s.bitMatches} / ${s.bits}</b></div><div>复位用户控制 <b>${s.userOwned} / ${s.gpios}</b></div></div>
 <div class="ioProgramGrid"><div>
 <label class="field">GPIO 与用户端口<select id="ioProgramGPIO">${a.rows.map(t=>`<option value="${t.gpio}" ${t.gpio===row.gpio?'selected':''}>GPIO${t.gpio} · ${esc(t.userPort||'无数据端')}${t.match?'':' · 有差异'}</option>`).join('')}</select></label>
 <div class="ioProgramPins">${a.rows.map(t=>`<button data-a="ioPickWord" data-gpio="${t.gpio}" aria-label="GPIO${t.gpio} ${t.match?'相同':'有差异'}" aria-pressed="${t.gpio===row.gpio}" class="${t.match?'':'ioBitDiff'}">${t.gpio}</button>`).join('')}</div>
 <p>${esc(row.pad)}<br>${esc(row.analogSupply)} / ${esc(row.analogReturn)} · ${row.owner==='user'?'用户控制':'管理端控制'}<br>用户逻辑端口　${port}</p>
 <p>${esc(row.mode)}<br>复位声明　${names[row.resetDirection]}<br>版图码含义　${names[row.layoutDirection]}</p>
 </div><div>
 <h3>GPIO${row.gpio}　${esc(row.rtl)} → ${esc(row.layout)}</h3>
 <div class="ioBitTable">${group('位号',t=>t.bit)}${group('RTL',t=>t.expected)}${group('门级',t=>t.gate)}${group('版图',t=>t.observed)}</div>
 <div class="ioFocusBit" id="ioContactDetail"><b>第 ${focus.bit} 位 · ${detail}</b>
 <p>RTL ${focus.expected}　门级 ${focus.gate}　接点 ${focus.observed?'HI':'LO'}<br>${esc(row.config)} · MCON 67/44 · 170 × 170 nm</p>
 <p>接点框左下角，单位 µm<br>caravel　(${coord(focus.x,focus.y)})<br>${esc(a.oasisRoot)}　(${coord(focus.x+ox,focus.y+oy)})</p></div>
 <p>点击位号可核对各接点。位 0 为最低位。橙色表示配置差异，描边标出选中项。用户逻辑的端口方向可能与上电设置不同。</p>
 </div></div><div class="note">公开归档 ${esc(a.revision.slice(0,12))} · ${a.limits.map(esc).join('')}</div>`,{
  ioPickWord:b=>ioProgrammed(Number(b.dataset.gpio)),ioSelectBit:b=>ioProgrammed(row.gpio,Number(b.dataset.bit)),
  ioConditions:()=>ioGpioPaths(row.gpio,()=>ioProgrammed(row.gpio,focus.bit)),ioFindBit:()=>ioProgrammed(),ioEndpointReview:()=>ioEndpointReview(),ioBackCaravel:()=>ioChipReview(),
  ioSaveProgrammed:()=>download('mpw7-programmed.json',JSON.stringify(ppProgrammed,null,2)+'\n'),
  ioSaveWords:()=>download('programmed-audit.json',JSON.stringify(a,null,2)+'\n')
 },'','','large');
 $('#ioProgramGPIO').onchange=e=>ioProgrammed(Number(e.target.value));
}
