import { normalizeAsic } from './asic.mjs';
import { readPadLEF } from './lef.mjs';
import { normalizeOA, parseOASnapshot } from './oa-input.mjs';

// These three tables are deliberately separate from oa.masters (which maps
// readback terminals) and from the pre-existing per-pin routing tables.
const ppPlannerTables=(()=>{
  const schema={
    modules:['name','x','y'],
    links:['port','module','weight','side','cell'],
    masters:['cell','lib','master','west','south','east','north']
  };
  const labels={modules:'模块位置',links:'端口约束',masters:'原生单元映射'};
  const aliases={
    name:['模块','模块名','名称','module'],x:['xum','x坐标','x坐标um','横坐标'],y:['yum','y坐标','y坐标um','纵坐标'],
    port:['portname','端口','端口名','信号名'],module:['模块','模块名','所属模块','目标模块'],
    weight:['权重','连接权重'],side:['边','侧别','指定边','所在边'],cell:['iocell','逻辑单元','IO单元','单元','单元名','指定单元'],
    lib:['library','库','库名','OA库','原生库'],master:['主单元','主单元名','原生单元','OA单元','mastercell'],
    west:['W','西','西边','西侧','西侧朝向'],south:['S','南','南边','南侧','南侧朝向'],
    east:['E','东','东边','东侧','东侧朝向'],north:['N','北','北边','北侧','北侧朝向']
  };
  const orient=['R0','R90','R180','R270','MX','MY','MXR90','MYR90'];
  const controls=/[\p{Cc}\p{Cf}\p{Cs}\u2028\u2029\uFFFD]/u;
  const token=s=>s.toLowerCase().replace(/[µμ]/g,'u').replace(/[ _()（）-]/g,'');
  function fields(key){
    if(typeof key!=='string'||!Object.hasOwn(schema,key))throw Error('规划表名应为 modules、links 或 masters。');
    return schema[key];
  }
  function value(k,raw,label){
    const fail=why=>{throw Error(label+' '+k+' '+why)};
    if(typeof raw==='string'&&(raw.length>256||controls.test(raw)))fail('过长或含控制字符');
    const v=typeof raw==='string'?raw.trim():raw;
    if(k==='x'||k==='y'||k==='weight'){
      const weight=k==='weight';
      if(weight&&(v==null||v===''))return 1;
      const invalid=()=>fail(weight?'权重需为正数且不超过 10000000':'坐标需为 ±10000000 µm 内的数值');
      let number=v;
      if(typeof v==='string'){
        const s=weight?v:v.replace(/ *(?:u|µ|μ)m$| *微米$/i,'');
        if(s.length>80||!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(s))invalid();
        number=Number(s);
        if(!number&&/[1-9]/.test(s.split(/[eE]/)[0]))invalid();
      }
      if(!Number.isFinite(number)||Math.abs(number)>1e7||weight&&number<=0)invalid();
      return number===0?0:number;
    }
    const s=v??'';
    if(typeof s!=='string'||s.length>128||/^[=+\-@]/.test(s.normalize('NFKC').trimStart()))fail('需要安全的文本标识');
    if(!s)return '';
    if(k==='port'){
      const port=s.replace(/<([0-9]+)>$/,'[$1]');
      if(!/^[A-Za-z_][A-Za-z0-9_$]*(?:\[(?:0|[1-9]\d*)\])?$/.test(port))fail('应为端口名或逐位名称，如 data[3]');
      return port;
    }
    if(k==='side'){
      if(!/^[WSEN]$/i.test(s))fail('应为 W、S、E、N 或留空');
      return s.toUpperCase();
    }
    if(k==='lib'||k==='master'){
      if(!/^[A-Za-z0-9_$][A-Za-z0-9_.$-]*$/.test(s))fail('原生标识符不能包含路径、引号或空白');
    }else if(k==='cell'){
      if(!/^[\p{L}\p{N}_$][\p{L}\p{N}_.$:/\[\]-]*$/u.test(s))fail('逻辑单元名无效');
    }else if(k==='name'||k==='module'){
      if(!/^[\p{L}\p{N}_$][\p{L}\p{M}\p{N}_.$:/,\[\] ()（）-]*$/u.test(s))fail('模块名无效');
    }else{
      if(!orient.includes(s.toUpperCase()))fail('朝向应为 '+orient.join('、')+' 或留空');
      return s.toUpperCase();
    }
    return s;
  }
  function normalize(key,rows,lines){
    const cols=fields(key),id=cols[0],seen=new Map();
    if(!Array.isArray(rows)||rows.length>4096)throw Error(labels[key]+'表应为不超过 4096 行的数组。');
    return Array.from(rows,(r,i)=>{
      const n=lines?lines[i]:i+1,where=labels[key]+'表第 '+n+' 行';
      if(!r||typeof r!=='object'||Array.isArray(r))throw Error(where+'应为对象');
      for(const field of Object.keys(r))if(!cols.includes(field))throw Error(where+'含未知字段 '+field.slice(0,60));
      const row={};
      for(const k of cols)row[k]=value(k,Object.hasOwn(r,k)?r[k]:null,where);
      if(!row[id])throw Error(where+'缺少 '+id);
      if(seen.has(row[id]))throw Error(where+'与第 '+seen.get(row[id])+' 行重复 '+row[id]);
      seen.set(row[id],n);
      if(key==='masters'&&!!row.lib!==!!row.master)throw Error(where+'的 lib 和 master 应同时填写或同时留空。');
      return row;
    });
  }
  function cells(line,sep,max,fail){
    const out=[];
    let i=0;
    for(;;){
      if(out.length>=max)fail('列数过多');
      while(line[i]===' ')i++;
      let field='';
      if(line[i]==='"'){
        i++;
        for(;;){
          if(i>=line.length)fail('引号未闭合，字段不能跨行');
          if(line[i]!=='"'){field+=line[i++];continue}
          i++;
          if(line[i]!=='"')break;
          field+='"';i++;
        }
        while(line[i]===' ')i++;
        if(i<line.length&&line[i]!==sep)fail('引号后有多余字符');
      }else{
        const start=i;
        while(i<line.length&&line[i]!==sep)i++;
        field=line.slice(start,i);
        if(field.includes('"'))fail('引号位置错误');
      }
      if(controls.test(field))fail('含控制字符');
      out.push(field);
      if(i===line.length)return out;
      i++;
    }
  }
  function read(key,text){
    const cols=fields(key),alias=new Map(),limit=4*1024*1024;
    if(typeof text!=='string'||text.length>limit||text.length>limit/3&&new TextEncoder().encode(text).length>limit)
      throw Error(labels[key]+'表需要不超过 4 MiB 的 UTF-8 文本。');
    for(const k of cols)for(const name of [k,...aliases[k]])alias.set(token(name),k);
    const rows=[],lines=[],body=text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');
    let head,sep,n=0,pos=0;
    while(pos<body.length){
      let end=body.indexOf('\n',pos);
      if(end<0)end=body.length;
      const line=body.slice(pos,end);pos=end+1;n++;
      const fail=why=>{throw Error(labels[key]+' CSV 第 '+n+' 行'+why)};
      if(line.length>16384)fail('过长');
      if(/^ *$/.test(line))continue;
      if(!sep)sep=line.includes('\t')?'\t':',';
      const fields=cells(line,sep,cols.length,fail);
      if(!head){
        head=fields.map(s=>{
          const k=alias.get(token(s));
          if(!k)fail('含未知列 '+(s.slice(0,60)||'（空）'));
          return k;
        });
        if(new Set(head).size!==head.length)fail('含重复表头');
        for(const k of key==='modules'?cols:[cols[0]])if(!head.includes(k))fail('缺少 '+k+' 列');
      }else{
        if(fields.length!==head.length)fail('列数与表头不符');
        if(rows.length>=4096)fail('超过 4096 行');
        rows.push(Object.fromEntries(head.map((k,i)=>[k,fields[i]])));lines.push(n);
      }
    }
    if(!head)throw Error(labels[key]+' CSV 缺少表头。');
    return normalize(key,rows,lines);
  }
  function write(key,rows){
    const cols=fields(key),quote=v=>/[",]/.test(v)?'"'+String(v).replaceAll('"','""')+'"':String(v);
    return [cols.join(','),...normalize(key,rows).map(r=>cols.map(k=>quote(r[k])).join(','))].join('\r\n')+'\r\n';
  }
  return {normalize,read,write};
})();
export function normalizePlannerRows(key,rows){return ppPlannerTables.normalize(key,rows)}
export function parsePlannerCSV(key,text){return ppPlannerTables.read(key,text)}
export function plannerCSV(key,rows){return ppPlannerTables.write(key,rows)}


// Resolve the unrotated master footprint once per OA master. The input
// bounding box is in top-level coordinates, so 90° rotations (also after
// mirroring) exchange its axes. Repeated instances must agree within the
// same 1e-6 µm comparison tolerance as the OA readback audit.
const ppIOLibrary=(()=>{
  const sides={W:'west',S:'south',E:'east',N:'north'};
  const swap=o=>['R90','R270','MXR90','MYR90'].includes(o);
  const identity=(lib,master)=>lib+'\t'+master;
  const epsilon=1e-6;
  function collectOA(oa){
    const groups=new Map(),alias=new Map(),ref=new Map();
    if(!oa)return {groups,alias,ref};
    const bindings=new Map(oa.bindings.map(r=>[r.instance,r.side]));
    for(const row of oa.masters){
      const key=identity(row.lib,row.cell);
      alias.set(key,row.ioCell);
      if(!ref.has(row.ioCell))ref.set(row.ioCell,[]);
      ref.get(row.ioCell).push(key);
    }
    for(const inst of oa.instances){
      const key=identity(inst.lib,inst.cell);
      let x=inst.x2-inst.x1,y=inst.y2-inst.y1;
      if(swap(inst.orient))[x,y]=[y,x];
      if(!groups.has(key))groups.set(key,{x,y,xMin:x,xMax:x,yMin:y,yMax:y,count:0,orientations:new Map()});
      const group=groups.get(key);
      group.count++;
      group.xMin=Math.min(group.xMin,x);group.xMax=Math.max(group.xMax,x);
      group.yMin=Math.min(group.yMin,y);group.yMax=Math.max(group.yMax,y);
      const side=bindings.get(inst.name);
      if(side)group.orientations.set(side+inst.orient,{side,orient:inst.orient,instance:inst.name});
    }
    return {groups,alias,ref};
  }
  function audit(raw,masters=[],{lef='',oa=null}={}){
    const cells=normalizeAsic({cells:raw}).cells;
    const maps=new Map(normalizePlannerRows('masters',masters).map(m=>[m.cell,m]));
    const snapshot=typeof oa==='string'?parseOASnapshot(oa):oa==null?null:normalizeOA(oa);
    const {groups,alias,ref}=collectOA(snapshot);
    if(typeof lef!=='string')throw Error('LEF 应为 UTF-8 文本。');
    const macros=new Map((lef.trim()?readPadLEF(lef).cells:[]).map(r=>[r.cell,r]));
    const names=new Set(cells.map(c=>c.cell)),used=new Set();
    const rows=[],issues=[],notes=[];
    if(!cells.length)issues.push({level:'unknown',code:'IO_LIBRARY_EMPTY',message:'尚未提供 IO 单元电气声明。'});
    for(const m of maps.values())if(!names.has(m.cell))issues.push({
      level:'error',code:'IO_MASTER_UNDECLARED',cell:m.cell,message:'原生映射引用未声明的 IO 单元 '+m.cell+'。'});
    for(const c of cells){
      const cell=c.cell,m=maps.get(cell),lib=m?.lib||'',master=m?.master||'';
      const codes=[],sources={width:'',depth:''},evidence=[];
      let status='ok';
      function problem(level,code,message){
        if(!codes.includes(code))codes.push(code);
        if(level==='error'||status!=='error')status=level;
        issues.push({level,code,cell,message:cell+' · '+message});
      }
      // An OA readback mapping can corroborate an outline, but cannot
      // authorize native placement without an explicit side orientation.
      const linked=ref.get(cell)||[];
      const key=lib?identity(lib,master):linked.length===1?linked[0]:'';
      const group=groups.get(key);
      const declaredSides=Object.keys(sides).filter(side=>m?.[sides[side]]);
      const wrongAlias=lib&&alias.has(key)&&alias.get(key)!==cell;
      const along=(side,orient)=>['W','E'].includes(side)===swap(orient);
      const axes=new Set(declaredSides.map(side=>along(side,m[sides[side]])));
      if(group&&!wrongAlias)for(const {side,orient} of group.orientations.values())axes.add(along(side,orient));
      // In the absence of an orientation map, follow PinPlan's LEF convention.
      const alongX=!axes.has(false);
      const macro=macros.get(master||key.split('\t')[1]||cell);
      const square=(x,y)=>x!=null&&y!=null&&Math.abs(x-y)<=epsilon;
      const squareKnown=square(c.width,c.depth)||square(macro?.width,macro?.depth)||!wrongAlias&&square(group?.x,group?.y);
      const mixed=axes.size>1&&!squareKnown;
      if(mixed)problem('error','IO_AXIS_CONFLICT','各边朝向对应的沿边轴不一致，请核对主单元的本地宽深方向。');
      if(wrongAlias)
        problem('error','IO_OA_ALIAS','OA 已将 '+lib+'/'+master+' 映射到其他逻辑单元。');
      if(group&&lib)for(const {side,orient,instance} of group.orientations.values()){
        const expected=m[sides[side]];
        if(expected&&expected!==orient){
          problem('error','IO_OA_ORIENTATION','OA 实例 '+instance+' 在 '+side+' 边为 '+orient+'，映射要求 '+expected+'。');
          break;
        }
      }
      const add=(source,name,x,y)=>evidence.push({source,name,width:alongX?x:y,depth:alongX?y:x});
      evidence.push({source:'cells',name:cell,width:c.width,depth:c.depth});
      // An explicit physical name must not borrow a different LEF macro
      // simply because that macro happens to match the logical alias.
      if(macro&&!mixed){
        used.add(macro.cell);add('LEF',macro.cell,macro.width,macro.depth);
      }
      if(group&&!mixed&&!wrongAlias&&!codes.includes('IO_OA_ORIENTATION')){
        if(group.xMax-group.xMin>epsilon||group.yMax-group.yMin>epsilon)
          problem('error','IO_OA_EXTENT','同一 OA 主单元的实例外框尺寸不一致，已停止用该组实例补齐尺寸。');
        else add('OA',key.replace('\t','/'),group.x,group.y);
      }
      for(const field of ['width','depth']){
        const values=evidence.filter(r=>r[field]!=null);
        const label=field==='width'?'沿边宽度':'法向深度';
        if(!values.length){
          problem('unknown','IO_'+field.toUpperCase()+'_MISSING','缺少'+label+'。');continue;
        }
        const conflict=Math.max(...values.map(t=>t[field]))-Math.min(...values.map(t=>t[field]))>epsilon;
        if(conflict){
          problem('error','IO_'+field.toUpperCase()+'_CONFLICT',label+'冲突，'+values.map(t=>t.source+' '+t[field]+' µm').join('，')+'。');
          if(c[field]==null)continue;
        }
        c[field]=values[0][field];sources[field]=values[0].source;
      }
      // Presence checks depend on the declared purpose. Never infer an
      // electrical capability from a name, LEF CLASS, pad pin, or OA net.
      if(!c.kind)problem('unknown','IO_KIND_MISSING','缺少单元用途。');
      if(c.kind!=='reserved'){
        if(!c.voltage)problem('unknown','IO_VOLTAGE_MISSING','缺少标称电压。');
        else if(c.kind&&(c.kind==='ground'?+c.voltage!==0:['clock','io'].includes(c.kind)?+c.voltage<=0:+c.voltage===0))
          problem('error','IO_VOLTAGE_CONFLICT','标称电压与声明的单元用途不匹配。');
        if(['io','clock','analog'].includes(c.kind)&&!c.direction)
          problem('unknown','IO_DIRECTION_MISSING','缺少输入输出方向。');
        if(c.kind==='io'||c.kind==='clock'){
          if(!c.standards)problem('unknown','IO_STANDARDS_MISSING','缺少允许的 IO 标准。');
          if(['output','inout'].includes(c.direction)&&!c.maxDrive)
            problem('unknown','IO_DRIVE_MISSING','缺少输出驱动上限。');
        }
      }
      const usable=status==='ok'&&c.kind!=='reserved';
      rows.push({...c,lib,master,instances:group?.count||0,sources,evidence,status,codes,usable,
        nativeSides:usable&&lib?declaredSides:[]});
    }
    notes.push('仅使用电气表中声明的用途、方向、电压、标准和驱动。未旋转的主单元默认以 X 为沿边宽度，已提供朝向映射时按映射换算。');
    if(macros.size)notes.push('读取 '+macros.size+' 个外围 PAD 宏，匹配 '+used.size+' 个。未匹配宏不参与选型。');
    if(snapshot)notes.push('读取 OA 快照 '+snapshot.lib+'/'+snapshot.cell+' 的 '+snapshot.instances.length+' 个实例。外框按主单元名和实际库名核对。');
    const incomplete=rows.filter(r=>r.usable&&r.nativeSides.length<4).length;
    if(incomplete)notes.push(incomplete+' 个可选单元尚未提供完整四边原生映射。缺少映射的边不能用于原生放置。');
    return {cells,rows,issues,notes};
  }
  return audit;
})();
export function auditIOLibrary(cells,masters,options){return ppIOLibrary(cells,masters,options)}
