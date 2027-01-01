// Append to the placement-only SKILL script from the same PinPlan project.
// This generator has no filesystem or UI dependencies and runs in either runtime.
export function metalNativeScript(shapes){
  if(!Array.isArray(shapes)||shapes.length<1||shapes.length>16384)throw Error('原生几何导出要求 1 至 16384 条记录。');
  const seen=new Set(),rows=[];
  const valid=s=>typeof s==='string'&&s.length>0&&s.length<=64&&/^[A-Za-z_]/.test(s)&&!/[^A-Za-z0-9_]/.test(s);
  for(let i=0;i<shapes.length;i++){
    const row=shapes[i];
    if(!row||typeof row!=='object'||Array.isArray(row)||Object.keys(row).length!==8||
       !['kind','id','layer','net','x1','y1','x2','y2'].every(k=>Object.hasOwn(row,k)))
      throw Error('原生几何第 '+(i+1)+' 行字段不完整或多余。');
    const {id,kind,layer,net,x1,y1,x2,y2}=row;
    if(!valid(id)||!valid(net)||seen.has(id))throw Error('原生几何第 '+(i+1)+' 行标识或网名不合法，或记录编号重复。');
    seen.add(id);
    if(!(kind==='RECT'&&(layer==='M5'||layer==='M6')||kind==='VIA'&&layer==='VIA5'))
      throw Error('原生几何 '+id+' 的类型与层名不匹配。');
    const edges=[x1,y1,x2,y2];
    if(!edges.every(n=>Number.isSafeInteger(n)&&Math.abs(n)<=10000000&&n%5===0)||x1>=x2||y1>=y2)
      throw Error('原生几何 '+id+' 需为正面积矩形，各边在 ±10000000 nm 范围和 5 nm 网格内。');
    if(kind==='VIA'&&(x2-x1!==360||y2-y1!==360))throw Error('VIA5 切口应为 360 × 360 nm。');
    rows.push('    list("'+kind+'" "'+id+'" "'+layer+'" "'+net+'" '+edges.map(n=>(n/1000).toFixed(3)).join(' ')+')');
  }
  return '\n;; PinPlan 2.2 | test-only top-level M5/M6 rectangles and VIA5 cuts.\n'+
    ';; Call this entry directly on a NEW test cell. Do not first call ppRingCreateTest.\n'+
    ';; ppMetalCreateTest("PP_TEST_demo" "PP_RING_demo" "/tmp/ring_new.tsv" "/tmp/metal_new.tsv")\n'+
    ';; Placement, shape and net-name readback only. No DRC, LVS, ESD or EM signoff.\n'+
    'procedure(ppMetalPlan()\n  list(\n'+rows.join('\n')+'\n  )\n)\n\n'+ppMetalNativeBody;
}

const ppMetalNativeBody=String.raw`;; Read observed geometry in database order but output by verified unique ID.
;; OA net names and ppMetalId are annotations, never proof of continuity.
procedure(ppMetalObserve(cv metal)
  let((byId id rec got bb layer ret coords)
    unless(cv~>userUnits=="micron" && !cv~>vias && !cv~>mosaics &&
           length(cv~>shapes)==length(metal)
      error("PinPlan: unexpected top-level shape count or type.\n"))
    byId=makeTable('ppMetalGeometry nil)
    foreach(s cv~>shapes
      id=s~>ppMetalId
      unless(stringp(id) && !byId[id] && s~>objType=="rect" && s~>purpose=="drawing" &&
             s~>net && s~>bBox && member(s~>layerName '("M5" "VIA5" "M6"))
        error("PinPlan: missing ID, net or unsupported saved shape.\n"))
      byId[id]=s)
    foreach(rec metal
      id=cadr(rec)
      got=byId[id]
      unless(got && got~>layerName==caddr(rec) && got~>net~>name==cadddr(rec)
        error("PinPlan: missing or mismatched shape %s.\n" id))
      bb=got~>bBox
      coords=list(xCoord(lowerLeft(bb)) yCoord(lowerLeft(bb)) xCoord(upperRight(bb)) yCoord(upperRight(bb)))
      for(i 0 3
        when(abs(nth(i coords)-nth(i+4 rec))>0.0000001
          error("PinPlan: changed edge or grid rounding for %s.\n" id)))
      layer=got~>layerName
      ret=cons(list(if(layer=="VIA5" then "VIA" else "RECT") got~>ppMetalId layer got~>net~>name coords) ret))
    reverse(ret)
  )
)

procedure(ppMetalWriteGeometry(cv metal)
  let((nets net f)
    nets=makeTable('ppMetalNets nil)
    foreach(r metal
      net=nets[cadddr(r)]
      unless(net
        net=dbMakeNet(cv cadddr(r))
        unless(net error("PinPlan: net creation failed.\n"))
        nets[cadddr(r)]=net)
      f=dbCreateRect(cv list(caddr(r) "drawing") list(list(nth(4 r) nth(5 r)) list(nth(6 r) nth(7 r))))
      unless(f && dbCreateProp(f "ppMetalId" "string" cadr(r))
        error("PinPlan: shape creation failed for %s.\n" cadr(r)))
      dbAddFigToNet(f net)
      unless(f~>net==net error("PinPlan: shape net assignment failed.\n")))
    ppMetalObserve(cv metal)
  )
)

procedure(ppMetalNativeInspect(cv rows)
  let((byName inst box row result)
    unless(cv~>userUnits=="micron" && !cv~>mosaics &&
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

procedure(ppMetalCreateTest(lib cell path metalPath)
  let((dd tf rows masters opened row key src mv orient box pos placements item cv inst check
       observed out root readDir metal geometries coords)
    dd=ppRingNativeTarget(lib cell path)
    unless(path!=metalPath && ppRingNativeTarget(lib cell metalPath)==dd
      error("PinPlan: provide two different new absolute TSV paths outside the test library.\n"))
    root=dd~>writePath
    tf=techGetTechFile(dd)
    unless(tf error("PinPlan: attach the master technology to the test library first.\n"))
    unless(abs(techGetMfgGridResolution(tf)-0.005)<0.0000001 &&
           techGetLayerNum(tf "M5") && techGetLayerNum(tf "M6") &&
           techGetLayerNum(tf "VIA5") && techFindViaDefByName(tf "M6_M5")
      error("PinPlan: require the matching M5/M6/VIA5 technology with 5 nm manufacturing grid.\n"))
    metal=ppMetalPlan()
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
            when(stringp(readDir) && substring(metalPath 1 min(strlen(metalPath) strlen(readDir)+1))==strcat(readDir "/")
              error("PinPlan: geometry TSV must be outside every master library.\n"))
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
        unless(ppRingNativeTarget(lib cell path)==dd && ppRingNativeTarget(lib cell metalPath)==dd && dd~>writePath==root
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
        ppMetalNativeInspect(cv rows)
        ppMetalWriteGeometry(cv metal)
        unless(!cv~>fileTimeStamp && dbSave(cv) error("PinPlan: new test layout could not be saved.\n"))
        dbClose(cv)
        cv=nil
        check=dbOpenCellViewByType(lib cell "layout" "maskLayout" "r")
        unless(check && check~>mode=="r" && check~>fileTimeStamp && !check~>modifiedButNotSaved &&
               check~>libName==lib && check~>cellName==cell && check~>viewName=="layout"
          error("PinPlan: failed to reopen saved test layout read-only.\n"))
        observed=ppMetalNativeInspect(check rows)
        geometries=ppMetalObserve(check metal)
        ppRingNativeFile(metalPath)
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
        out=nil
        ppRingNativeFile(metalPath)
        out=outfile(metalPath "w")
        unless(out error("PinPlan: cannot write new geometry TSV.\n"))
        fprintf(out "PINPLAN_METAL\t1\t%s\t%s\tum\n" check~>libName check~>cellName)
        fprintf(out "kind\tid\tlayer\tnet\tx1\ty1\tx2\ty2\n")
        foreach(item geometries
          coords=nth(4 item)
          fprintf(out "%s\t%s\t%s\t%s\t%.12f\t%.12f\t%.12f\t%.12f\n"
            car(item) cadr(item) caddr(item) cadddr(item)
            car(coords) cadr(coords) caddr(coords) cadddr(coords)))
        fprintf(out "END\t%d\n" length(geometries))
        close(out)
        out=nil)
      progn(
        when(out close(out))
        when(check dbClose(check))
        when(cv dbClose(cv))
        foreach(mv opened dbClose(mv))))
    printf("PINPLAN_METAL_OK %s/%s/layout %d instances, %d shapes\n" lib cell length(observed) length(geometries))
    list(length(observed) length(geometries))
  )
)
`;
