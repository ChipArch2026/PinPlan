// PinPlan OA interchange v1. The input is data, never SKILL code or an OA
// database handle. Preserve names and units. Do not expand buses or infer nets.
const ppOAInput = (() => {
  const sizeLimit=32*1024*1024, mapLimit=8*1024*1024;
  const maxTerms=16384, maxInstances=16384, maxLinks=65536, maxMap=4096;
  const fields={
    masters:['lib','cell','ioCell','padTerm'],
    bindings:['instance','pad','side','locked'],
    windows:['lib','cell','dx','dy','width','height','layer','purpose'],
    openings:['lib','cell','window','dx','dy','width','height','layer','purpose'],
    wires:['wire','pad','window','pin','dx','dy']
  };
  const views=['schematic','layout'];
  const orientations=['R0','R90','R180','R270','MX','MY','MXR90','MYR90'];
  const controls=/[\x00-\x1f\x7f-\x9f\u200B-\u200F\u2028-\u202E\u2066-\u2069\uFEFF\uFFFD\uD800-\uDFFF]/u;
  function object(raw,keys,label) {
    if (!raw || typeof raw!=='object' || Array.isArray(raw)) throw Error(label+' 应为对象');
    for (const k of Object.keys(raw)) if (!keys.includes(k)) throw Error(label+' 含未知字段 '+k.slice(0,48));
  }
  function checkedList(value,max,label) {
    if (!Array.isArray(value) || value.length>max) throw Error(label+' 应为不超过 '+max+' 条的数组');
    return value;
  }
  function unique(set,key,label) {
    if (set.has(key)) throw Error(label+' 重复');
    set.add(key);
  }
  function textField(s,label,allowEmpty=false,max=512) {
    if (typeof s!=='string' || (!s&&!allowEmpty) || s.length>max || s.trim()!==s || controls.test(s))
      throw Error(label+' 缺失、过长或含非法空白及控制字符');
    if (/^[=+\-@]/.test(s.normalize('NFKC').trimStart())) throw Error(label+' 含公式前缀');
    return s;
  }
  function name(s,label,empty=false) {
    textField(s,label,empty);
    // OA bus subscripts and ranges stay literal, including descending ranges
    // and angle-bracket bit lists. Do not accept general HTML or expressions.
    const plain=s.replace(/<[-+0-9,:]+>/g,'');
    if (s && !/^[\p{L}\p{M}\p{N}_$.!:/\\|%~@#,+\[\]-]+$/u.test(plain))
      throw Error(label+' 标识符超出支持范围');
    return s;
  }
  function direction(s,label) {
    textField(s,label,true,64);
    if (!/^[\p{L}\p{N}_. /-]*$/u.test(s)) throw Error(label+' 方向文本无效');
    const key=s.toLowerCase().replace(/[-_ /]/g,'');
    if (['in','input'].includes(key)) return 'input';
    if (['out','output'].includes(key)) return 'output';
    if (['inout','inputoutput','io','bidirectional','bidir'].includes(key)) return 'inout';
    return '';
  }
  function number(raw,label,optional=false,nonnegative=false) {
    if (optional && (raw===null || raw===undefined || raw==='')) return null;
    if (typeof raw==='string') {
      if (raw.length>64 || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(raw))
        throw Error(label+' 需要有效的 µm 数值');
      const value=Number(raw);
      if (value===0 && /[1-9]/.test(raw.split(/[eE]/)[0])) throw Error(label+' 数值过小');
      raw=value;
    }
    if (!Number.isFinite(raw) || Math.abs(raw)>1e7 || (nonnegative && raw<0))
      throw Error(label+' 数值无效或超出 '+(nonnegative?'0 至 ':'±')+'10000000 µm');
    return raw===0 ? 0 : raw;
  }
  function columnNames(key) {
    if (typeof key!=='string' || !Object.hasOwn(fields,key)) throw Error('OA 映射类型须为 masters、bindings、windows、openings 或 wires');
    return fields[key];
  }
  function identifier(raw,label) {
    const id=textField(raw,label,false,128);
    if (!/^[\p{L}\p{N}_][\p{L}\p{M}\p{N}_.:/-]*$/u.test(id)) throw Error(label+' 编号无效');
    return id;
  }
  function padName(raw,label) {
    const pad=textField(raw,label+' pad',false,128);
    if (/[;(){}<>]/.test(pad.replace(/<[-+0-9,:]+>/g,''))) throw Error(label+' PAD 名含不支持的字符');
    return pad;
  }
  function mapRows(key,rows) {
    const cols=columnNames(key), seen=new Set(),pads=new Set();
    return Array.from(checkedList(rows,maxMap,key),(r,i)=>{
      const label=key+' 第 '+(i+1)+' 条';
      object(r,cols,label);
      if (key==='wires') {
        const wire=identifier(r.wire,label+' wire');
        unique(seen,wire,label+' 键合线编号');
        const pin=textField(r.pin,label+' pin',false,128);
        if (!/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(pin)) throw Error(label+' 管脚号无效');
        // The lead offset is already in package axes, independent of the OA orientation.
        return {wire,pad:padName(r.pad,label),window:identifier(r.window,label+' window'),pin:pin.toUpperCase(),
          dx:number(r.dx,label+' dx'),dy:number(r.dy,label+' dy')};
      }
      if (key==='masters' || key==='windows' || key==='openings') {
        const lib=name(r.lib,label+' lib'),cell=name(r.cell,label+' cell');
        const id={lib,cell};
        if (key==='openings') id.window=identifier(r.window,label+' window');
        unique(seen,Object.values(id).join('\t'),label+(key==='openings'?' 库、单元与焊窗编号组合':' 库和单元组合'));
        if (key!=='masters') {
          // Signed offsets from the untransformed master bounding-box center.
          const dx=number(r.dx,label+' dx'),dy=number(r.dy,label+' dy');
          const width=number(r.width,label+' width'),height=number(r.height,label+' height');
          if (width<=0 || height<=0) throw Error(label+' 焊窗 width 和 height 必须大于 0 µm');
          return {...id,dx,dy,width,height,layer:name(r.layer,label+' layer'),purpose:name(r.purpose,label+' purpose')};
        }
        const ioCell=textField(r.ioCell,label+' ioCell',false,128);
        if (!/^[\p{L}\p{N}_$][\p{L}\p{N}_.$:/\[\]-]*$/u.test(ioCell)) throw Error(label+' IO 单元名无效');
        return {lib,cell,ioCell,padTerm:name(r.padTerm===undefined?'':r.padTerm,label+' padTerm',true)};
      }
      const instance=name(r.instance,label+' instance'),pad=padName(r.pad,label);
      unique(seen,instance,label+' 实例名');
      unique(pads,pad,label+' PAD 名');
      const side=textField(r.side,label+' side',false,1).toUpperCase();
      if (!/^[WSEN]$/.test(side)) throw Error(label+' side 应为 W、S、E、N');
      let locked=r.locked;
      if (locked===undefined || locked==='') locked=true;
      else if (typeof locked==='string' && /^(?:true|1|false|0)$/i.test(locked)) locked=/^(?:true|1)$/i.test(locked);
      if (typeof locked!=='boolean') throw Error(label+' locked 应为 true 或 false');
      return {instance,pad,side,locked};
    });
  }

  // Account for actual UTF-8 bytes without allocating an additional snapshot.
  function byteCount(s) {
    let n=0;
    for (let i=0;i<s.length;i++) {
      const c=s.charCodeAt(i);
      if (c<128) n++;
      else if (c<2048) n+=2;
      else if (c>=0xd800 && c<0xdc00 && s.charCodeAt(i+1)>=0xdc00 && s.charCodeAt(i+1)<0xe000) {n+=4;i++}
      else n+=3;
    }
    return n;
  }
  function lines(text,max,consume) {
    if (typeof text!=='string' || text.length>max || (text.length>max/3 && byteCount(text)>max))
      throw Error('需要不超过 '+max/1048576+' MiB 的 UTF-8 文本');
    let start=text.charCodeAt(0)===0xfeff?1:0,n=0;
    while (start<text.length) {
      let end=text.indexOf('\n',start);
      if (end===-1) end=text.length;
      const cr=end<text.length && text[end-1]==='\r';
      if (end-start>4096) throw Error('第 '+(n+1)+' 行过长');
      const line=text.slice(start,cr?end-1:end);
      if (!line || line.includes('\r')) throw Error('第 '+(n+1)+' 行为空或换行符无效');
      consume(line,++n);
      start=end+1;
    }
  }
  function emitSnapshot(oa,write) {
    let links=0,bytes=0;
    const emit=(...parts)=>{
      const line=parts.join('\t')+'\n';
      bytes+=byteCount(line);
      if (bytes>sizeLimit) throw Error('OA 快照超出 32 MiB 上限');
      if (write) write(line);
    };
    emit('PINPLAN_OA',1,oa.lib,oa.cell,'um');
    for (const view of views) emit('VIEW',view,oa[view]?'present':'missing');
    for (const r of oa.terms) emit('TERM',r.view,r.name,r.direction,r.net);
    for (const r of oa.instances) {
      emit('INST',r.name,r.lib,r.cell,r.orient,r.x1,r.y1,r.x2,r.y2);
      for (const link of r.links) {emit('LINK',r.name,link.terminal,link.net);links++}
    }
    emit('END',oa.terms.length,oa.instances.length,links);
  }
  function normalize(raw,write) {
    object(raw,['lib','cell','schematic','layout','terms','instances','originX','originY','tolerance','masters','bindings','windows','openings','wires'],'OA 工程');
    const lib=name(raw.lib,'OA lib'),cell=name(raw.cell,'OA cell');
    for (const v of views) if (typeof raw[v]!=='boolean') throw Error('OA '+v+' 视图存在标志应为布尔值');
    const seenTerms=new Set(),seenInstances=new Set();
    const terms=Array.from(checkedList(raw.terms,maxTerms,'TERM'),(r,i)=>{
      const label='TERM 第 '+(i+1)+' 条';
      object(r,['view','name','direction','net'],label);
      if (!views.includes(r.view) || !raw[r.view]) throw Error(label+' 引用未声明或缺失的视图');
      const termName=name(r.name,label+' name');
      unique(seenTerms,r.view+'\t'+termName,label+' 同视图端口名');
      return {view:r.view,name:termName,direction:direction(r.direction,label),net:name(r.net,label+' net',true)};
    });
    let count=0;
    const instances=Array.from(checkedList(raw.instances,maxInstances,'INST'),(r,i)=>{
      const label='INST 第 '+(i+1)+' 条';
      if (!raw.layout) throw Error(label+' 出现于缺失的 layout 视图');
      object(r,['name','lib','cell','orient','x1','y1','x2','y2','links'],label);
      const instance=name(r.name,label+' name');
      unique(seenInstances,instance,label+' 实例名');
      const orient=textField(r.orient,label+' orient',false,12).toUpperCase();
      if (!orientations.includes(orient)) throw Error(label+' 朝向无效，请核对 R0、R90、R180、R270、MX、MY、MXR90 或 MYR90');
      const x1=number(r.x1,label+' x1'),y1=number(r.y1,label+' y1'),x2=number(r.x2,label+' x2'),y2=number(r.y2,label+' y2');
      if (x2<=x1 || y2<=y1 || x2-x1>1e7 || y2-y1>1e7) throw Error(label+' 边界框须有正宽深且各不超过 10000000 µm');
      const seenLinks=new Set();
      const links=Array.from(checkedList(r.links,maxLinks-count,label+' LINK'),(link,j)=>{
        const loc=label+' 的 LINK 第 '+(j+1)+' 条';
        object(link,['terminal','net'],loc);
        const terminal=name(link.terminal,loc+' terminal');
        unique(seenLinks,terminal,loc+' 实例端名');
        count++;
        return {terminal,net:name(link.net,loc+' net')};
      });
      return {name:instance,lib:name(r.lib,label+' lib'),cell:name(r.cell,label+' cell'),orient,x1,y1,x2,y2,links};
    });
    const data={lib,cell,schematic:raw.schematic,layout:raw.layout,terms,instances,
      originX:number(raw.originX,'originX',true),originY:number(raw.originY,'originY',true),
      tolerance:number(raw.tolerance,'tolerance',true,true),
      masters:mapRows('masters',raw.masters===undefined?[]:raw.masters),
      bindings:mapRows('bindings',raw.bindings===undefined?[]:raw.bindings)};
    // Absent means legacy center estimates. An empty table requires windows
    // but provides none. Both states must survive project serialization.
    if (Object.hasOwn(raw,'openings') || Object.hasOwn(raw,'wires')) {
      if (Object.hasOwn(raw,'windows')) throw Error('单焊窗 windows 不能与多焊窗 openings、wires 同时使用');
      if (!Object.hasOwn(raw,'openings') || !Object.hasOwn(raw,'wires')) throw Error('多焊窗 openings 与键合线 wires 必须同时提供');
      data.openings=mapRows('openings',raw.openings);
      data.wires=mapRows('wires',raw.wires);
      // Bound the actual join before the geometry and report layers allocate
      // any per-instance opening records. Internal/unbound instances cost zero.
      const byMaster=new Map(),instanceMaster=new Map();
      for (const row of data.openings) {
        const key=row.lib+'\t'+row.cell;
        byMaster.set(key,(byMaster.get(key)||0)+1);
      }
      for (const row of instances) instanceMaster.set(row.name,row.lib+'\t'+row.cell);
      let total=0;
      for (const row of data.bindings) {
        total+=byMaster.get(instanceMaster.get(row.instance))||0;
        if (total>65536) throw Error('按已绑定实例展开的焊窗数量超过 65536，请分组核对或缩小实例映射范围');
      }
    } else if (Object.hasOwn(raw,'windows')) data.windows=mapRows('windows',raw.windows);
    emitSnapshot(data,write);
    return data;
  }

  function parse(text) {
    const raw={terms:[],instances:[]},links=[],byName=new Map();
    let ended=false;
    lines(text,sizeLimit,(line,n)=>{
      const failed=msg=>{throw Error('OA 快照第 '+n+' 行，'+msg)};
      if (ended) failed('END 后仍有记录');
      const a=line.split('\t');
      if (n===1) {
        if (a.length!==5 || a[0]!=='PINPLAN_OA' || a[1]!=='1' || a[4]!=='um')
          failed('应为 PINPLAN_OA 版本 1 的 um 快照');
        raw.lib=a[2];raw.cell=a[3];return;
      }
      if (n===2 || n===3) {
        const key=views[n-2];
        if (a.length!==3 || a[0]!=='VIEW' || a[1]!==key || !['present','missing'].includes(a[2]))
          failed('应为 VIEW '+key+' present 或 missing');
        raw[key]=a[2]==='present';return;
      }
      switch (a[0]) {
        case 'TERM':
          if (a.length!==5 || raw.terms.length>=maxTerms) failed('TERM 须有 5 列，总数不超过 '+maxTerms);
          raw.terms.push({view:a[1],name:a[2],direction:a[3],net:a[4]});break;
        case 'INST': {
          if (a.length!==9 || raw.instances.length>=maxInstances) failed('INST 须有 9 列，总数不超过 '+maxInstances);
          if (byName.has(a[1])) failed('实例名重复');
          const item={name:a[1],lib:a[2],cell:a[3],orient:a[4],x1:a[5],y1:a[6],x2:a[7],y2:a[8],links:[]};
          byName.set(item.name,item);raw.instances.push(item);break;
        }
        case 'LINK':
          if (a.length!==4 || links.length>=maxLinks) failed('LINK 须有 4 列，总数不超过 '+maxLinks);
          links.push({instance:a[1],terminal:a[2],net:a[3],line:n});break;
        case 'END':
          if (a.length!==4 || a[1]!==String(raw.terms.length) || a[2]!==String(raw.instances.length) ||
              a[3]!==String(links.length)) failed('END 计数与记录数不符，文件可能截断');
          ended=true;break;
        default: failed('未知记录类型');
      }
    });
    if (!ended) throw Error('OA 快照缺少 END 计数行，文件可能截断');
    for (const {instance,terminal,net,line} of links) {
      const owner=byName.get(instance);
      if (!owner) throw Error('OA 快照第 '+line+' 行，LINK 找不到声明的实例');
      owner.links.push({terminal,net});
    }
    return normalize(raw);
  }

  function writeSnapshot(oa) {
    const chunks=[];
    normalize(oa,line=>chunks.push(line));
    return chunks.join('');
  }
  function writeMap(key,input) {
    const cols=columnNames(key),rows=mapRows(key,input);
    const quote=s=>/[",]/.test(s)?'"'+s.replaceAll('"','""')+'"':s;
    const csv=[cols.join(','),...rows.map(r=>cols.map(k=>quote(String(r[k]))).join(','))].join('\r\n')+'\r\n';
    if (csv.length>mapLimit || (csv.length>mapLimit/3 && byteCount(csv)>mapLimit))
      throw Error('OA 映射 CSV 超出 8 MiB');
    return csv;
  }
  function readMap(key,text) {
    const cols=columnNames(key),rows=[];
    let head,sep;
    lines(text,mapLimit,(line,n)=>{
      const fail=msg=>{throw Error(key+' 第 '+n+' 行，'+msg)};
      if (rows.length>=maxMap) fail('超过 '+maxMap+' 条记录');
      if (!sep) sep=line.includes('\t')&&!line.includes(',')?'\t':',';
      const row=[];
      let i=0;
      for (;;) {
        let v='';
        if (line[i]==='"') {
          i++;
          for (;;) {
            if (i===line.length) fail('引号未闭合');
            if (line[i]!=='"') {v+=line[i++];continue}
            i++;
            if (line[i]!=='"') break;
            v+='"';i++;
          }
          if (i<line.length && line[i]!==sep) fail('引号后有多余字符');
        } else {
          const start=i;
          while(i<line.length && line[i]!==sep)i++;
          v=line.slice(start,i);
          if (v.includes('"')) fail('引号位置错误');
        }
        row.push(v);
        if (row.length>cols.length) fail('列数过多');
        if (i>=line.length) break;
        i++;
      }
      if (!head) {
        if (row.length!==cols.length || !cols.every(c=>row.includes(c))) fail('表头应包含 '+cols.join(','));
        head=row;
      } else {
        if (row.length!==cols.length) fail('列数与表头不符');
        rows.push(Object.fromEntries(head.map((k,j)=>[k,row[j]])));
      }
    });
    if (!head) throw Error(key+' 映射表缺少表头');
    return mapRows(key,rows);
  }
  return {normalize,parse,writeSnapshot,writeMap,readMap};
})();

export function parseOASnapshot(text) { return ppOAInput.parse(text); }
export function normalizeOA(raw) { return ppOAInput.normalize(raw); }
export function oaSnapshotTSV(oa) { return ppOAInput.writeSnapshot(oa); }
export function oaMapCSV(key,rows) { return ppOAInput.writeMap(key,rows); }
export function parseOAMap(key,text) { return ppOAInput.readMap(key,text); }
