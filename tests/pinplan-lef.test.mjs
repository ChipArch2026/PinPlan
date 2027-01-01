import test from 'node:test';
import assert from 'node:assert/strict';
import { readPadLEF } from '../tools/pinplan/lef.mjs';

const pad=(id,kind='PAD',size='52.5 BY 108')=>
  `MACRO ${id} CLASS ${kind} ; SIZE ${size} ; END ${id}`;
const old={cell:'P18',kind:'io',direction:'inout',voltage:'1.8',standards:'LVCMOS18|XX',maxDrive:'12',width:60,depth:100};

test('LEF · 保留原单元电气属性和顺序，只追加未旋转的外围 PAD 尺寸',()=>{
  const existing=[old,{...old,cell:'keep'}],before=structuredClone(existing);
  const {cells,notes}=readPadLEF([pad('P33','PAD INOUT'),pad('P18','PAD OUTPUT','75 BY 135.2')].join('\n'),existing);
  assert.deepEqual(existing,before);
  assert.deepEqual(cells,[{...old,width:75,depth:135.2},existing[1],{
    cell:'P33',kind:'',voltage:'',standards:'',maxDrive:'',direction:'',width:52.5,depth:108
  }]);
  assert.match(notes.join(' '),/新增 1.*更新同名 1.*覆盖已有尺寸 1/);
  assert.match(notes.join(' '),/未旋转.*X 宽沿芯片边/);
});

test('LEF · 兼容常见嵌套结构，PIN 和 PORT 的属性不当作库能力',()=>{
  const source=`\uFEFFVERSION 5.8 ;
  BUSBITCHARS "[]" ;
  NAMESCASESENSITIVE ON ;
  UNITS DATABASE MICRONS 1000 ; END UNITS
  LAYER m1 TYPE ROUTING ; END m1
  SITE IO_SITE CLASS PAD ; SIZE 45 BY 48 ; END IO_SITE
  PROPERTYDEFINITIONS MACRO type STRING ; END PROPERTYDEFINITIONS
  MACRO P_A
    CLASS PAD INPUT ;
    ORIGIN 0 0 ; FOREIGN P_A 0 0 ; SIZE .75 BY 135.0000 ;
    SYMMETRY R90 X Y ; SITE IO_SITE ;
    PIN PAD
      DIRECTION OUTPUT ;
      USE POWER ;
      PORT CLASS CORE ; LAYER M1 ; RECT 0 0 10 5 ; END
      PORT LAYER M2 ; POLYGON 0 0 1 1 2 0 ; END
    END PAD
    PIN VSS! DIRECTION INOUT ; USE GROUND ; END VSS!
    OBS LAYER M1 ; RECT 1 1 2 2 ; END
    DENSITY LAYER M1 ; RECT 1 1 2 2 38 ; END
    TIMING FROMPIN PAD ; TOPIN VSS! ; END TIMING
  END P_A
  END LIBRARY`;
  const {cells}=readPadLEF(source.replaceAll('\n','\r\n'));
  assert.equal(cells.length,1);
  assert.deepEqual(cells[0],{cell:'P_A',kind:'',direction:'',voltage:'',standards:'',maxDrive:'',width:.75,depth:135});
});

test('LEF · 注释、带转义引号的字符串、扩展和属性定义均不制造宏',()=>{
  const source=`# ${pad('fake')}
  // ${pad('fake2')}
  /* ${pad('fake3')} */
  PROPERTYDEFINITIONS MACRO size_property STRING ; END PROPERTYDEFINITIONS
  BEGINEXT "VENDOR"
    ${pad('fake4')}
  ENDEXT
  MACRO X CLASS PaD ; PROPERTY label "text \\" END X ; ${pad('fake5')} ; " ;
  SIZE 10 /* unit */ BY 2.45 ;# END X
  END X`;
  assert.deepEqual(readPadLEF(source).cells.map(c=>c.cell),['X']);
});

test('LEF · 类别关键字忽略大小写，宏名严格区分大小写',()=>{
  const source=['PAD','PAD POWER','PAD INPUT','PAD OUTPUT','PAD INOUT'].map((k,i)=>pad('P'+i,k)).join('\n');
  const data=readPadLEF(source+'\nmacro p0 class pad input ; size 72 by 99 ; end p0');
  assert.equal(data.cells.length,6);
  assert.equal(data.cells.at(-1).cell,'p0');
  assert.ok(data.cells.every(c=>c.kind===''&&c.direction===''));
});

test('LEF · 跳过非 PAD、SPACER、AREAIO、未知子类与无明确资料的宏',()=>{
  const a=[pad('P'),pad('P18','PAD SPACER'),pad('ball','PAD AREAIO'),pad('P9','PAD SPECIAL'),
    pad('FILL','CORE SPACER'),pad('strap','COVER','0 BY 0'),pad('BLK','BLOCK'),
    'MACRO hole CLASS PAD ; END hole','MACRO N SIZE 3 BY 4 ; END N'];
  const {cells,notes}=readPadLEF(a.join(' '),[old]);
  assert.equal(cells.length,2);assert.deepEqual(cells[0],old);
  assert.match(notes.join(' '),/非 PAD 3.*未支持子类 3.*缺 CLASS 或 SIZE 2/);
});

test('LEF · 无可导入的条目给出跳过原因，不能用空结果覆盖现有库',()=>{
  for(const text of ['',pad('P','PAD SPACER'),pad('P','PAD AREAIO'),'MACRO p CLASS PAD ; END p',pad('P','CORE')]){
    assert.throws(()=>readPadLEF(text,[old]),/未找到.*跳过/);
  }
  assert.equal(old.width,60);
});

test('LEF · 重复宏、重复块属性和已有重复索引均拒绝，库保持原状',()=>{
  const previous=[structuredClone(old)];
  for(const text of [pad('P18')+' '+pad('P18'),'MACRO P18 CLASS PAD ; CLASS PAD OUTPUT ; SIZE 2 BY 3 ; END P18',
    'MACRO P18 CLASS PAD ; SIZE 2 BY 3 ; SIZE 1 BY 2 ; END P18']) {
    assert.throws(()=>readPadLEF(text,previous),/重复/);
    assert.deepEqual(previous,[old]);
  }
  assert.throws(()=>readPadLEF(pad('good'),[old,old]),/重复/);
});

test('LEF · 缺 END、错名、嵌套损坏或分号缺失时错误指出行号',()=>{
  for(const bad of [
    'MACRO p CLASS PAD ; SIZE 1 BY 2 ;',
    'MACRO p CLASS PAD ; SIZE 1 BY 2 ; END X',
    'MACRO p CLASS PAD ; SIZE 1 BY 2 ; END P',
    'MACRO p CLASS PAD ; SIZE 1 BY 2 ; PIN a PORT LAYER M1 ; END a END p',
    'MACRO p CLASS PAD ; SIZE 1 BY 2 ; PIN a END b END p',
    'MACRO p CLASS PAD ; SIZE 1 BY 2 ; OBS LAYER M1 ; END p',
    'MACRO p CLASS PAD ; SIZE 1 BY 2 END p',
    'MACRO p CLASS PAD SIZE 1 BY 2 ; END p',
    'MACRO p CLASS PAD ; MACRO n CLASS PAD ; END n END p',
    'MACRO p CLASS PAD ; SIZE 1 BY 2 ; PORT LAYER M1 ; END END p',
    'MACRO p CLASS PAD ; SIZE 1 BY 2 ; END p /*',
    'MACRO p CLASS PAD ; SIZE 1 BY 2 ; END p "',
    'MACRO CLASS PAD ; SIZE 1 BY 2 ; END',
    'BEGINEXT "VENDOR"','PROPERTYDEFINITIONS MACRO X STRING ;'
  ])assert.throws(()=>readPadLEF(pad('good')+'\n'+bad),/LEF 第 \d+ 行/);
});

test('LEF · 非法数值、非十进制和非法标识受到约束',()=>{
  for (const size of ['0 BY 2','1 BY 0','1.2e2 BY 3','4 X 5','1.2 BY NaN','-1 BY 2','1 BY 2 ; ;','1 BY 2 EXTRA','10000001 BY 3'])
    assert.throws(()=>readPadLEF(pad('p','PAD',size)),/LEF/);
  for(const name of ['=cmd','+cmd','-x','@bad','A;B','P\u202Eb','a'.repeat(129),'"P1"'])
    assert.throws(()=>readPadLEF(pad(name)),/LEF/);
  for(const source of ['\0','\uFFFD',null,42,' '.repeat(24*1024*1024+1)])assert.throws(()=>readPadLEF(source),/UTF-8/);
});

test('LEF · 宏合并至行数上限仍可覆盖已有尺寸，不能追加超限单元',()=>{
  const rows=Array.from({length:4096},(_,i)=>({cell:'P'+i}));
  const last=readPadLEF(pad('P4095'),rows);
  assert.equal(last.cells.at(-1).depth,108);
  assert.match(last.notes[0],/覆盖已有尺寸 0/);
  assert.throws(()=>readPadLEF(pad('new'),rows),/4096/);
});
test('LEF · 真实规模 IO 库超过旧的 4 Mi 字符限制时仍可读取完整宏',()=>{
  const text='#'+'x'.repeat(6*1024*1024)+'\n'+pad('largePad');
  assert.equal(readPadLEF(text).cells[0].cell,'largePad');
});
