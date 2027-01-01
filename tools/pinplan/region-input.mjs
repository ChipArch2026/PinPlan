// Local polygon vertices are in µm. An empty shape uses the landing rectangle.
// A missing regions object keeps the original landing-only data contract.
const ppRegionInput=(()=>{
  const layouts={shapes:['pin','angle','points'],keepouts:['pin','id','points'],balls:['wire','diameter']};
  const titles={shapes:'可用轮廓',keepouts:'禁入区',balls:'逐线球径'};
  const aliases={
    pin:['packagepin','pinno','管脚','管脚号','脚号','封装管脚','封装脚','引脚','引脚号'],
    angle:['rotation','角度','旋转角度','旋转角','逆时针角度','逆时针旋转角'],
    points:['vertices','顶点','顶点坐标','轮廓','轮廓点','多边形','局部顶点','坐标点'],
    id:['keepoutid','禁区编号','禁入区编号','编号','禁入区id','禁区id'],
    wire:['wireid','线号','键合线号','键合线编号','打线编号'],
    diameter:['balldiameter','焊球直径','球径','球直径','直径']
  };
  const maxBytes=4*1024*1024,maxRows=4096,maxPoints=128,maxTotal=65536,eps=1e-7;
  const control=/[\x00-\x1f\x7f-\x9f\u200B-\u200F\u2028-\u202E\u2066-\u2069\uFEFF\uFFFD\uD800-\uDFFF]/u;
  const token=s=>s.toLowerCase().replace(/[µμ]/g,'u').replace(/[ _()（）-]/g,'');
  const columns=new Map();
  for(const [k,names] of Object.entries(aliases)){
    const units=k==='angle'?['°','deg','度']:k==='points'||k==='diameter'?['um','微米']:[];
    for(const n of [k,...names])for(const u of ['',...units])columns.set(token(n+u),k);
  }
  function fields(key){
    if(typeof key!=='string'||!Object.hasOwn(layouts,key))throw Error('区域表名应为 shapes、keepouts 或 balls');
    return layouts[key];
  }
  function object(value,keys,label){
    if(!value||typeof value!=='object'||Array.isArray(value))throw Error(label+' 应为对象');
    for(const k of Object.keys(value))if(!keys.includes(k))throw Error(label+' 含未知字段 '+k.slice(0,48));
  }
  function number(raw,key,label){
    const fail=()=>{throw Error(label+' '+key+' 需要有效数值，'+(key==='angle'?'角度范围为 −360 至 360°':key==='diameter'?'直径须大于 0 且不超过 10000000 µm':'坐标绝对值不超过 10000000 µm'))};
    if(typeof raw==='string'){
      if(raw.length>80||control.test(raw))fail();
      const s=raw.trim().replace(key==='angle'?/ *(?:°|deg|度)$/i:/ *(?:[µμu]m|微米)$/i,'');
      if(!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(s))fail();
      raw=Number(s);
      if(raw===0&&/[1-9]/.test(s.split(/[eE]/)[0]))fail();
    }
    if(!Number.isFinite(raw)||Math.abs(raw)>(key==='angle'?360:1e7)||key==='diameter'&&raw<=0)fail();
    return raw===0?0:raw;
  }
  function identifier(v,key,label){
    if(key==='pin'&&Number.isFinite(v))v=String(v);
    if(typeof v!=='string'||control.test(v)||v.length>128)throw Error(label+' '+key+' 编号缺失或无效');
    const value=v.trim();
    const pattern=key==='pin'?/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/:/^[\p{L}\p{N}_][\p{L}\p{M}\p{N}_.:/-]*$/u;
    if(!pattern.test(value)||/^[=+\-@]/.test(value.normalize('NFKC').trimStart()))throw Error(label+' '+key+' 编号无效');
    return key==='pin'?value.toUpperCase():value;
  }
  const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
  const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
  // Use the same linear tolerance as the geometry checks. A collinear
  // continuation is valid, while reversing direction retraces an edge.
  function validate(p,label,limit){
    const n=p.length;
    const bad=why=>{throw Error(label+' '+why)};
    if(n<3||n>limit)bad('多边形应含 3 至 '+limit+' 个顶点');
    const edges=[];
    let twiceArea=0,perimeter=0;
    for(let i=0;i<n;i++){
      const a=p[i],b=p[(i+1)%n],c=p[(i+2)%n],len=distance(a,b);
      if(len<=eps)bad('顶点 '+(i+1)+' 后存在零长边或重复顶点');
      if(Math.abs(cross(a,b,c))<=eps*len&&(a[0]-b[0])*(c[0]-b[0])+(a[1]-b[1])*(c[1]-b[1])>0)
        bad('多边形存在折返重叠边');
      edges.push({a,b,tol:eps*len,x0:Math.min(a[0],b[0]),x1:Math.max(a[0],b[0]),y0:Math.min(a[1],b[1]),y1:Math.max(a[1],b[1])});
      twiceArea+=cross(p[0],a,b);
      perimeter+=len;
    }
    function separated(e,f){
      const u=cross(e.a,e.b,f.a),v=cross(e.a,e.b,f.b);
      return u>e.tol&&v>e.tol||u< -e.tol&&v< -e.tol;
    }
    for(let i=0;i<n;i++)for(let j=i+2;j<n;j++){
      if(i===0&&j===n-1)continue;
      const e=edges[i],f=edges[j];
      if(e.x1+eps<f.x0||f.x1+eps<e.x0||e.y1+eps<f.y0||f.y1+eps<e.y0)continue;
      if(!separated(e,f)&&!separated(f,e))bad('多边形自交、自接触或重复顶点，涉及第 '+(i+1)+'、'+(j+1)+' 条边');
    }
    if(Math.abs(twiceArea)<=eps*perimeter)bad('多边形面积退化或过小');
  }
  function points(raw,key,label,limit=maxPoints){
    if(!Array.isArray(raw)||raw.length>limit+1)
      throw Error(label+' points 应为最多 '+limit+' 个'+(key==='prism'?'绝对':'局部')+'顶点的数组');
    if(!raw.length&&key==='shapes')return [];
    const p=Array.from(raw,(v,i)=>{
      const where=label+' 第 '+(i+1)+' 个顶点';
      if(!Array.isArray(v)||v.length!==2)throw Error(where+' 需要一对 X、Y 坐标');
      return [number(v[0],'X',where),number(v[1],'Y',where)];
    });
    const first=p[0],last=p.at(-1);
    if(p.length>1&&first[0]===last[0]&&first[1]===last[1])p.pop();
    validate(p,label,limit);
    return p;
  }
  function rows(key,raw,lines){
    const cols=fields(key),title=titles[key];
    if(!Array.isArray(raw)||raw.length>maxRows)throw Error(title+'表应为不超过 '+maxRows+' 行的数组');
    let count=0;
    const seen=new Map();
    const result=Array.from(raw,(r,i)=>{
      const n=lines?lines[i]:i+1,label=title+'表第 '+n+' 行';
      object(r,cols,label);
      const entry={};
      for(const k of cols){
        const value=Object.hasOwn(r,k)?r[k]:undefined;
        if(k==='points'){
          entry.points=points(value,key,label);
          count+=entry.points.length;
          if(count>maxTotal)throw Error(label+' 累计超过 '+maxTotal+' 个顶点');
        }else if(k==='angle'||k==='diameter')entry[k]=number(value,k,label);
        else entry[k]=identifier(value,k,label);
      }
      const code=key==='keepouts'?entry.pin+'\t'+entry.id:key==='shapes'?entry.pin:entry.wire;
      if(seen.has(code))throw Error(label+' 与第 '+seen.get(code)+' 行重复'+(key==='keepouts'?'管脚及禁入区编号':key==='shapes'?'管脚':'线号'));
      seen.set(code,n);
      return entry;
    });
    // Decimal exponent expansion and Unicode IDs can make canonical CSV
    // larger than the original JSON or CSV. Keep re-exported tables readable.
    if(count*54+result.length*550>maxBytes&&new TextEncoder().encode(csv(cols,result)).length>maxBytes)
      throw Error(title+'表规范化后超过 4 MiB，请分表核对');
    return result;
  }
  function normalize(raw){
    const keys=Object.keys(layouts);
    object(raw,keys,'封装区域 regions');
    return Object.fromEntries(keys.map(k=>[k,rows(k,Object.hasOwn(raw,k)?raw[k]:[])]));
  }
  function read(key,text){
    const cols=fields(key),title=titles[key];
    if(typeof text!=='string'||text.length>maxBytes||text.length>maxBytes/3&&new TextEncoder().encode(text).length>maxBytes)
      throw Error(title+'表须为不超过 4 MiB 的 UTF-8 文本');
    const source=text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');
    const data=[],lines=[];
    let head,sep,pos=0,n=0;
    while(pos<source.length){
      let end=source.indexOf('\n',pos);
      if(end<0)end=source.length;
      const line=source.slice(pos,end);pos=end+1;n++;
      const bad=why=>{throw Error(title+' CSV 第 '+n+' 行'+why)};
      if(line.length>32768)bad('过长');
      if(!line.trim()&&!line.includes('\t'))continue;
      if(!sep)sep=line.includes('\t')&&!line.includes(',')?'\t':',';
      const parts=line.split(sep);
      if(parts.length>cols.length)bad('列数过多');
      const values=parts.map(cell=>{
        if(control.test(cell))bad('含控制字符或无效编码');
        const s=cell.trim();
        if(!s.includes('"'))return s;
        if(!/^"[^"]*"$/.test(s))bad('引号无效，单元格不能跨行或包含分隔符');
        return s.slice(1,-1).trim();
      });
      if(!head){
        head=values.map(value=>{
          const k=columns.get(token(value));
          if(!cols.includes(k))bad('含未知列 '+(value.slice(0,60)||'（空）'));
          return k;
        });
        if(new Set(head).size!==head.length)bad('含重复表头');
        for(const k of cols)if(!head.includes(k))bad('缺少 '+k+' 列');
      }else{
        if(values.length!==head.length)bad('列数与表头不符');
        if(data.length>=maxRows)bad('超过 '+maxRows+' 行');
        const entry=Object.fromEntries(head.map((k,j)=>[k,values[j]]));
        if(cols.includes('points'))entry.points=entry.points?entry.points.split('|').map(v=>v.trim().split(/\s+/)):[];
        data.push(entry);lines.push(n);
      }
    }
    if(!head)throw Error(title+' CSV 缺少表头');
    return rows(key,data,lines);
  }
  function csv(cols,data){
    const out=[cols.join(',')];
    for(const r of data)out.push(cols.map(k=>k==='points'?r.points.map(v=>v.join(' ')).join('|'):r[k]).join(','));
    return out.join('\r\n')+'\r\n';
  }
  function write(key,raw){return csv(fields(key),rows(key,raw))}
  return {normalize,read,write,number,points};
})();

export function normalizeRegions(raw){return ppRegionInput.normalize(raw)}
export function parseRegionCSV(key,text){return ppRegionInput.read(key,text)}
export function regionCSV(key,rows){return ppRegionInput.write(key,rows)}
export function normalizeRegionAngle(raw,label){return ppRegionInput.number(raw,'angle',label)}
export function normalizeSimplePolygon(raw,label){return ppRegionInput.points(raw,'prism',label,64)}
