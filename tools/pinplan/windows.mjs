// A rectangular opening is specified in R0, relative to the centre of the
// master's bbox. Using the bbox centre cancels the master's choice of origin.
// The planned and observed centres must stay independent until a plan is applied.
export function createWindowResolver(project) {
  const {oa,asic} = project;
  const finite = Number.isFinite, positive = n => finite(n) && n > 0;
  const masterKey = r => r.lib+'\t'+r.cell;
  const unique = (list,key) => {
    const map = new Map();
    for (const item of list || []) {
      const id = key(item);
      map.set(id,map.has(id) ? null : item);
    }
    return map;
  };
  const bindings = unique(oa.bindings,r=>r.pad), owners = unique(oa.bindings,r=>r.instance);
  const instances = unique(oa.instances,r=>r.name), cells = unique(asic.cells,r=>r.cell);
  const masters = unique(oa.masters,masterKey);
  const single = unique(oa.windows,masterKey);
  function keyForPad(p) {
    const b = bindings.get(p.pad), i = instances.get(b?.instance);
    return i ? masterKey(i) : '';
  }
  // Signed permutation of local axes. MXR90 / MYR90 reflect first, then
  // rotate counterclockwise. Dimensions are permuted but never negated.
  const axes = new Map([
    ['R0',[1,2]],['R90',[-2,1]],['R180',[-1,-2]],['R270',[2,-1]],
    ['MX',[1,-2]],['MY',[-1,2]],['MXR90',[2,1]],['MYR90',[-2,-1]]
  ]);
  const outside = (x,y,w,h,boxW,boxH) =>
    (positive(boxW) && Math.abs(x)+w/2 > boxW/2+1e-7) ||
    (positive(boxH) && Math.abs(y)+h/2 > boxH/2+1e-7);

  function resolve(p,win) {
    const b = bindings.get(p.pad), i = instances.get(b?.instance);
    const row = {
      pad:p.pad,instance:b?.instance || '',lib:i?.lib || '',cell:i?.cell || '',orient:i?.orient || '',
      layer:'',purpose:'',dx:null,dy:null,offsetX:null,offsetY:null,width:null,height:null,
      x:null,y:null,actualX:null,actualY:null,code:'',message:''
    };
    const fail = (code,message) => ({...row,code:'WINDOW_'+code,message:'PAD '+p.pad+' '+message});
    if (!b || !b.instance || owners.get(b.instance)!==b)
      return fail('BINDING','缺少唯一的实例绑定，无法定位焊窗。');
    if (!oa.layout || !i?.lib || !i.cell)
      return fail('INSTANCE','缺少唯一的版图实例，无法定位焊窗。');
    const m = masters.get(masterKey(i)), cell = cells.get(p.cell);
    if (!m?.ioCell || m.ioCell!==p.cell || !cell)
      return fail('MASTER','请核对焊窗主单元映射及计划 IO 单元。');
    if (!['N','S','E','W'].includes(p.side) || p.side!==b.side)
      return fail('SIDE','计划边与实例映射边不一致或缺失，焊窗朝向待核对。');
    const axis = axes.get(i.orient);
    if (!axis) return fail('ORIENT','实例朝向未知，无法换算焊窗偏移。');
    const width = i.x2-i.x1, height = i.y2-i.y1;
    const vertical = p.side==='E' || p.side==='W';
    const planW = vertical ? cell.depth : cell.width, planH = vertical ? cell.width : cell.depth;
    if (![i.x1,i.x2,i.y1,i.y2].every(finite) || ![planW,planH,width,height].every(positive) ||
        Math.abs(planW-width)>1e-6 || Math.abs(planH-height)>1e-6)
      return fail('EXTENT','实例与计划单元外框尺寸不一致或缺失，请核对焊窗基准。');
    if (!win) return fail('MISSING','缺少 '+i.lib+'/'+i.cell+' 的唯一焊窗记录。');
    if (!win.layer || !win.purpose || !finite(win.dx) || !finite(win.dy) ||
        !positive(win.width) || !positive(win.height))
      return fail('DATA','焊窗图层、用途、偏移或尺寸不完整。');
    const offset = n => (Math.sign(n)*(Math.abs(n)===1 ? win.dx : win.dy)) || 0;
    const size = n => Math.abs(n)===1 ? win.width : win.height;
    const dx = offset(axis[0]), dy = offset(axis[1]), w = size(axis[0]), h = size(axis[1]);
    Object.assign(row,{layer:win.layer,purpose:win.purpose,dx:win.dx,dy:win.dy,
      offsetX:dx,offsetY:dy,width:w,height:h});
    if (outside(dx,dy,w,h,Math.min(width,planW),Math.min(height,planH)))
      return fail('BOUNDARY','焊窗超出单元外框，请核对局部偏移、尺寸与朝向。');
    if (!finite(oa.originX) || !finite(oa.originY))
      return fail('ORIGIN','缺少裸片中心原点，无法核对焊窗坐标。');
    if (!finite(p.x) || !finite(p.y))
      return fail('POSITION','缺少计划中心，无法换算焊窗坐标。');
    const actualX = (i.x1+i.x2)/2-oa.originX+dx, actualY = (i.y1+i.y2)/2-oa.originY+dy;
    const x = p.x+dx, y = p.y+dy;
    if (outside(actualX,actualY,w,h,asic.dieWidth,asic.dieHeight))
      return fail('DIE_BOUNDARY','版图焊窗超出裸片范围，请核对原点和版图实例位置。');
    if (outside(x,y,w,h,asic.dieWidth,asic.dieHeight))
      return fail('DIE_BOUNDARY','计划焊窗超出裸片范围，请核对计划位置。');
    return {...row,x,y,actualX,actualY};
  }
  return {resolve,keyForPad,single};
}

export function resolveWindows(project) {
  const rows = new Map();
  if (project.oa?.windows === undefined || !project.asic) return rows;
  const {resolve,keyForPad,single}=createWindowResolver(project);
  for (const p of project.asic.pads || []) rows.set(p.pad,resolve(p,single.get(keyForPad(p))));
  return rows;
}
