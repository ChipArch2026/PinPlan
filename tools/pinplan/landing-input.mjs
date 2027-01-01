// Both offsets are in global axes (µm). Die offsets start at the transformed
// opening centre. A blank is an unknown constraint, including dx and dy.
function ppContactTable(die) {
  const title=die?'裸片落点规则':'落点规则',id=die?'wire':'pin';
  const aliases = {
    [id]:die?['wireid','线号','键合线号','键合线编号','打线编号']:['packagepin','pinno','管脚','管脚号','脚号','封装管脚','封装脚','引脚','引脚号'],
    dx:['offsetx','xoffset','x偏移','偏移x','中心偏移x','中心x偏移','区域偏移x','区域中心偏移x'],
    dy:['offsety','yoffset','y偏移','偏移y','中心偏移y','中心y偏移','区域偏移y','区域中心偏移y'],
    width:['宽','宽度','区域宽','区域宽度','可用宽度','可用区宽度'],
    height:['高','高度','区域高','区域高度','可用高度','可用区高度'],
    diameter:['balldiameter','焊球直径','球径','球直径','直径'],
    minEdge:['minedgeclearance','边缘净距','最小边距','最小边缘净距','边缘最小净距','最小边缘间距'],
    minGap:['minballgap','最小球间距','球间净距','最小球间净距','球间最小净距','最小球间隙']
  };
  if(die){
    delete aliases.width;
    delete aliases.height;
    aliases.dx.push('全局偏移x','全局x偏移','焊窗中心偏移x');
    aliases.dy.push('全局偏移y','全局y偏移','焊窗中心偏移y');
    aliases.diameter.push('焊点直径','足迹直径');
    aliases.minEdge.push('最小窗边净距','最小边缘距离');
    aliases.minGap.push('最小焊点净距','最小焊点间距');
  }
  const keys=Object.keys(aliases),columns=new Map(),limit=4*1024*1024;
  const control=/[\x00-\x1f\x7f-\x9f\u200B-\u200F\u2028-\u202E\u2066-\u2069\uFEFF\uFFFD]/;
  const token=s=>s.toLowerCase().replace(/[µμ]/g,'u').replace(/[ _()（）-]/g,'');
  for(const k of keys)for(const alias of [k,...aliases[k]]){
    const t=token(alias);
    columns.set(t,k);
    if(k!==id){columns.set(t+'um',k);columns.set(t+'微米',k)}
  }

  function measure(raw,key,label){
    if(raw==null)return null;
    const bad=()=>{throw Error(label+' '+key+' 需要有效的 µm 数值，绝对值不超过 10000000')};
    if(typeof raw==='string'){
      if(control.test(raw))bad();
      const text=raw.trim();
      if(!text)return null;
      const s=text.replace(/ *(?:[uµμ]m|微米)$/i,'');
      if(s.length>80||!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(s))bad();
      raw=Number(s);
      if(raw===0&&/[1-9]/.test(s.split(/[eE]/)[0]))bad();
    }
    if(!Number.isFinite(raw)||Math.abs(raw)>1e7)bad();
    if(['width','height','diameter'].includes(key)&&raw<=0)throw Error(label+' '+key+' 必须大于 0 µm');
    if(['minEdge','minGap'].includes(key)&&raw<0)throw Error(label+' '+key+' 不能小于 0 µm');
    return raw===0?0:raw;
  }

  function identifier(value,label){
    if(die){
      // Same case-sensitive ID as oa.wires. Never silently rename a wire.
      if(typeof value!=='string'||value.length>128||!/^[\p{L}\p{N}_][\p{L}\p{M}\p{N}_.:/-]*$/u.test(value)||
         /^[=+\-@]/.test(value.normalize('NFKC').trimStart()))
        throw Error(label+' 缺少 wire 或线号无效');
      return value;
    }
    if(Number.isFinite(value))value=String(value);
    if(typeof value!=='string'||control.test(value)||!/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$/.test(value.trim()))
      throw Error(label+' 缺少 pin 或管脚号无效');
    return value.trim().toUpperCase();
  }

  function rows(raw,lines){
    if(!Array.isArray(raw)||raw.length>4096)throw Error(title+'表应为不超过 4096 行的数组');
    const seen=new Map();
    return Array.from(raw,(row,i)=>{
      const n=lines?lines[i]:i+1,label=title+'表第 '+n+' 行';
      if(!row||typeof row!=='object'||Array.isArray(row))throw Error(label+'应为对象');
      for(const k of Object.keys(row))if(!keys.includes(k))throw Error(label+'含未知字段 '+k.slice(0,60));
      const name=identifier(Object.hasOwn(row,id)?row[id]:null,label);
      if(seen.has(name))throw Error(label+'与第 '+seen.get(name)+' 行重复'+(die?'线号 ':'管脚 ')+name);
      seen.set(name,n);
      const next={[id]:name};
      for(const key of keys)if(key!==id)next[key]=measure(Object.hasOwn(row,key)?row[key]:null,key,label);
      return next;
    });
  }

  function read(text){
    if(typeof text!=='string'||text.length>limit||/[\0\uFFFD]/.test(text)||
       (text.length>limit/3&&new TextEncoder().encode(text).length>limit))
      throw Error(title+'表需要不超过 4 MiB 的 UTF-8 文本');
    const source=text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');
    const data=[],lines=[];
    let head,sep,pos=0,n=0;
    while(pos<source.length){
      let end=source.indexOf('\n',pos);
      if(end<0)end=source.length;
      const line=source.slice(pos,end);pos=end+1;n++;
      const fail=reason=>{throw Error(title+' CSV 第 '+n+' 行'+reason)};
      if(line.length>16384)fail('过长');
      if(!line.trim()&&!line.includes('\t'))continue;
      if(!sep)sep=line.includes('\t')&&!line.includes(',')?'\t':',';
      // No valid header, identifier or measurement contains a delimiter or a quote.
      const fields=line.split(sep);
      if(fields.length>keys.length)fail('列数过多');
      const values=fields.map((cell,j)=>{
        if(control.test(cell))fail('含控制字符');
        const strict=die&&head?.[j]==='wire';
        const s=strict?cell:cell.trim();
        if(!s.includes('"'))return s;
        if(!/^"[^"]*"$/.test(s))fail('引号无效，单元格不能跨行或包含分隔符');
        return strict?s.slice(1,-1):s.slice(1,-1).trim();
      });
      if(!head){
        head=values.map(value=>{
          const k=columns.get(token(value));
          if(!k)fail('含未知列 '+(value.slice(0,60)||'（空）'));
          return k;
        });
        if(new Set(head).size!==head.length)fail('含重复表头');
        if(!head.includes(id))fail('缺少 '+id+' 列');
      }else{
        if(values.length!==head.length)fail('列数与表头不符');
        if(data.length>=4096)fail('超过 4096 行');
        data.push(Object.fromEntries(head.map((k,j)=>[k,values[j]])));
        lines.push(n);
      }
    }
    if(!head)throw Error(title+' CSV 缺少表头');
    return rows(data,lines);
  }

  function write(raw){
    const out=[keys.join(',')];
    for(const row of rows(raw))out.push(keys.map(k=>row[k]??'').join(','));
    return out.join('\r\n')+'\r\n';
  }
  return {rows,read,write};
}
const ppLandingInput=ppContactTable(false),ppDieInput=ppContactTable(true);

export function normalizeLanding(raw){return ppLandingInput.rows(raw)}
export function parseLandingCSV(text){return ppLandingInput.read(text)}
export function landingCSV(rows){return ppLandingInput.write(rows)}
export function normalizeDie(raw){return ppDieInput.rows(raw)}
export function parseDieCSV(text){return ppDieInput.read(text)}
export function dieCSV(rows){return ppDieInput.write(rows)}
