import { parsePlanningJSON } from './io-pcb.mjs';

/** A second, read-only process can inspect a saved OA cell without any
 * generated placement data or in-memory handles from the original job. */
export function savedRingScript(){
 return String.raw`;; PinPlan 2.7.0 - load in a fresh read-only verification process.
;; Explicit invocation: ppRingVerifySaved("PP_TEST_final" "PP_RING_final" "/tmp/unique/saved.tsv")
;; Use an empty, private output directory outside every library. No database changes.
procedure(ppRingSavedId(s)
  stringp(s) && pcreMatchp("^[A-Za-z0-9_$][A-Za-z0-9_.$-]{0,127}$" s) &&
    !pcreMatchp("[[:cntrl:]]" s)
)
procedure(ppRingSavedFile(path)
  unless(stringp(path) && strlen(path)<=4096 &&
    pcreMatchp("^/([A-Za-z0-9_][A-Za-z0-9_.-]*/)*[A-Za-z0-9_][A-Za-z0-9_.-]*[.]tsv$" path) &&
    !pcreMatchp("[[:cntrl:]]" path) && !isFile(path) && !isDir(path) && !isLink(path)
    error("PinPlan: require a new, absolute TSV path.\n"))
  t
)
procedure(ppRingSavedDir(obj path)
  let((dir)
    dir=obj~>readPath
    unless(stringp(dir) && isDir(dir) &&
      substring(path 1 min(strlen(path) strlen(dir)+1))!=strcat(dir "/")
      error("PinPlan: keep the report outside the source libraries.\n"))
    t
  )
)
procedure(ppRingVerifySaved(lib cell path)
  let((dd cv out tf dbu grid inst mv tr pos lo hi a b count)
    unless(ppRingSavedId(lib) && ppRingSavedId(cell) &&
      pcreMatchp("^PP_TEST_[A-Za-z0-9_]{1,48}$" lib) &&
      pcreMatchp("^PP_RING_[A-Za-z0-9_]{1,48}$" cell)
      error("PinPlan: require PP_TEST_* / PP_RING_*.\n"))
    ppRingSavedFile(path)
    dd=ddGetObj(lib)
    unless(dd && ddGetObj(lib cell "layout") && !dbFindOpenCellView(dd cell "layout")
      error("PinPlan: require a saved cell not already open in this process.\n"))
    ppRingSavedDir(dd path)
    unwindProtect(
      progn(
        cv=dbOpenCellViewByType(lib cell "layout" "maskLayout" "r")
        unless(cv && cv~>mode=="r" && cv~>fileTimeStamp && !cv~>modifiedButNotSaved &&
          cv~>libName==lib && cv~>cellName==cell && cv~>viewName=="layout" &&
          cv~>userUnits=="micron" && !cv~>mosaics && !cv~>vias && !cv~>shapes &&
          !cv~>terminals && !cv~>nets && cv~>instances && length(cv~>instances)<=4096
          error("PinPlan: expected a saved placement-only layout, free of extra contents.\n"))
        tf=techGetTechFile(cv)
        dbu=cv~>DBUPerUU
        grid=techGetMfgGridResolution(tf)
        unless(numberp(dbu) && dbu>0 && numberp(grid) && grid>0
          error("PinPlan: unavailable database or manufacturing grid.\n"))
        foreach(inst cv~>instances
          mv=inst~>master
          tr=inst~>transform
          unless(mv && mv~>bBox && inst~>bBox && mv~>fileTimeStamp &&
            !mv~>modifiedButNotSaved && mv~>userUnits=="micron" && techGetTechFile(mv)==tf &&
            ppRingSavedId(inst~>name) && ppRingSavedId(inst~>libName) &&
            ppRingSavedId(inst~>cellName) && inst~>viewName=="layout" &&
            inst~>libName!=lib && inst~>libName==mv~>libName && inst~>cellName==mv~>cellName &&
            inst~>viewName==mv~>viewName && mv~>DBUPerUU==dbu &&
            member(inst~>orient '("R0" "R90" "R180" "R270" "MX" "MY" "MXR90" "MYR90")) &&
            cadr(tr)==inst~>orient && caddr(tr)==1.0
            error("PinPlan: unresolved master or unsupported transform.\n"))
          ppRingSavedDir(ddGetObj(inst~>libName) path))
        ppRingSavedFile(path)
        out=outfile(path "w")
        unless(out error("PinPlan: cannot write new report.\n"))
        fprintf(out "PINPLAN_OA\t2\t%s\t%s\tlayout\t%.0f\t%.12f\tum\n" lib cell dbu grid)
        fprintf(out "pad\tlib\tmaster\tview\torient\tox\toy\tmx1\tmy1\tmx2\tmy2\tx1\ty1\tx2\ty2\n")
        count=0
        foreach(inst cv~>instances
          pos=inst~>xy
          mv=inst~>master
          a=lowerLeft(mv~>bBox) b=upperRight(mv~>bBox)
          lo=lowerLeft(inst~>bBox) hi=upperRight(inst~>bBox)
          fprintf(out "%s\t%s\t%s\t%s\t%s\t%.12f\t%.12f\t%.12f\t%.12f\t%.12f\t%.12f\t%.12f\t%.12f\t%.12f\t%.12f\n"
            inst~>name inst~>libName inst~>cellName inst~>viewName inst~>orient
            xCoord(pos) yCoord(pos) xCoord(a) yCoord(a) xCoord(b) yCoord(b)
            xCoord(lo) yCoord(lo) xCoord(hi) yCoord(hi))
          count=count+1)
        fprintf(out "END\t%d\n" count)
        close(out)
        out=nil)
      progn(
        when(out close(out))
        when(cv dbClose(cv))))
    printf("PINPLAN_SAVED_OK %s/%s %d\n" lib cell count)
    t
  )
)
`;
}

const ppSavedOA=(()=>{
 const dirs={R0:[1,0,0,1],R90:[0,-1,1,0],R180:[-1,0,0,-1],R270:[0,1,-1,0],MX:[1,0,0,-1],MY:[-1,0,0,1],MXR90:[0,1,1,0],MYR90:[0,-1,-1,0]};
 const cols='pad lib master view orient ox oy mx1 my1 mx2 my2 x1 y1 x2 y2'.split(' ');
 const eq=(x,y)=>x.length===y.length&&x.every((v,i)=>v===y[i]);
 const require=(v,msg)=>{if(!v)throw Error(msg)};
 const id=x=>typeof x==='string'&&/^[A-Za-z0-9_$][A-Za-z0-9_.$-]{0,127}$/.test(x);
 const box=v=>v[0]<v[2]&&v[1]<v[3];
 function transform([x,y,u,v],orient,[dx,dy]){
  const [a,b,c,d]=dirs[orient],p=a*x+b*y,q=a*u+b*v,r=c*x+d*y,s=c*u+d*v;
  return [dx+Math.min(p,q),dy+Math.min(r,s),dx+Math.max(p,q),dy+Math.max(r,s)];
 }
 function read(text){
  require(typeof text==='string'&&text.length<8*1024*1024,'请提供小于 8 Mi 字符的独立 OA 读回。');
  const data=text.replace(/^\uFEFF/,'').replace(/\r\n/g,'\n').replace(/\n$/,'');
  require(!/[^\x20-\x7e\n\t]/.test(data),'OA 读回含控制符或未知字符。');
  const lines=data.split('\n'),h=lines.shift().split('\t');
  const [,ver,lib,cell,view,dbu,grid,unit]=h;
  require(h.length===8&&h[0]==='PINPLAN_OA'&&ver==='2'&&/^PP_TEST_[A-Za-z0-9_]{1,48}$/.test(lib)&&
   /^PP_RING_[A-Za-z0-9_]{1,48}$/.test(cell)&&view==='layout'&&unit==='um','请检查独立复开文件的格式、单元名和单位。');
  require(/^[1-9]\d{0,6}$/.test(dbu),'数据库精度必须为正整数。');
  const fixed=s=>{
   require(/^-?(?:0|[1-9]\d{0,7})(?:\.\d{1,12})?$/.test(s),'无效 OA 坐标或网格。');
   const [a,f='']=s.replace(/^-/,'').split('.'),n=BigInt(a+f)*BigInt(dbu),k=10n**BigInt(f.length);
   require(n%k===0n,'OA 坐标或制造网格无法用整数 DBU 表示。');
   return Number(n/k)*(s.startsWith('-')?-1:1)||0;
  };
  const gridDBU=fixed(grid);
  require(gridDBU>0&&gridDBU<=+dbu*1000,'无效制造网格。');
  require(lines.shift()===cols.join('\t'),'复开 TSV 列名不符。');
  const trailer=lines.pop();
  require(trailer==='END\t'+lines.length&&lines.length>0&&lines.length<=4096,'复开行数或结束记录不符。');
  const rows=lines.map((l,i)=>{
   const [pad,lib,master,view,orient,...values]=l.split('\t');
   require([pad,lib,master].every(id)&&Object.hasOwn(dirs,orient)&&view==='layout'&&values.length===10,'第 '+(i+3)+' 行实例记录无效。');
   const v=values.map(fixed),origin=v.slice(0,2),masterBox=v.slice(2,6),bounds=v.slice(6);
   require(box(bounds)&&box(masterBox),pad+' 外框尺寸无效。');
   return {pad,lib,master,view,orient,origin,masterBox,box:bounds};
  });
  return {target:{lib,cell,view},dbuPerUm:+dbu,gridDBU,rows};
 }
 const signature=r=>JSON.stringify([r.master,r.orient,r.origin,r.masterBox,r.box]);
 function streamCheck(raw,saved,fail){
  const a=typeof raw==='string'?parsePlanningJSON(raw):raw;
  const valid=s=>typeof s==='string'&&s.length>0&&s.length<=512&&!/[\p{C}\uFFFD]/u.test(s);
  require(a?.schema==='pinplan-stream/1'&&['GDS2','OASIS'].includes(a.format)&&valid(a.reader)&&typeof a.sourceSha256==='string'&&/^[a-f0-9]{64}$/.test(a.sourceSha256)&&
   a.approved===false&&a.nativeVerified===false&&Array.isArray(a.rows)&&a.rows.length<=4096&&typeof a.dbuUm==='number'&&Number.isFinite(a.dbuUm)&&a.dbuUm>0&&
   Number.isSafeInteger(a.topShapes)&&a.topShapes>=0&&valid(a.top),'请导入 read_stream.py 生成的完整 JSON。');
  require(a.nameProperty===null||Number.isSafeInteger(a.nameProperty)&&a.nameProperty>=0&&a.nameProperty<=2147483647||
   a.format==='OASIS'&&valid(a.nameProperty)&&!/^[+-]?\d+$/.test(a.nameProperty),'流文件名称属性无效。');
  if(a.top!==saved.target.cell)fail('STREAM_TOP','流文件顶层与独立复开单元不一致。');
  if(a.topShapes)fail('STREAM_TOP_SHAPES','纯放置测试顶层出现 '+a.topShapes+' 个额外图形。');
  if(a.rows.length!==saved.rows.length)fail('STREAM_COUNT','流文件实例数量与独立复开记录不一致。');
  const scale=a.dbuUm*saved.dbuPerUm;
  require(Number.isFinite(scale)&&scale>0&&scale<1e9,'流文件数据库单位异常。');
  const point=(v,k)=>{
   require(Array.isArray(v)&&v.length===k&&v.every(n=>Number.isSafeInteger(n)&&Math.abs(n)<1e12),'流文件坐标必须为整数 DBU。');
   return v.map(n=>{
    const f=n*scale,t=Math.round(f);
    require(Math.abs(f-t)<1e-6&&Math.abs(t)<1e14,'流文件位置不能精确换算为 OA 数据库单位。');
    return t||0;
   });
  };
  const byName=new Map(),byShape=new Map(),seen=new Set(),matched=[],named=new Set();
  for(const r of saved.rows){
   const key=signature(r);byName.set(r.pad,r);
   byShape.set(key,byShape.has(key)?null:r);
  }
  for(const rawRow of a.rows){
   const t=rawRow;
   require(t&&valid(t.master)&&Object.hasOwn(dirs,t.orient)&&(t.pad===null||valid(t.pad)),'流文件实例标识或朝向无效。');
   const v={master:t.master,orient:t.orient,origin:point(t.origin,2),masterBox:point(t.masterBox,4),box:point(t.box,4)};
   const has=t.pad!==null;
   if(has){
    require(a.nameProperty!==null&&a.nameProperty!==undefined,'流文件有实例名但未声明名称属性。');
    named.add(t.pad);
   }
   const r=has?byName.get(t.pad):byShape.get(signature(v));
   if(!r||seen.has(r.pad)){fail('STREAM_UNRESOLVED','流文件实例重复或无法唯一匹配 '+(t.pad||t.master+' @ '+v.origin.join(','))+'。',t.pad||'');continue}
   seen.add(r.pad);
   if(signature(v)!==signature(r))fail('STREAM_MISMATCH',r.pad+' 的主单元、朝向、原点或外框不符。',r.pad);
   else matched.push({pad:r.pad,by:has?'name':'geometry'});
  }
  for(const r of saved.rows)if(!seen.has(r.pad))fail('STREAM_MISSING',r.pad+' 在流文件中缺少对应实例。',r.pad);
  return {format:a.format,reader:a.reader,sourceSha256:a.sourceSha256,top:a.top,dbuUm:a.dbuUm,topShapes:a.topShapes,
   count:a.rows.length,named:named.size,identity:named.size===a.rows.length&&matched.length===saved.rows.length&&named.size===matched.length,
   matched:matched.length,byGeometry:matched.filter(r=>r.by==='geometry').length,rows:matched,nativeVerified:false,approved:false};
 }
 function audit(plan,first,text,raw){
  const result={schema:'pinplan-saved-audit/1',ok:false,approved:false,issues:[],rows:[],summary:{expected:plan.length,matched:0,masters:0,offGrid:0},stream:null};
  const fail=(code,message,pad='')=>{if(result.issues.length<256)result.issues.push({level:'error',code,message,pad})};
  try{
   require(first?.ok,'请先提供通过核对的同版 PINPLAN_RING 放置回读。');
   const saved=read(text),{target,dbuPerUm,gridDBU}=saved;
   Object.assign(result,{target,dbuPerUm,gridDBU});
   if(first.lib!==target.lib||first.cell!==target.cell)fail('OA_TARGET','两次读回的测试库或单元不同。');
   const expected=new Map(plan.map(r=>[r.pad,r])),seen=new Set(),masters=new Map();
   const toDBU=v=>{const n=Math.round(v*dbuPerUm);require(Number.isSafeInteger(n)&&Math.abs(v*dbuPerUm-n)<1e-5,'候选外框不在 OA 数据库网格上。');return n||0};
   for(const r of saved.rows){
    const t=expected.get(r.pad),key=r.lib+'/'+r.master,why=[];
    if(!t||seen.has(r.pad)){fail('OA_EXTRA','计划外或重复实例 '+r.pad,r.pad);continue}
    seen.add(r.pad);
    for(const k of ['lib','master','view','orient'])if(t[k]!==r[k])why.push(k);
    if(masters.has(key)&&!eq(masters.get(key),r.masterBox))why.push('masterBox');
    masters.set(key,r.masterBox);
    const exp=[t.x-t.width/2,t.y-t.height/2,t.x+t.width/2,t.y+t.height/2].map(toDBU);
    const rotated=transform(r.masterBox,t.orient,[0,0]),want=[exp[0]-rotated[0],exp[1]-rotated[1]];
    if(!eq(exp,r.box))why.push('box');
    if(!eq(want,r.origin))why.push('origin');
    if(!eq(transform(r.masterBox,r.orient,r.origin),r.box))why.push('transform');
    if([...r.origin,...r.box,...r.masterBox].some(v=>v%gridDBU!==0)){why.push('grid');result.summary.offGrid++}
    if(why.length)fail('OA_DIFFERENCE',r.pad+' 存在差异 · '+why.join('、'),r.pad);
    else result.summary.matched++;
    result.rows.push({...r,role:t.role||'pad',side:t.side,expectedOrigin:want,expectedBox:exp,differences:why});
   }
   for(const p of plan)if(!seen.has(p.pad))fail('OA_MISSING','独立复开缺少 '+p.pad,p.pad);
   result.summary.masters=masters.size;
   result.summary.observed=saved.rows.length;
   if(raw!==undefined)result.stream=streamCheck(raw,saved,fail);
   result.ok=!result.issues.length;
  }catch(e){fail('SAVED_INPUT',e.message)}
  return result;
 }
 return {audit,read,transform};
})();
export function compareSavedRing(rows,first,saved,stream){return ppSavedOA.audit(rows,first,saved,stream)}
export function savedRingFiles(r){
 const json=v=>JSON.stringify(v,null,2)+'\n';
 const files={'saved-audit.json':json(r)};
 if(r.ok){
  files['native-plan.json']=json({schema:'pinplan-native-plan/1',target:r.target,dbuPerUm:r.dbuPerUm,gridDBU:r.gridDBU,
   rows:r.rows.map(({expectedOrigin,expectedBox,differences,...t})=>t),approved:false});
 }
 const by=new Map((r.stream?.rows||[]).map(t=>[t.pad,t.by]));
 const q=x=>'"'+String(x??'').replaceAll('"','""')+'"';
 files['saved-instances.csv']=['pad,lib,master,role,side,orient,originX,originY,masterX1,masterY1,masterX2,masterY2,x1,y1,x2,y2,streamMatch,differences',
  ...r.rows.map(t=>[t.pad,t.lib,t.master,t.role,t.side,t.orient,...t.origin,...t.masterBox,...t.box,by.get(t.pad),t.differences.join('|')].map(q).join(','))].join('\r\n')+'\r\n';
 return files;
}

