// The library supplies declared capabilities only. No foundry/device defaults.
const pinPlanAsic = (() => {
  const layouts = {
    cells:['cell','kind','direction','voltage','standards','maxDrive','width','depth'],
    pads:['pad','cell','x','y','side','locked','source'],
    leads:['pin','x','y','source']
  };
  const names = {cells:'IO 单元库', pads:'PAD 表', leads:'引线端点表'};
  const settings = ['dieWidth','dieHeight','inset','packageWidth','packageHeight','leadInset',
    'minPitch','minGap','maxLength','maxAngle','isolation'];
  const positive = new Set(['width','depth','dieWidth','dieHeight','packageWidth','packageHeight','maxLength']);
  const kinds = ['io','clock','analog','power','ground','reserved'];
  const aliases = {
    cell:['cellname','iocell','单元','单元名','IO单元'], kind:['type','类型','单元类型'],
    direction:['dir','方向'], voltage:['voltagev','电压','电压v'],
    standards:['standard','iostandards','标准','允许标准','IO标准'], maxDrive:['maxdrivema','驱动上限','驱动上限ma','最大驱动','最大驱动ma'],
    width:['widthum','宽度','宽度um','单元宽度'], depth:['depthum','深度','深度um','单元深度'],
    pad:['padname','焊盘','焊盘名','焊盘号'], x:['xum','x坐标'], y:['yum','y坐标'], side:['边','侧别','所在边'],
    locked:['lock','锁定'], source:['来源','坐标来源'], pin:['packagepin','管脚','管脚号','封装管脚','引脚','引脚号']
  };
  const enumNames = {
    kind:{数字:'io',时钟:'clock',模拟:'analog',电源:'power',地:'ground',保留:'reserved'},
    direction:{in:'input',out:'output','i/o':'inout',bidir:'inout',输入:'input',输出:'output',双向:'inout'}
  };
  const rowLimit = 4096, charLimit = 4 * 1024 * 1024;
  function fields(key) {
    if (typeof key !== 'string' || !Object.hasOwn(layouts,key)) throw Error('ASIC 表名应为 cells、pads 或 leads');
    return layouts[key];
  }
  function checkObject(raw, allowed, label) {
    if (!raw || typeof raw!=='object' || Array.isArray(raw)) throw Error(label+'应为对象');
    for (const key of Object.keys(raw)) if (!allowed.includes(key)) throw Error(label+'含未知字段 '+key.slice(0,60));
  }
  function measure(raw,key,label) {
    if (raw==null || (typeof raw==='string' && !raw.trim())) return null;
    const max = key==='maxAngle' ? 90 : 1e7;
    const signed = key==='x' || key==='y';
    const range = signed ? '±10000000 µm' : key==='maxAngle' ? '0 至 90°' :
      (positive.has(key) ? '大于 0 且不超过 10000000 µm' : '0 至 10000000 µm');
    const invalid = () => { throw Error(label+' '+key+' 需要有效数值，范围为 '+range); };
    if (typeof raw==='string') {
      const v=raw.trim().replace(key==='maxAngle' ? /\s*°$/ : /\s*(?:u|µ|μ)m$/i,'');
      if (v.length>80 || !/^-?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(v)) invalid();
      raw=Number(v);
      if (raw===0 && /[1-9]/.test(v.split(/[eE]/)[0])) invalid();
    }
    if (!Number.isFinite(raw) || Math.abs(raw)>max || (!signed && raw<0) || (positive.has(key) && raw===0)) invalid();
    return raw===0 ? 0 : raw;
  }
  function value(raw,key,label) {
    const fail = why=>{ throw Error(label+' '+key+' '+why); };
    if (['x','y','width','depth'].includes(key)) return measure(raw,key,label);
    if (raw==null) raw='';
    if (key==='locked' && typeof raw==='boolean') return raw;
    if (Number.isFinite(raw) && ['locked','pin','pad','voltage','maxDrive'].includes(key)) raw=String(raw);
    if (typeof raw!=='string') fail('应为文本');
    let s=raw.trim();
    if (s.length>(key==='standards'?512:128)) fail('字段过长');
    if (/[\x00-\x1f\x7f-\x9f\u200B-\u200F\u2028-\u202E\u2066-\u2069\uFEFF\uFFFD]/.test(s) ||
        (key!=='voltage' && /^[=+\-@]/.test(s.normalize('NFKC').trimStart()))) fail('含控制字符或公式前缀');
    if (key==='locked') {
      if (/^(?:true|yes|1|是|锁定)$/i.test(s)) return true;
      if (/^(?:false|no|0|否|未锁定)?$/i.test(s)) return false;
      fail('应为 true 或 false');
    }
    if (!s) return key==='source' ? 'imported' : '';
    switch (key) {
      case 'cell':
        if (!/^[\p{L}\p{N}_$][\p{L}\p{N}_.$:/\[\]-]*$/u.test(s)) fail('单元标识无效');
        break;
      case 'pin':
        if (!/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(s)) fail('管脚号无效');
        s=s.toUpperCase();
        break;
      case 'kind':
      case 'direction':
      case 'source':
      case 'side': {
        s=key==='side' ? s.toUpperCase() : s.toLowerCase();
        const allowed = {kind:kinds,direction:['input','output','inout'],side:['N','E','S','W'],
          source:['manual','imported','candidate','demo']}[key];
        if (enumNames[key] && Object.hasOwn(enumNames[key],s)) s=enumNames[key][s];
        if (!allowed.includes(s)) fail('应为 '+allowed.join(' / '));
        break;
      }
      case 'voltage':
      case 'maxDrive': {
        const voltage=key==='voltage';
        s=s.replace(voltage ? /\s*v$/i : /\s*ma$/i,'');
        if (!/^-?(?:\d+(?:\.\d{0,6}0*)?|\.\d{1,6}0*)$/.test(s) || Math.abs(Number(s))>1e6 ||
            (!voltage && Number(s)<=0)) fail(voltage?'应为十进制电压（V），最多六位小数':'应为正驱动电流（mA），最多六位小数');
        s=String(Number(s));
        break;
      }
      case 'standards': {
        const values=s.split('|').map(v=>v.trim());
        if (values.some(v=>v.length>128 || !/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(v))) fail('标准名无效，多个标准用 | 分隔');
        s=[...new Set(values.map(v=>v.toUpperCase()))].join('|');
        break;
      }
    }
    return s;
  }
  function rowsFor(key,raw,lines) {
    const cols=fields(key), id=cols[0], seen=new Map();
    if (!Array.isArray(raw) || raw.length>rowLimit) throw Error(names[key]+'应为不超过 4096 行的数组');
    return Array.from(raw,(row,i)=>{
      const n=lines ? lines[i] : i+1, label=names[key]+'第 '+n+' 行';
      checkObject(row,cols,label);
      const entry={};
      for (const k of cols) entry[k]=value(Object.hasOwn(row,k)?row[k]:undefined,k,label);
      if (!entry[id]) throw Error(label+'缺少 '+id);
      if (seen.has(entry[id])) throw Error(label+'与第 '+seen.get(entry[id])+' 行重复 '+entry[id]);
      seen.set(entry[id],n);
      return entry;
    });
  }
  function normalize(raw) {
    checkObject(raw,[...settings,...Object.keys(layouts)],'ASIC 配置');
    const out={};
    for (const k of settings) out[k]=measure(Object.hasOwn(raw,k)?raw[k]:null,k,'ASIC 配置');
    for (const key of Object.keys(layouts)) out[key]=rowsFor(key,Object.hasOwn(raw,key)?raw[key]:[]);
    return out;
  }

  function headerToken(s) {
    return s.toLowerCase().replace(/[µμ]/g,'u').replace(/[\s_()（）-]/g,'');
  }
  // One record per line. Quoted cells may include commas or escaped quotes.
  function readCSV(key,text) {
    const cols=fields(key), mapping=new Map();
    if (typeof text!=='string' || text.length>charLimit || /[\u0000\uFFFD]/.test(text))
      throw Error(names[key]+' 需要不超过 4 Mi 字符的 UTF-8 文本');
    for (const k of cols) for (const name of [k,...aliases[k]]) mapping.set(headerToken(name),k);
    const rows=[], lines=[];
    let header, sep, pos=0, n=0;
    while (pos<text.length) {
      let end=text.indexOf('\n',pos);
      if (end===-1) end=text.length;
      const line=text.slice(pos,end).replace(/\r$/,'');
      pos=end+1; n++;
      const bad=why=>{ throw Error(names[key]+' CSV 第 '+n+' 行'+why); };
      if (!line.trim() && !line.includes('\t')) continue;
      if (line.length>16384) bad('过长');
      if (!sep) sep=line.includes('\t')&&!line.includes(',')?'\t':',';
      const fields=[];
      let i=0;
      for (;;) {
        if (fields.length>=cols.length) bad('列数过多');
        while (line[i]===' ' || (i===0 && line[i]==='\uFEFF')) i++;
        let s='';
        if (line[i]==='"') {
          i++;
          for (;;) {
            if (i>=line.length) bad('引号未闭合，字段不能跨行');
            if (line[i]!=='"') {s+=line[i++];continue}
            i++;
            if (line[i]!=='"') break;
            s+='"'; i++;
          }
          while (line[i]===' ') i++;
          if (i<line.length && line[i]!==sep) bad('引号后有多余字符');
        } else {
          const start=i;
          while (i<line.length && line[i]!==sep) i++;
          s=line.slice(start,i);
          if (s.includes('"')) bad('引号位置错误');
        }
        fields.push(s.trim());
        if (i>=line.length) break;
        i++;
      }
      if (!header) {
        header=fields.map(v=>{
          const k=mapping.get(headerToken(v));
          if (!k) bad('含未知列 '+(v.slice(0,60)||'（空）'));
          return k;
        });
        if (header.length!==new Set(header).size) bad('含重复表头');
        if (!header.includes(cols[0])) bad('缺少 '+cols[0]+' 列');
      } else {
        if (fields.length!==header.length) bad('列数与表头不符');
        if (rows.length>=rowLimit) bad('超过 4096 行');
        rows.push(Object.fromEntries(header.map((k,j)=>[k,fields[j]])));
        lines.push(n);
      }
    }
    if (!header) throw Error(names[key]+' CSV 缺少表头');
    return rowsFor(key,rows,lines);
  }
  function writeCSV(key,raw) {
    const cols=fields(key), rows=rowsFor(key,raw), lines=[cols.join(',')];
    for (const row of rows) {
      lines.push(cols.map(k=>{
        const text=String(row[k]??'');
        return /[",]/.test(text) ? '"'+text.replaceAll('"','""')+'"' : text;
      }).join(','));
    }
    const csv=lines.join('\r\n')+'\r\n';
    if (csv.length>charLimit) throw Error(names[key]+'导出超出 4 Mi 字符');
    return csv;
  }
  return {normalize,readCSV,writeCSV};
})();

export function normalizeAsic(raw) {
  return pinPlanAsic.normalize(raw);
}
export function parseAsicCSV(key,text) {
  return pinPlanAsic.readCSV(key,text);
}
export function asicCSV(key,rows) {
  return pinPlanAsic.writeCSV(key,rows);
}

// Geometry and the original port/pin checks are independent of this library.
export function inspectCells(project) {
  if (!project.asic) return [];
  const {cells,pads}=project.asic;
  const byCell=new Map(cells.map(cell=>[cell.cell,cell]));
  const byPad=new Map(pads.map(pad=>[pad.pad,pad]));
  const byPin=new Map(project.pins.map(pin=>[pin.pin,pin]));
  const issues=[];
  for (const port of project.ports) {
    const pin=byPin.get(port.pin), pad=pin?.pad && byPad.get(pin.pad);
    if (!pad) continue; // Missing mapping or physical endpoint is reported by the geometry pass.
    const add=(level,code,message)=>issues.push({level,code,message,ports:[port.name],pins:[pin.pin],pads:[pad.pad]});
    const pending=(code,message)=>add('unknown',code,message);
    const error=(code,message)=>add('error',code,message);
    const prefix=`PAD ${pad.pad}（${port.name}）`;
    if (!pad.cell) {
      pending('CELL_MISSING',prefix+' 未指定 IO 单元。');
      continue;
    }
    const cell=byCell.get(pad.cell);
    if (!cell) {
      if (!cells.length) pending('CELL_LIBRARY_MISSING',prefix+' 未提供单元库，无法核对 '+pad.cell+'。');
      else error('CELL_NOT_FOUND',prefix+' 引用的单元 '+pad.cell+' 不在当前库中。');
      continue;
    }
    const label=prefix+' 使用的 '+cell.cell;
    if (!cell.kind) pending('CELL_KIND_MISSING',label+' 未声明类型。');
    else if (port.kind && cell.kind!==port.kind) error('CELL_KIND',`${label} 为 ${cell.kind}，端口需要 ${port.kind}。`);
    if (cell.voltage==='' || cell.voltage==null) pending('CELL_VOLTAGE_MISSING',label+' 未声明电压。');
    else if (port.voltage!=='' && port.voltage!=null && Number(cell.voltage)!==Number(port.voltage))
      error('CELL_VOLTAGE',`${label} 标称 ${cell.voltage} V，端口要求 ${port.voltage} V。`);
    if (['power','ground'].includes(port.kind)) continue;
    if (!cell.direction) pending('CELL_DIRECTION_MISSING',label+' 未声明方向。');
    else if (port.direction && cell.direction!=='inout' && cell.direction!==port.direction)
      error('CELL_DIRECTION',`${label} 只支持 ${cell.direction}，端口要求 ${port.direction}。`);
    if (!['io','clock'].includes(port.kind)) continue;
    if (!cell.standards) pending('CELL_STANDARDS_MISSING',label+' 未声明允许的 IO 标准。');
    else if (port.standard && !cell.standards.split('|').includes(port.standard))
      error('CELL_STANDARD',`${label} 不支持 ${port.standard}。`);
    if (port.drive) {
      if (!cell.maxDrive) pending('CELL_DRIVE_MISSING',label+' 未声明驱动上限。');
      else if (Number(port.drive)>Number(cell.maxDrive))
        error('CELL_DRIVE',`${label} 驱动上限为 ${cell.maxDrive} mA，端口要求 ${port.drive} mA。`);
    }
  }
  return issues;
}
