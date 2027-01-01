import { createWireRuleTable } from './tolerance-input.mjs';
import { normalizeRegionAngle, normalizeSimplePolygon } from './region-input.mjs';

// The lid is an unbounded plane. The cavity has four walls and a floor,
// never a ceiling. Missing values on applicable faces remain unknown.
const ppSpaceInput=(()=>{
  const axes=['x','y','z'],coords=axes.flatMap(axis=>[axis+'Min',axis+'Max']);
  const names={kind:['类型','结构类型','类别','结构类别']};
  for(const a of axes){
    names[a+'Min']=['min'+a,a+'下限',a+'最小值','最小'+a,a+'下界'];
    names[a+'Max']=['max'+a,a+'上限',a+'最大值','最大'+a,a+'上界'];
  }
  names.minGap=['最小净距','净距要求','最小间隙','最小结构净距','结构净距'];
  names.angle=['angle','rotation','角度','旋转角度','旋转角','逆时针角度','逆时针旋转角']
    .flatMap(v=>[v,v+'°',v+'deg',v+'度']);
  names.points=['vertices','顶点','顶点坐标','轮廓','轮廓点','多边形','绝对顶点','绝对顶点坐标','坐标点','多边形顶点','棱柱顶点'];
  const kinds=new Map([['腔体','cavity'],['封装腔体','cavity'],['盖板','lid'],['上盖','lid'],
    ['禁入区','keepout'],['禁入盒','keepout'],['三维禁入区','keepout'],
    ['旋转矩形','rotated'],['旋转盒','rotated'],['旋转禁入盒','rotated'],['旋转矩形禁入区','rotated'],
    ['棱柱','prism'],['多边形棱柱','prism'],['多边形禁入区','prism']]);
  function kind(value,label,csv){
    if(csv&&typeof value==='string')value=kinds.get(value.trim())??value.trim().toLowerCase();
    if(!['cavity','lid','keepout','rotated','prism'].includes(value))
      throw Error(label+' kind 需要 cavity、lid、keepout、rotated 或 prism');
    return value;
  }
  function angle(value,label){
    if(value==null||typeof value==='string'&&/^ *$/.test(value))return null;
    return normalizeRegionAngle(value,label);
  }
  function points(value,label,csv){
    if(value==null)return null;
    if(csv){
      if(!value.trim())return null;
      value=value.split('|').map(v=>v.trim().split(/\s+/));
    }
    return normalizeSimplePolygon(value,label+' points');
  }
  function validate(r,label){
    function unused(k){
      if(r[k]!==null)throw Error(label+' '+r.kind+' 不适用 '+k+'，请留空');
    }
    if(r.kind==='lid')for(const k of coords){if(k!=='zMax')unused(k)}
    if(r.kind==='cavity')unused('zMax');
    if(r.kind==='prism')for(const k of ['xMin','xMax','yMin','yMax'])unused(k);
    // Preserve the original JSON shape for existing kinds. A missing
    // angle or outline on a new kind is explicit and stays unknown.
    if(r.kind!=='rotated'){unused('angle');delete r.angle}
    if(r.kind!=='prism'){unused('points');delete r.points}
    for(const a of axes){
      const lo=r[a+'Min'],hi=r[a+'Max'];
      if(lo!==null&&hi!==null&&lo>=hi)throw Error(label+' '+a+'Min 必须小于 '+a+'Max');
    }
  }
  function validateAll(rows){
    const cavities=rows.filter(r=>r.kind==='cavity'),lids=rows.filter(r=>r.kind==='lid');
    if(cavities.length!==1||lids.length!==1)throw Error('封装结构表必须恰有一个腔体 cavity 和一个盖板 lid。');
    const floor=cavities[0].zMin,ceiling=lids[0].zMax;
    if(floor!==null&&ceiling!==null&&floor>=ceiling)
      throw Error('封装结构的腔底 zMin 必须低于盖板下表面 zMax。');
  }
  return createWireRuleTable('封装结构',names,{
    idKey:'id',idLabel:'结构编号',idAliases:['结构ID','编号','结构编号','结构号','结构标识'],
    signed:coords,literal:['kind','angle'],extension:['angle','points'],maxRows:256,
    parse:{kind,angle,points},format:{points:p=>p?.map(v=>v.join(' ')).join('|')},validate,validateAll
  });
})();
export function normalizePackageSpace(raw){return ppSpaceInput.rows(raw)}
export function parseSpaceCSV(text){return ppSpaceInput.read(text)}
export function spaceCSV(rows){return ppSpaceInput.write(rows)}
