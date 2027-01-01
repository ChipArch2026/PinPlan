import { nativeRing } from './io-native.mjs';
import { normalizeProject } from './inputs.mjs';
import { analyze } from './checks.mjs';
import { inspectCells } from './asic.mjs';
import { inspectRails } from './rails.mjs';
import { inspectProtection } from './protection.mjs';

// LEF/DEF 5.8 Language Reference, COMPONENTS, pp. 243-244. The table
// abbreviates OA MXR90 / MYR90 as MX90 / MY90 (mirror, then rotate).
const ppIoBackendOrient={R0:'N',R90:'W',R180:'S',R270:'E',MY:'FN',MX:'FS',MXR90:'FW',MYR90:'FE'};

function ppIoBackendDef(project,rows){
  const fail=(code,message)=>({level:'error',code:'DEF_'+code,message:'DEF 未导出。'+message});
  const name=v=>typeof v==='string'&&/^[A-Za-z_][A-Za-z0-9_.$-]{0,127}$/.test(v);
  if(!name(project.name))return fail('NAME','工程名应以 ASCII 字母或下划线开头，后续仅允许字母、数字、下划线、点、$ 和短横线。');
  // Require exact round-trip, including for half-DBU centres of odd-size cells.
  // Compute lower left in doubled DBU so no floating-point tolerance can
  // accidentally accept a centre whose edges both fall between grid lines.
  const units=(v,scale=1000)=>{
    const u=Math.round(v*scale);
    return Number.isSafeInteger(u)&&u/scale===v?u:null;
  };
  const w=units(project.asic.dieWidth),h=units(project.asic.dieHeight);
  if(w===null||h===null||w>2147483647||h>2147483647)
    return fail('GRID','裸片尺寸无法用 1000 DBU/µm 的 32 位整数精确表示。');
  const libs=new Map(),components=[];
  for(const {pad,lib,master,orient,x,y,width,height} of rows){
    if(!name(pad)||!name(master))return fail('NAME',pad+' 的实例名或 MACRO 名不符合 DEF 导出标识规则。');
    if(libs.has(master)&&libs.get(master)!==lib)
      return fail('MASTER','不同版图库使用了同名 MACRO '+master+'，DEF 无法区分。');
    libs.set(master,lib);
    const sx=units(width),sy=units(height),cx=units(x,2000),cy=units(y,2000);
    if([sx,sy,cx,cy].includes(null))return fail('GRID',pad+' 的尺寸或位置不满足 1 nm 边界网格，未取整。');
    const left=(cx+w-sx)/2,bottom=(cy+h-sy)/2;
    if(!Number.isInteger(left)||!Number.isInteger(bottom))
      return fail('GRID',pad+' 的外框左下角不在 1 nm 网格上，未取整。');
    components.push('- '+pad+' '+master+' + FIXED ( '+left+' '+bottom+' ) '+ppIoBackendOrient[orient]+' ;');
  }
  return [
    '# Placement only. Supply matching LEF MACRO names, origins, axes and SIZE.',
    '# Die lower left is (0,0). FIXED locates the oriented placement boundary.',
    'VERSION 5.8 ;','DIVIDERCHAR "/" ;','BUSBITCHARS "[]" ;','DESIGN '+project.name+' ;',
    'UNITS DISTANCE MICRONS 1000 ;','DIEAREA ( 0 0 ) ( '+w+' '+h+' ) ;',
    'COMPONENTS '+rows.length+' ;',...components,'END COMPONENTS','END DESIGN',''
  ].join('\n');
}

// Data only. Literal Tcl words never interpret commands, variables or escapes.
// Encode non-ASCII as UTF-16 escapes as Tcl 8.5 source encoding is platform-specific.
function ppIoBackendLiteral(value){
  const s=String(value??'');
  if(!/[^\x20-\x7e]|[{}\\]/.test(s))return '{'+s+'}';
  return '"'+s.replace(/[^\x20-\x7e]|[{}\\$"\[\]]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'))+'"';
}

function ppIoBackendTcl(raw,rows){
  const fail=(level,code,message)=>({level,code:'TCL_'+code,message:'Tcl 未导出。'+message});
  let project;
  try{project=normalizeProject(raw)}
  catch(e){return fail('error','INPUT',e.message)}
  const {name,ports,pins,asic,policy}=project;
  // Validate exactly the electrical constraints written below. Wire path,
  // package and 3D checks remain independent of placement data export.
  const electrical={name,ports,pins,asic,policy};
  const issue=[...analyze({ports,pins}),...inspectCells(electrical),
    ...inspectRails(electrical).issues,...inspectProtection(electrical).issues]
    .find(i=>i.level==='error'||i.level==='unknown');
  if(issue)return fail(issue.level,issue.code,issue.message);
  const pinMap=new Map(pins.map(q=>[q.pin,q])),pads=new Map(rows.map(q=>[q.pad,q]));
  const rails=policy?.rails||[],paths=new Map((policy?.paths||[]).map(q=>[q.port,q]));
  const net=new Map(rails.flatMap(q=>q.ports.map(port=>[port,q.net])));
  const word=ppIoBackendLiteral;
  const dict=obj=>'[dict create '+Object.entries(obj).map(([k,v])=>k+' '+word(v)).join(' ')+']';
  const lines=[
    '# PinPlan / Tcl 8.5+ / data only. No routing, net creation or signoff.',
    '# x,y = PAD centre relative to die centre, in microns. width,height are oriented extents.',
    '# Voltage in V, drive/load/limit in mA. Empty values mean undeclared or inapplicable.',
    '# rail = explicit power/ground membership. supply/ground/clamp = declared protection path.',
    'set ::pinplan_io '+dict({design:name,units:'um',origin:'die_center',dieWidth:asic.dieWidth,dieHeight:asic.dieHeight,ports:'',pads:'',rails:''})
  ];
  for(const r of rows){
    const {pad,cell,lib,master,view,side,orient,x,y,width,height}=r;
    lines.push('dict set ::pinplan_io pads '+word(pad)+' '+dict({cell,lib,master,view,side,orient,x,y,width,height,...(r.role?{role:r.role}:{})}));
  }
  for(const p of ports){
    const pin=pinMap.get(p.pin),pad=pads.get(pin?.pad),path=paths.get(p.name);
    if(!pad)return fail('unknown','PAD',p.name+' 缺少管脚到版图实例的完整绑定。');
    const {kind,direction,voltage,standard,drive,slew,pull,pair,polarity,locked}=p;
    const binding={pin:p.pin,pad:pad.pad,kind,direction,bank:pin.bank,voltage,standard,drive,slew,pull,pair,polarity,locked,
      rail:net.get(p.name),supply:path?.supply,ground:path?.ground,clamp:path?.clamp};
    lines.push('dict set ::pinplan_io ports '+word(p.name)+' '+dict(binding));
  }
  for(const {net,kind,voltage,ports,load,limit,minPins,sides} of rails){
    // Validated port names have no whitespace, Tcl escapes or braces.
    lines.push('dict set ::pinplan_io rails '+word(net)+' '+dict({kind,voltage,ports:ports.join(' '),load,limit,minPins,sides}));
  }
  return lines.join('\n')+'\n';
}

export function ioBackend(project,masters,kit){
  const {rows,issues}=nativeRing(project,masters,kit),files={};
  if(issues.length)return {files,issues};
  for(const [name,render] of [['pad-ring.def',ppIoBackendDef],['io-constraints.tcl',ppIoBackendTcl]]){
    const result=render(project,rows);
    if(typeof result==='string')files[name]=result;
    else issues.push(result);
  }
  return {files,issues};
}
