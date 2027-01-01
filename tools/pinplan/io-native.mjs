import { fillPerimeter } from './io-perimeter.mjs';

// PinPlan exports a placement recipe, not a PDK library or layout.
// Generated SKILL contains only literal, allow-listed identifiers and numbers.
const ppRingNativeDirections={W:'west',S:'south',E:'east',N:'north'};
const ppRingNativeOrients=['R0','R90','R180','R270','MX','MY','MXR90','MYR90'];
const ppRingNativeColumns=['pad','lib','master','view','orient','x','y','width','height'];
const ppRingNativeTol=1e-7;
function ppRingNativeName(s){
  return typeof s==='string'&&/^[A-Za-z0-9_$][A-Za-z0-9_.$-]{0,127}$/.test(s);
}

function ppRingNativeScript(rows){
  const n=x=>x.toFixed(12).replace(/0+$/,'').replace(/[.]$/,'.0');
  const data=rows.map(({pad,lib,master,orient,x,y,width,height})=>
    '    list("'+pad+'" "'+lib+'" "'+master+'" "'+orient+'" '+[x,y,width,height].map(n).join(' ')+')').join('\n');
  return String.raw`;; PinPlan 2.1 | explicit creation in a separate, pre-existing PP_TEST_* library.
;; Loading only defines functions. Place layout instances in an entirely new cell.
;; No wiring, connectivity, DRC, LVS, PEX or signoff. Units are microns.
;; Example (change all arguments before use):
;; ppRingCreateTest("PP_TEST_demo" "PP_RING_demo" "/tmp/ring_new.tsv")
;; Use a private test library directory with the same basename as its library.
;; The saved test cell is retained if a later readback or file operation fails.

procedure(ppRingNativePlan()
  list(
${data}
  )
)

procedure(ppRingNativeFile(path)
  unless(stringp(path) && strlen(path)<=4096 &&
         pcreMatchp("^/([A-Za-z0-9_][A-Za-z0-9_.-]*/)*[A-Za-z0-9_][A-Za-z0-9_.-]*[.]tsv$" path) &&
         !pcreMatchp("[[:cntrl:]]" path) && !isFile(path) && !isDir(path) && !isLink(path)
    error("PinPlan: provide a new absolute .tsv path outside the library.\n"))
  t
)

procedure(ppRingNativeTarget(lib cell path)
  let((dd dir)
    unless(stringp(lib) && stringp(cell) && pcreMatchp("^PP_TEST_[A-Za-z0-9_]{1,48}$" lib) &&
           pcreMatchp("^PP_RING_[A-Za-z0-9_]{1,48}$" cell) &&
           !pcreMatchp("[[:cntrl:]]" lib) && !pcreMatchp("[[:cntrl:]]" cell)
      error("PinPlan: dedicated PP_TEST_* library and new PP_RING_* cell required.\n"))
    ppRingNativeFile(path)
    dd=ddGetObj(lib)
    unless(dd error("PinPlan: test library is not mapped.\n"))
    dir=dd~>readPath
    unless(stringp(dir) && dd~>writePath==dir && isDir(dir) && !isLink(dir) &&
           pcreMatchp(strcat("/" lib "$") dir) &&
           substring(path 1 min(strlen(path) strlen(dir)+1))!=strcat(dir "/")
      error("PinPlan: test library must be private, mapped to its own directory, and separate from the TSV.\n"))
    when(ddGetObj(lib cell) || dbFindOpenCellView(dd cell "layout")
      error("PinPlan: cell or view already exists. Nothing will be replaced.\n"))
    dd
  )
)

procedure(ppRingNativeBox(box)
  let((lo hi)
    unless(box error("PinPlan: missing layout bounding box.\n"))
    lo=lowerLeft(box) hi=upperRight(box)
    unless(xCoord(hi)>xCoord(lo) && yCoord(hi)>yCoord(lo)
      error("PinPlan: invalid bounding box.\n"))
    list((xCoord(lo)+xCoord(hi))/2.0 (yCoord(lo)+yCoord(hi))/2.0
         xCoord(hi)-xCoord(lo) yCoord(hi)-yCoord(lo))
  )
)

procedure(ppRingNativeSize(row box)
  unless(abs(caddr(box)-nth(6 row))<=0.0000001 && abs(nth(3 box)-nth(7 row))<=0.0000001
    error("PinPlan: transformed master dimensions disagree for %s.\n" car(row)))
  t
)

procedure(ppRingNativeInspect(cv rows)
  let((byName inst box row result)
    unless(cv~>userUnits=="micron" && !cv~>mosaics && !cv~>shapes &&
           length(cv~>instances)==length(rows)
      error("PinPlan: unexpected layout contents or units.\n"))
    byName=makeTable('ppRingNativeByName nil)
    foreach(inst cv~>instances
      when(byName[inst~>name] error("PinPlan: duplicate instance name.\n"))
      byName[inst~>name]=inst)
    foreach(row rows
      inst=byName[car(row)]
      unless(inst && inst~>libName==cadr(row) && inst~>cellName==caddr(row) &&
             inst~>viewName=="layout" && inst~>orient==nth(3 row)
        error("PinPlan: missing instance or changed master/orientation for %s.\n" car(row)))
      box=ppRingNativeBox(inst~>bBox)
      ppRingNativeSize(row box)
      unless(abs(car(box)-nth(4 row))<=0.0000001 && abs(cadr(box)-nth(5 row))<=0.0000001
        error("PinPlan: center mismatch or database grid rounding for %s.\n" car(row)))
      result=cons(list(inst~>name inst~>libName inst~>cellName inst~>viewName inst~>orient box) result))
    reverse(result)
  )
)

procedure(ppRingCreateTest(lib cell path)
  let((dd tf rows masters opened row key src mv orient box pos placements item cv inst check
       observed out root readDir)
    dd=ppRingNativeTarget(lib cell path)
    root=dd~>writePath
    tf=techGetTechFile(dd)
    unless(tf error("PinPlan: attach the master technology to the test library first.\n"))
    rows=ppRingNativePlan()
    masters=makeTable('ppRingNativeMasters nil)
    unwindProtect(
      progn(
        ;; All distinct masters are opened read-only before creating any view.
        foreach(row rows
          key=strcat(cadr(row) "/" caddr(row))
          mv=masters[key]
          unless(mv
            src=ddGetObj(cadr(row))
            unless(src && src!=dd && cadr(row)!=lib && src~>readPath!=root &&
                   ddGetObj(cadr(row) caddr(row) "layout")
              error("PinPlan: missing master or destination library alias for %s.\n" key))
            readDir=src~>readPath
            when(stringp(readDir) && substring(path 1 min(strlen(path) strlen(readDir)+1))==strcat(readDir "/")
              error("PinPlan: TSV must be outside every master library.\n"))
            mv=dbOpenCellViewByType(cadr(row) caddr(row) "layout" "maskLayout" "r")
            unless(mv error("PinPlan: cannot open master %s.\n" key))
            opened=cons(mv opened)
            unless(mv~>mode=="r" && mv~>fileTimeStamp && !mv~>modifiedButNotSaved &&
                   mv~>libName==cadr(row) && mv~>cellName==caddr(row) && mv~>viewName=="layout" &&
                   mv~>userUnits=="micron" && techGetTechFile(mv)==tf
              error("PinPlan: require saved, compatible read-only master %s.\n" key))
            masters[key]=mv)
          orient=nth(3 row)
          unless(member(orient '("R0" "R90" "R180" "R270" "MX" "MY" "MXR90" "MYR90"))
            error("PinPlan: unsupported orientation.\n"))
          ;; Transform the actual master box about its origin first. The planned
          ;; point denotes the transformed box center, never the OA origin.
          box=ppRingNativeBox(dbTransformBBox(mv~>bBox list(0:0 orient 1.0)))
          ppRingNativeSize(row box)
          pos=list(nth(4 row)-car(box) nth(5 row)-cadr(box))
          placements=cons(list(row mv pos) placements))
        unless(ppRingNativeTarget(lib cell path)==dd && dd~>writePath==root
          error("PinPlan: library mapping changed.\n"))
        cv=dbOpenCellViewByType(lib cell "layout" "maskLayout" "a")
        unless(cv && cv~>mode=="a" && !cv~>fileTimeStamp && !cv~>modifiedButNotSaved &&
               cv~>libName==lib && cv~>cellName==cell && cv~>viewName=="layout" &&
               cv~>userUnits=="micron" && techGetTechFile(cv)==tf &&
               !cv~>shapes && !cv~>instances && !cv~>mosaics && !cv~>nets &&
               !cv~>terminals && !cv~>vias
          error("PinPlan: require a new, empty, unsaved layout in the test library.\n"))
        foreach(item reverse(placements)
          row=car(item)
          inst=dbCreateInst(cv cadr(item) car(row) caddr(item) nth(3 row) 1)
          unless(inst error("PinPlan: cannot place %s.\n" car(row))))
        ppRingNativeInspect(cv rows)
        unless(!cv~>fileTimeStamp && dbSave(cv) error("PinPlan: new test layout could not be saved.\n"))
        dbClose(cv)
        cv=nil
        check=dbOpenCellViewByType(lib cell "layout" "maskLayout" "r")
        unless(check && check~>mode=="r" && check~>fileTimeStamp && !check~>modifiedButNotSaved &&
               check~>libName==lib && check~>cellName==cell && check~>viewName=="layout"
          error("PinPlan: failed to reopen saved test layout read-only.\n"))
        observed=ppRingNativeInspect(check rows)
        ppRingNativeFile(path)
        out=outfile(path "w")
        unless(out error("PinPlan: cannot write new TSV file.\n"))
        fprintf(out "PINPLAN_RING\t1\t%s\t%s\tum\n" lib cell)
        fprintf(out "pad\tlib\tmaster\tview\torient\tx\ty\twidth\theight\n")
        foreach(item observed
          box=nth(5 item)
          fprintf(out "%s\t%s\t%s\t%s\t%s\t%.12f\t%.12f\t%.12f\t%.12f\n"
            car(item) cadr(item) caddr(item) nth(3 item) nth(4 item)
            car(box) cadr(box) caddr(box) nth(3 box)))
        fprintf(out "END\t%d\n" length(observed))
        close(out)
        out=nil)
      progn(
        when(out close(out))
        when(check dbClose(check))
        when(cv dbClose(cv))
        foreach(mv opened dbClose(mv))))
    printf("PINPLAN_RING_OK %s/%s/layout %d instances (placement only)\n" lib cell length(observed))
    length(observed)
  )
)
`;
}

function ppRingNativeReport(issues){
  return (level,code,message)=>{
    if(issues.length<256)issues.push({level,code,message});
    else if(issues.length===256)issues.push({level:'error',code:'RING_LIMIT',message:'问题较多，仅显示前 256 项。'});
  };
}

export function nativeRing(project,masters,kit){
  const issues=[],rows=[],report=ppRingNativeReport(issues);
  const a=project?.asic,library=new Map(),assign=new Map(),seen=new Set(),dimensions=new Map();
  const finite=x=>Number.isFinite(x)&&Math.abs(x)<=1e7;
  const logical=s=>typeof s==='string'&&s.length<=128&&/^[\p{L}\p{N}_$][\p{L}\p{N}_.$:/\[\]-]*$/u.test(s);
  const positive=x=>finite(x)&&x>ppRingNativeTol;
  const list=(items,label)=>{
    if(!Array.isArray(items)||!items.length){report('unknown','RING_INPUT','缺少'+label+'。');return []}
    if(items.length>4096){report('error','RING_LIMIT',label+'超过 4096 行。');return []}
    return items;
  };
  if(!positive(a?.dieWidth)||!positive(a?.dieHeight))report('unknown','RING_DIE','需提供裸片宽、高以确认实例外框。');
  for(const c of list(a?.cells,'IO 单元库')){
    if(!logical(c?.cell)||library.has(c.cell)){report('error','RING_CELL','逻辑单元标识无效或重复。');continue}
    library.set(c.cell,c);
  }
  for(const m of list(masters,'版图单元映射')){
    if(!logical(m?.cell)||assign.has(m.cell)){report('error','RING_MAP','映射的逻辑单元无效或重复。');continue}
    if(!library.has(m.cell))report('error','RING_MAP','映射引用未声明的逻辑单元 '+m.cell+'。');
    if(Object.keys(m).some(k=>!['cell','lib','master','west','south','east','north'].includes(k)))
      report('error','RING_MAP','映射只支持逻辑单元、库、版图单元及四边朝向。');
    assign.set(m.cell,m);
    for(const k of ['lib','master',...Object.values(ppRingNativeDirections)]){
      if(m[k]==null||m[k]==='')report('unknown','RING_MAP_MISSING',m.cell+' 缺少 '+k+'。');
      else if(k==='lib'||k==='master'?!ppRingNativeName(m[k]):!ppRingNativeOrients.includes(m[k]))
        report('error','RING_MAP_INVALID',m.cell+' 的 '+k+' 不是可用的原生标识或朝向。');
    }
    const directions=Object.entries(ppRingNativeDirections).filter(([,k])=>ppRingNativeOrients.includes(m[k]));
    const axes=new Set(directions.map(([side,k])=>(side==='W'||side==='E')===['R90','R270','MXR90','MYR90'].includes(m[k])));
    if(axes.size>1)report('error','RING_ORIENT',m.cell+' 四边朝向的宽深轴不一致。');
  }
  const limits=ppRingNativeTol,dieX=a?.dieWidth/2,dieY=a?.dieHeight/2;
  for(const p of list(a?.pads,'PAD 布局表')){
    if(!ppRingNativeName(p?.pad)||seen.has(p.pad)){report('error','RING_PAD','PAD 实例名重复或不符合原生安全标识规则。');continue}
    seen.add(p.pad);
    const {pad,cell,x,y,side}=p,c=library.get(cell),m=assign.get(cell);
    if(!c||!positive(c.width)||!positive(c.depth)){report('unknown','RING_SIZE',pad+' 缺少单元宽度或深度。');continue}
    if(!finite(x)||!finite(y)||typeof side!=='string'||!Object.hasOwn(ppRingNativeDirections,side)){
      report('unknown','RING_POSITION',pad+' 缺少有效坐标或边位。');continue
    }
    const vertical=side==='W'||side==='E',width=vertical?c.depth:c.width,height=vertical?c.width:c.depth;
    if(Math.abs(x)+width/2>dieX+limits||Math.abs(y)+height/2>dieY+limits)
      report('error','RING_BOUNDARY',pad+' 的实例外框超出裸片。');
    if(!m)report('unknown','RING_MASTER',pad+' 缺少 '+cell+' 的版图单元映射。');
    const orient=m?.[ppRingNativeDirections[side]];
    const lib=ppRingNativeName(m?.lib)?m.lib:'',master=ppRingNativeName(m?.master)?m.master:'';
    const row={pad,cell,side,lib,master,view:'layout',orient:ppRingNativeOrients.includes(orient)?orient:'',x,y,width,height};
    if(row.orient&&lib&&master){
      const swap=['R90','R270','MXR90','MYR90'].includes(orient);
      const key=lib+'/'+master,size=swap?[height,width]:[width,height],old=dimensions.get(key);
      if(old&&old.some((v,i)=>Math.abs(v-size[i])>limits))report('error','RING_ORIENT',key+' 跨实例的朝向和宽深映射不一致。');
      dimensions.set(key,size);
    }
    rows.push(row);
  }
  for(let i=0;i<rows.length;i++){
    const u=rows[i];
    for(let j=0;j<i&&issues.length<=256;j++){
      const v=rows[j],dx=Math.abs(u.x-v.x),dy=Math.abs(u.y-v.y);
      const gx=dx-(u.width+v.width)/2,gy=dy-(u.height+v.height)/2;
      if(gx< -limits&&gy< -limits)report('error','RING_OVERLAP',u.pad+' 和 '+v.pad+' 的实例外框重叠。');
      else if(finite(a.minGap)&&Math.hypot(Math.max(0,gx),Math.max(0,gy))+limits<a.minGap)
        report('error','RING_GAP',u.pad+' 和 '+v.pad+' 的实例净距不足。');
      const distance=Math.hypot(dx,dy),ku=library.get(u.cell).kind,kv=library.get(v.cell).kind;
      if(finite(a.minPitch)&&distance+limits<a.minPitch)
        report('error','RING_PITCH',u.pad+' 和 '+v.pad+' 中心距不足。');
      if(finite(a.isolation)&&distance+limits<a.isolation&&
        ((ku==='analog'&&['clock','io'].includes(kv))||(kv==='analog'&&['clock','io'].includes(ku))))
        report('error','RING_ISOLATION',u.pad+' 和 '+v.pad+' 数模隔离不足。');
    }
  }
  let perimeter=null;
  if(kit!=null){
    // Check IO-to-IO pitch and clearance before adding abutting edge cells.
    // Re-check all identifiers and the physical master dimensions across roles
    // before allowing any generated rows into a SKILL string.
    perimeter=fillPerimeter(project,rows,kit);
    issues.push(...perimeter.issues);
    if(!perimeter.ok&&!perimeter.issues.length)report('error','RING_INCOMPLETE','外圈未完成。');
    rows.length=0;
    for(const r of perimeter.rows){
      if(r.role!=='pad'){
        if(!ppRingNativeName(r.pad)||!ppRingNativeName(r.master)||!ppRingNativeName(r.lib)||seen.has(r.pad)||
           !ppRingNativeOrients.includes(r.orient)||r.view!=='layout'||![r.x,r.y,r.width,r.height].every(finite)||!positive(r.width)||!positive(r.height)){
          report('error','RING_AUX','角单元或填充单元的实例名、尺寸或方向无效。');continue;
        }
        seen.add(r.pad);
        const swap=['R90','R270','MXR90','MYR90'].includes(r.orient);
        const key=r.lib+'/'+r.master,size=swap?[r.height,r.width]:[r.width,r.height],old=dimensions.get(key);
        if(old&&old.some((v,i)=>Math.abs(v-size[i])>limits))report('error','RING_AUX_MASTER',key+' 的原生主单元尺寸跨实例不一致。');
        dimensions.set(key,size);
      }
      rows.push(r);
    }
  }
  const cols=['pad','cell','side',...ppRingNativeColumns.slice(1),...(kit?['role']:[])];
  const csv=[cols.join(','),...rows.map(r=>cols.map(k=>r[k]).join(','))].join('\n')+'\n';
  return {issues,rows,script:issues.length?null:ppRingNativeScript(rows),csv,...(perimeter?{perimeter}:{})};
}

export function compareNativeRing(project,masters,text,kit){
  const plan=nativeRing(project,masters,kit),issues=[...plan.issues],rows=[];
  const report=ppRingNativeReport(issues);
  const fail=(code,message)=>{
    report('error',code,message);
    return {ok:false,issues,rows};
  };
  if(!plan.script)return {ok:false,issues,rows};
  if(typeof text!=='string'||!text||text.length>4*1024*1024)
    return fail('RING_READBACK','请提供不超过 4 Mi 字符的原生 TSV 读回结果。');
  const data=text.replace(/^\uFEFF/,'').replace(/\r\n/g,'\n').replace(/\n$/,'');
  if(/[^\x20-\x7e\n\t]/.test(data))return fail('RING_READBACK','原生读回含未支持的字符。');
  const lines=data.split('\n');
  if(lines.length<3||lines.length>4099)return fail('RING_READBACK','原生读回行数异常。');
  const header=lines.shift().split('\t'),[format,version,lib,cell,units]=header;
  if(header.length!==5||format!=='PINPLAN_RING'||version!=='1'||units!=='um'||
     !/^PP_TEST_[A-Za-z0-9_]{1,48}$/.test(lib)||!/^PP_RING_[A-Za-z0-9_]{1,48}$/.test(cell)||
     plan.rows.some(r=>r.lib===lib)||lines.shift()!==ppRingNativeColumns.join('\t'))
    return fail('RING_HEADER','请核对测试库、单元、格式版本、列名和微米单位。');
  const trailer=lines.pop();
  if(trailer!=='END\t'+lines.length)report('error','RING_COUNT','TSV 结束标记或实例行数不一致。');
  const byPad=new Map(plan.rows.map(r=>[r.pad,r])),seen=new Set();
  for(const [i,line] of lines.entries()){
    const cells=line.split('\t');
    const [pad,src,master,view,orient,...values]=cells;
    const label='原生 TSV 第 '+(i+3)+' 行';
    const decimal=v=>v.length<=40&&/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(v)&&Number.isFinite(Number(v));
    if(cells.length!==ppRingNativeColumns.length||![pad,src,master,view].every(ppRingNativeName)||
       !ppRingNativeOrients.includes(orient)||!values.every(decimal)||Number(values[2])<=0||Number(values[3])<=0){
      report('error','RING_ROW',label+' 含无效标识、坐标、尺寸或朝向。');continue
    }
    const [x,y,width,height]=values.map(Number);
    const row={pad,lib:src,master,view,orient,x,y,width,height},expected=byPad.get(pad);
    if(seen.has(pad)){report('error','RING_DUPLICATE',label+' 的实例 '+pad+' 重复。');continue}
    seen.add(pad);
    if(!expected){
      report('error','RING_EXTRA','发现计划之外的实例 '+pad+'。');
      rows.push({...row,status:'error',differences:['pad']});continue
    }
    const differences=ppRingNativeColumns.filter(k=>typeof expected[k]==='number'?
      Math.abs(row[k]-expected[k])>ppRingNativeTol:row[k]!==expected[k]);
    if(differences.length)report('error','RING_MISMATCH',pad+' 原生读回不一致，差异字段为 '+differences.join('、')+'。');
    rows.push({...row,cell:expected.cell,side:expected.side,...(expected.role?{role:expected.role}:{}),status:differences.length?'error':'ok',differences});
  }
  for(const expected of plan.rows)if(!seen.has(expected.pad)){
    report('error','RING_MISSING','原生读回缺少实例 '+expected.pad+'。');
    rows.push({pad:expected.pad,cell:expected.cell,side:expected.side,status:'error',differences:['pad']});
  }
  return {ok:issues.length===0,issues,rows,lib,cell};
}

