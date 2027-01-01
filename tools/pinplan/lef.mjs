import { normalizeAsic } from './asic.mjs';

// A restricted LEF reader. A macro's PIN names and CLASS qualifiers do not
// supply the electrical capability of its die-to-package connection.
const pinPlanLefPads = (() => {
  function tokenizer(text) {
    if (typeof text!=='string' || text.length>24*1024*1024 || /[\u0000\uFFFD]/.test(text))
      throw Error('LEF 需要不超过 24 Mi 字符的 UTF-8 文本。');
    const src=text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');
    let pos=0, line=1;
    return function next() {
      while (pos<src.length) {
        const c=src[pos], start=line;
        if (/\s/.test(c)) { if(c==='\n')line++; pos++; continue; }
        if (c==='#' || src.startsWith('//',pos)) {
          const e=src.indexOf('\n',pos);
          pos=e<0?src.length:e;
          continue;
        }
        if (src.startsWith('/*',pos)) {
          pos+=2;
          while (pos<src.length && !src.startsWith('*/',pos)) if (src[pos++]==='\n') line++;
          if (pos>=src.length) throw Error('LEF 第 '+start+' 行的注释未闭合。');
          pos+=2;
          continue;
        }
        if (c==='"') {
          pos++;
          while (pos<src.length && src[pos]!=='"') {
            if (src[pos]==='\\') pos++;
            if (src[pos++]==='\n')line++;
          }
          if (pos>=src.length) throw Error('LEF 第 '+start+' 行的字符串未闭合。');
          pos++;
          return {word:'"',upper:'"',line:start};
        }
        const begin=pos++;
        if (c!==';') while (pos<src.length && !/[\s;"]/.test(src[pos])) pos++;
        if (pos-begin>4096) throw Error('LEF 第 '+start+' 行出现过长的标识或数值。');
        const word=src.slice(begin,pos);
        return {word,upper:word.toUpperCase(),line:start};
      }
      return {word:'',upper:'',line};
    };
  }
  function read(text,previous) {
    const cells=normalizeAsic({cells:previous}).cells;
    const library=new Map(cells.map(c=>[c.cell,c]));
    const names=new Set();
    const next=tokenizer(text);
    let t=next(), added=0, updated=0, replaced=0, nonPad=0, ignored=0, missing=0;
    function take() { const was=t; t=next(); return was; }
    function fail(msg,at=t) { throw Error('LEF 第 '+at.line+' 行，'+msg); }
    function nameAfter(keyword) {
      if (!t.word || [';','"','MACRO','END','PIN','PORT','OBS','CLASS','SIZE'].includes(t.upper))
        fail(keyword+' 缺少可识别的名称。');
      return take().word;
    }
    function endName(name) {
      if (t.word!==name) fail('END 后应为 '+name.slice(0,128)+'，请核对名称和嵌套层级。');
      take();
    }
    // Require a semicolon before the next structural delimiter. In particular
    // a damaged property cannot swallow a following SIZE or MACRO.
    function statement(head) {
      const values=[];
      while (t.word!==';') {
        if (!t.word || ['END','MACRO','PIN','PORT','OBS','SIZE','CLASS'].includes(t.upper))
          fail(head.word.slice(0,64)+' 语句不完整或缺少分号。',head);
        if (values.length<4) values.push(t.word);
        take();
      }
      take();
      return values;
    }
    function block(type,name='') {
      while (t.word) {
        const head=take();
        if (head.upper==='END') {
          if (name) endName(name);
          return;
        }
        if (head.upper==='PORT' && type==='PIN') block('PORT');
        else if (['MACRO','OBS','PIN','PORT','TIMING','DENSITY'].includes(head.upper))
          fail(type+' 内出现意外的 '+head.word+'，请核对 END。',head);
        else if (head.word!==';') statement(head);
      }
      fail(type+' 未闭合，缺少 END。');
    }
    function macro(open) {
      const id=nameAfter('MACRO');
      if (id.length>128 || !/^[\p{L}\p{N}_$][\p{L}\p{N}_.$:/\[\]-]*$/u.test(id))
        fail('MACRO 名称不安全或不在支持范围内。',open);
      if (names.has(id)) fail('MACRO '+id+' 重复定义。',open);
      if (names.size>=16384) fail('超过 16384 个宏的读取上限。',open);
      names.add(id);
      let category, size;
      while (t.word && t.upper!=='END') {
        const head=take();
        switch(head.upper) {
          case 'MACRO': fail('MACRO '+id+' 未闭合，缺少 END '+id+'。',head); break;
          case 'PIN': block('PIN',nameAfter('PIN')); break;
          case 'OBS':
          case 'DENSITY': block(head.upper); break;
          case 'TIMING': block('TIMING','TIMING'); break;
          case 'PORT': fail('PORT 应位于 PIN 块内。',head); break;
          case 'CLASS':
            if (category) fail(id+' 重复声明 CLASS。',head);
            category=statement(head).map(s=>s.toUpperCase());
            if (!category.length) fail(id+' 的 CLASS 缺少类型。',head);
            break;
          case 'SIZE': {
            if (size) fail(id+' 重复声明 SIZE。',head);
            const args=statement(head);
            const decimal=s=>/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(s) && Number.isFinite(+s);
            if (args.length!==3 || args[1].toUpperCase()!=='BY' || !decimal(args[0]) || !decimal(args[2]))
              fail(id+' 的 SIZE 应为十进制宽度 BY 深度，单位 µm。',head);
            size={width:Number(args[0]),depth:Number(args[2])};
            break;
          }
          case ';': fail('MACRO '+id+' 内存在多余分号。',head); break;
          default: statement(head);
        }
      }
      if (!t.word) fail('MACRO '+id+' 未闭合，缺少 END '+id+'。',open);
      take();
      endName(id);
      if (!category) { missing++; return; }
      if (category[0]!=='PAD') { nonPad++; return; }
      if (category.length>2 || (category.length===2 && !['INPUT','OUTPUT','INOUT','POWER'].includes(category[1]))) {
        ignored++; return;
      }
      if (!size) { missing++; return; }
      if (!(size.width>0 && size.depth>0 && size.width<=1e7 && size.depth<=1e7))
        fail(id+' 的 SIZE 宽度和深度必须为正且不超过 10000000 µm。',open);
      const old=library.get(id);
      if (old) {
        updated++;
        if (old.width!=null || old.depth!=null) replaced++;
        Object.assign(old,size);
      } else {
        if (cells.length>=4096) fail('合并后 IO 单元库超过 4096 行。',open);
        cells.push({cell:id,...size});
        added++;
      }
    }
    while (t.word) {
      const head=take();
      if (head.upper==='MACRO') macro(head);
      else if (head.upper==='PROPERTYDEFINITIONS' || head.upper==='BEGINEXT') {
        // MACRO is also a property target in PROPERTYDEFINITIONS.
        const endKey=head.upper==='BEGINEXT' ? 'ENDEXT' : 'END';
        while (t.word && t.upper!==endKey) take();
        if (!t.word) fail(head.word+' 未闭合。',head);
        take();
        if (endKey==='END') {
          if (t.upper!==head.upper) fail('缺少 END PROPERTYDEFINITIONS。',head);
          take();
        }
      } else if (head.upper==='END' && t.upper==='LIBRARY') {
        take();
        if (t.word===';') take();
        if (t.word) fail('END LIBRARY 后还有其他内容。');
      }
    }
    const skipped=`跳过非 PAD ${nonPad} 个，SPACER、AREAIO 或其他未支持子类 ${ignored} 个，缺 CLASS 或 SIZE ${missing} 个。`;
    if (!added && !updated) throw Error('LEF 未找到能导入的外围 CLASS PAD 宏。'+skipped);
    const notes=[
      `新增 ${added} 个 IO 单元，更新同名 ${updated} 个，其中覆盖已有尺寸 ${replaced} 个。`,
      skipped,
      '尺寸取未旋转的 SIZE（µm），假设 X 宽沿芯片边、Y 深沿法向。请核对实际朝向与焊点位置。',
      '保留已有电气属性。新增单元仅有名称和尺寸，方向、类型、电压、标准与驱动能力须另查。'
    ];
    return {cells:normalizeAsic({cells}).cells,notes};
  }
  return read;
})();

export function readPadLEF(text,previousCells=[]) {
  return pinPlanLefPads(text,previousCells);
}
