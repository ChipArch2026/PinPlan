import { normalizeAsic } from './asic.mjs';

// Explicit, field-level declarations. No PAD capability follows from a name,
// an internal Liberty pin, a supply corner, or the number of configuration bits.
const ppCapabilityAudit=(()=>{
  const columns=['cell','scope','field','value','source','ref'];
  const scopes=['pad','operating-condition','internal-pin','configuration','note'];
  const labels={kind:'用途',direction:'方向',voltage:'标称电压',standards:'允许标准',maxDrive:'驱动上限',driveOptions:'可选驱动档位'};
  const limit=4*1024*1024;
  function object(raw,keys,where){
    if(!raw||typeof raw!=='object'||Array.isArray(raw)||![Object.prototype,null].includes(Object.getPrototypeOf(raw))||
      keys.some(k=>!Object.hasOwn(raw,k))||Object.keys(raw).some(k=>!keys.includes(k)))
      throw Error(where+'仅允许且必须填写 '+keys.join('、')+'。');
  }
  function token(v,max,where){
    if(typeof v!=='string'||!v.trim()||v.length>max||/[\p{Cc}\p{Cf}\p{Cs}\u2028\u2029\uFFFD]/u.test(v)||
       /^[=+\-@]/.test(v.normalize('NFKC').trimStart()))throw Error(where+'需要非空安全文本，最多 '+max+' 个字符。');
    return v.trim();
  }
  function canonical(cell,field,value){
    const c=normalizeAsic({cells:[{cell,[field]:value}]}).cells[0];
    const v=c[field];
    if(!v)throw Error('能力字段 '+field+' 不允许留空。');
    return field==='standards'?v.split('|').sort().join('|'):v;
  }
  function parse(raw){
    if(typeof raw==='string'){
      if(raw.length>limit||new TextEncoder().encode(raw).length>limit)throw Error('能力证据表不能超过 4 MiB。');
      try{raw=JSON.parse(raw.replace(/^\uFEFF/,''))}catch{throw Error('无法解析能力证据 JSON。')}
    }
    object(raw,['schema','records'],'能力证据 ');
    if(raw.schema!=='pinplan-capabilities/v1')throw Error('能力证据 schema 应为 pinplan-capabilities/v1。');
    if(!Array.isArray(raw.records)||raw.records.length>32768)throw Error('能力证据 records 应为不超过 32768 条的数组。');
    let bytes=0;
    const encoder=new TextEncoder();
    return Array.from(raw.records,(item,i)=>{
      const where='能力证据第 '+(i+1)+' 条 ';
      object(item,columns,where);
      const cell=normalizeAsic({cells:[{cell:item.cell}]}).cells[0].cell;
      const scope=token(item.scope,32,where+'scope '),field=token(item.field,64,where+'field ');
      const source=token(item.source,512,where+'source '),ref=token(item.ref,512,where+'ref ');
      if(!scopes.includes(scope))throw Error(where+'scope 应为 '+scopes.join('、')+'。');
      let value=item.value;
      if(scope==='pad'){
        if(!Object.hasOwn(labels,field))throw Error(where+'不支持该 PAD 能力字段。');
        if(field==='driveOptions'){
          if(!Array.isArray(value)||!value.length||value.length>128)throw Error(where+'驱动档位必须是非空电流数组，最多 128 项。');
          value=Array.from(value,n=>{
            if(typeof n!=='number')throw Error(where+'驱动档位需填写正数，单位 mA。');
            return Number(canonical(cell,'maxDrive',n));
          }).sort((a,b)=>a-b);
          if(new Set(value).size!==value.length)throw Error(where+'驱动档位重复。');
        }else value=canonical(cell,field,value);
      }else{
        if(!/^[A-Za-z][A-Za-z0-9_.-]*$/.test(field))throw Error(where+'旁证字段名无效。');
        if(!Number.isFinite(value))value=token(value,512,where+'value ');
      }
      const record={cell,scope,field,value,source,ref};
      bytes+=encoder.encode(JSON.stringify(record)).length;
      if(bytes>limit)throw Error('能力证据表不能超过 4 MiB。');
      return record;
    });
  }
  function audit(raw,evidence){
    const cells=normalizeAsic({cells:raw}).cells,records=parse(evidence);
    const rows=[],issues=[],byName=new Map(cells.map(c=>[c.cell,[]])),unmapped=new Set();
    if(!cells.length)issues.push({level:'unknown',code:'CAP_LIBRARY_EMPTY',message:'尚未提供待核对的 IO 单元。'});
    let context=0;
    for(const r of records){
      if(r.scope!=='pad')context++;
      if(byName.has(r.cell))byName.get(r.cell).push(r);
      else unmapped.add(r.cell);
    }
    for(const cell of unmapped)issues.push({level:'error',code:'CAP_UNDECLARED',cell,message:'能力证据引用未声明的单元 '+cell+'。'});
    for(const c of cells){
      const cell=c.cell,evidence=byName.get(cell),codes=[],confirmed=[],missing=[],conflicts=new Set();
      let status='ok',driveOptions=[];
      function problem(level,code,field,message){
        if(!codes.includes(code))codes.push(code);
        if(level==='error'||status!=='error')status=level;
        issues.push({level,code,cell,field,message:cell+' · '+message});
      }
      function conflict(field,why){
        if(conflicts.has(field))return;
        conflicts.add(field);
        if(field==='driveOptions')driveOptions=[];else c[field]='';
        problem('error','CAP_CONFLICT',field,labels[field]+'冲突，'+why+'。');
      }
      for(const field of Object.keys(labels)){
        const proof=evidence.filter(r=>r.scope==='pad'&&r.field===field);
        if(!proof.length)continue;
        const v=proof[0].value;
        if(proof.some(p=>JSON.stringify(p.value)!==JSON.stringify(v))){
          conflict(field,'多条 PAD 级证据不一致');
          continue;
        }
        if(field==='driveOptions')driveOptions=v.slice();
        else if(!c[field])c[field]=v;
        else if(field==='standards'?c.standards.split('|').some(s=>!v.split('|').includes(s)):c[field]!==v){
          conflict(field,'原声明 '+c[field]+' 与 PAD 级证据 '+v+' 不符');
          continue;
        }
        confirmed.push(field);
      }
      if(c.kind&&c.voltage&&(c.kind==='ground'?+c.voltage!==0:
        ['io','clock'].includes(c.kind)?+c.voltage<=0:['analog','power'].includes(c.kind)&&+c.voltage===0))
        conflict('voltage','与单元用途不匹配');
      if(c.direction==='input'&&(c.maxDrive||driveOptions.length)){
        if(c.maxDrive)conflict('maxDrive','仅输入 PAD 不应声明输出驱动上限');
        if(driveOptions.length)conflict('driveOptions','仅输入 PAD 不应声明输出电流档位');
      }
      if(c.maxDrive&&driveOptions.some(n=>n>Number(c.maxDrive))){
        conflict('driveOptions','存在高于驱动上限的档位');
        conflict('maxDrive','小于声明的可选档位');
      }
      const required=['kind'];
      if(c.kind!=='reserved'){
        required.push('voltage');
        if(['io','clock','analog'].includes(c.kind))required.push('direction');
        if(['io','clock'].includes(c.kind)){
          required.push('standards');
          if(['output','inout'].includes(c.direction))required.push('maxDrive');
        }
      }
      for(const field of required){
        if(confirmed.includes(field)||conflicts.has(field))continue;
        missing.push(field);
        problem('unknown','CAP_UNPROVEN',field,(c[field]?'已有声明，仍缺少':'缺少')+' PAD 级'+labels[field]+'证据。');
      }
      rows.push({...c,status,usable:status==='ok'&&c.kind!=='reserved',confirmed:confirmed.filter(k=>!conflicts.has(k)),
        missing,driveOptions,evidence,codes});
    }
    const notes=[
      '仅同名 PAD 级证据可确认能力。保留未获证明的原声明，待核与冲突单元均不得自动选用。',
      '共 '+records.length+' 条证据，其中 '+context+' 条工况、内部引脚、配置或说明仅供参考。来源标注须由提供者复核，未联网鉴真。',
      '标称电压与供电工况分别核对。可选电流档位按 mA 精确匹配，未提供档位时只核对声明的上限。'
    ];
    return {cells,rows,issues,notes};
  }
  return audit;
})();
export function auditCapabilities(cells,evidence){return ppCapabilityAudit(cells,evidence)}
