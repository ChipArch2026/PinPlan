// Rule tables preserve case-sensitive IDs, unknown measurements,
// source text and CSV quoting. Measurements are in µm.
export function createWireRuleTable(title,fields,{
  signed=[],parse={},format={},validate,validateAll,maxRows=4096,literal=[],extension=[],
  idKey='wire',idLabel='线号',idAliases=['wireid','线号','键合线号','键合线编号','打线编号']
}={}){
  const measures=Object.keys(fields),keys=[...measures,'source'];
  if(idKey!==null)keys.unshift(idKey);
  const columns=new Map(),limit=4*1024*1024;
  const control=/[\p{Cc}\p{Cf}\p{Cs}\u2028\u2029\uFFFD]/u;
  const token=s=>s.toLowerCase().replace(/[µμ]/g,'u').replace(/[ _()（）-]/g,'');
  function aliases(key,names){
    for(const name of [key,...names]){
      const t=token(name);
      columns.set(t,key);
      if(measures.includes(key)&&!literal.includes(key)){
        columns.set(t+'um',key);
        columns.set(t+'微米',key);
      }
    }
  }
  if(idKey!==null)aliases(idKey,idAliases);
  aliases('source',['来源','限值来源','公差来源','规则来源','资料来源']);
  for(const k of measures)aliases(k,fields[k]);
  function measure(raw,key,label,allowNegative=false){
    if(raw==null)return null;
    const bad=()=>{throw Error(label+' '+key+(allowNegative?' 需要绝对值不超过 10000000 µm 的有效数值或空值':
      key==='diameter'?' 最大线径必须大于 0 且不超过 10000000 µm，或留空':' 需要 0 至 10000000 µm 的有效数值或空值'))};
    if(typeof raw==='string'){
      if(raw.length>96||control.test(raw))bad();
      const text=raw.trim();
      if(!text)return null;
      const s=text.replace(/ *(?:[uµμ]m|微米)$/i,'');
      if(s.length>80||!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(s))bad();
      raw=Number(s);
      if(raw===0&&/[1-9]/.test(s.split(/[eE]/)[0]))bad();
    }
    if(!Number.isFinite(raw)||Math.abs(raw)>1e7||!allowNegative&&raw<0||key==='diameter'&&raw===0)bad();
    return raw===0?0:raw;
  }
  function source(raw,label){
    if(raw==null)return '';
    if(typeof raw!=='string'||control.test(raw)||raw.length>128)
      throw Error(label+' source 来源需为不超过 128 字符的单行文本');
    const s=raw.trim();
    if(!s)return '';
    // CSV quoting handles delimiters, not formula execution. Validate the
    // leading character after compatibility folding as well as the raw text.
    if(!/^[\p{L}\p{N}_([【（]/u.test(s.normalize('NFKC').trimStart())||
       !/^[\p{L}\p{M}\p{N} _.,:/#%()+\[\]"，。：、（）【】“”·±°–—-]+$/u.test(s))
      throw Error(label+' source 来源含公式前缀或不支持的字符');
    return s;
  }
  function rows(raw,lines){
    if(!Array.isArray(raw)||raw.length>maxRows)throw Error(title+'表应为不超过 '+maxRows+' 行的数组');
    const seen=new Map();
    const table=Array.from(raw,(row,i)=>{
      const n=lines?lines[i]:i+1,label=title+'表第 '+n+' 行';
      if(!row||typeof row!=='object'||Array.isArray(row))throw Error(label+'应为对象');
      for(const k of Object.keys(row))if(!keys.includes(k))throw Error(label+'含未知字段 '+k.slice(0,60));
      const get=k=>Object.hasOwn(row,k)?row[k]:null;
      const next={};
      if(idKey!==null){
        const id=get(idKey);
        if(typeof id!=='string'||id.length>128||!/^[\p{L}\p{N}_][\p{L}\p{M}\p{N}_.:/-]*$/u.test(id)||
           /^[=+\-@]/.test(id.normalize('NFKC').trimStart()))
          throw Error(label+' 缺少 '+idKey+' 或'+idLabel+'无效');
        if(seen.has(id))throw Error(label+'与第 '+seen.get(id)+' 行重复'+idLabel+' '+id);
        seen.set(id,n);
        next[idKey]=id;
      }
      for(const k of measures)next[k]=parse[k]?parse[k](get(k),label,!!lines,measure):measure(get(k),k,label,signed.includes(k));
      next.source=source(get('source'),label);
      if(validate)validate(next,label);
      return next;
    });
    if(validateAll)validateAll(table);
    return table;
  }
  // One line per record. A source may contain commas and escaped quotes.
  function cells(line,sep,fail){
    const fields=[];
    let i=0;
    for(;;){
      if(fields.length>=keys.length)fail('列数过多');
      let s='';
      if(line[i]==='"'){
        i++;
        for(;;){
          if(i>=line.length)fail('引号未闭合，字段不能跨行');
          if(line[i]!=='"'){s+=line[i++];continue}
          i++;
          if(line[i]!=='"')break;
          s+='"';i++;
        }
        if(i<line.length&&line[i]!==sep)fail('引号后有多余字符');
      }else{
        const start=i;
        while(i<line.length&&line[i]!==sep)i++;
        s=line.slice(start,i);
        if(s.includes('"'))fail('引号位置错误');
      }
      if(control.test(s))fail('含控制字符');
      fields.push(s);
      if(i>=line.length)break;
      i++;
    }
    return fields;
  }
  function read(text){
    if(typeof text!=='string'||text.length>limit||/[\0\uFFFD]/.test(text)||
       (text.length>limit/3&&new TextEncoder().encode(text).length>limit))
      throw Error(title+'表需要不超过 4 MiB 的 UTF-8 文本');
    const data=[],lines=[],body=text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');
    let head,sep,pos=0,n=0;
    while(pos<body.length){
      let end=body.indexOf('\n',pos);
      if(end<0)end=body.length;
      const line=body.slice(pos,end);pos=end+1;n++;
      const fail=reason=>{throw Error(title+' CSV 第 '+n+' 行'+reason)};
      if(line.length>16384)fail('过长');
      if(!line.trim()&&!line.includes('\t'))continue;
      if(!sep)sep=line.includes('\t')&&!line.includes(',')?'\t':',';
      const values=cells(line,sep,fail);
      if(!head){
        head=values.map(value=>{
          const k=columns.get(token(value));
          if(!k)fail('含未知列 '+(value.slice(0,60)||'（空）'));
          return k;
        });
        if(new Set(head).size!==head.length)fail('含重复表头');
        if(idKey!==null&&!head.includes(idKey))fail('缺少 '+idKey+' 列');
      }else{
        if(values.length!==head.length)fail('列数与表头不符');
        if(data.length>=maxRows)fail('超过 '+maxRows+' 行');
        data.push(Object.fromEntries(head.map((k,j)=>[k,values[j]])));
        lines.push(n);
      }
    }
    if(!head)throw Error(title+' CSV 缺少表头');
    return rows(data,lines);
  }
  function write(raw){
    const data=rows(raw);
    // Keep an older table's original header until a normalized record
    // actually needs the new columns, even when its values are unknown.
    const cols=extension.length&&!data.some(r=>extension.some(k=>Object.hasOwn(r,k)))?
      keys.filter(k=>!extension.includes(k)):keys;
    const out=[cols.join(',')];
    for(const row of data)out.push(cols.map(k=>{
      const s=String((format[k]?format[k](row[k]):row[k])??'');
      return /[",]/.test(s)?'"'+s.replaceAll('"','""')+'"':s;
    }).join(','));
    return out.join('\r\n')+'\r\n';
  }
  return {rows,read,write};
}

// Position is a disk radius. DiameterPlus is a diameter increase.
const ppToleranceInput=(()=>{
  const fields={};
  for(const [side,label] of [['die','裸片'],['land','封装']]){
    const names=terms=>[label,label+'端'].flatMap(prefix=>terms.map(v=>prefix+v));
    fields[side+'Position']=names(['位置','位置公差','位移','最大位移','中心位移','最大中心位移','中心位置公差']);
    fields[side+'DiameterPlus']=names(['直径正公差','球径正公差','焊球直径正公差','直径增量','最大直径增量']);
  }
  return createWireRuleTable('公差',fields);
})();

export function normalizeTolerances(raw){return ppToleranceInput.rows(raw)}
export function parseToleranceCSV(text){return ppToleranceInput.read(text)}
export function toleranceCSV(rows){return ppToleranceInput.write(rows)}
