import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, realpathSync, rmSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { spacingExample } from '../tools/pinplan/examples.mjs';
import { normalizeProject } from '../tools/pinplan/inputs.mjs';
import { normalizeWireSpacing,parseSpacingCSV,spacingCSV } from '../tools/pinplan/spacing-input.mjs';
import { parseToleranceCSV,toleranceCSV } from '../tools/pinplan/tolerance-input.mjs';
import { inspectSpacing } from '../tools/pinplan/spacing-check.mjs';
import { spacingForFile,spacingCheckCSV,spacingPairsCSV } from '../tools/pinplan/spacing-output.mjs';
import { assessProject } from '../tools/pinplan/checks.mjs';
import { artifacts } from '../tools/pinplan/outputs.mjs';

const dir=fileURLToPath(new URL('../tools/pinplan/',import.meta.url));
const source=['bridge-multi.tsv','openings.csv'].map(f=>readFileSync(join(dir,'examples',f),'utf8'));
const sample=mode=>spacingExample(...source,mode);
const wire=(rows,id='B26A')=>rows.find(r=>r.wire===id);
const reportOf=files=>JSON.parse(files['report.json']);
const header='wire,diameter,minGap,source';
const row={wire:'B26a',diameter:25.5,minGap:0,source:'规范 A, "测试"  Rev 2'};
const empty={wire:row.wire,diameter:null,minGap:null,source:''};
const text=v=>Array.isArray(v)?v.join('|'):String(v??'');
const close=(a,b)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<1e-9,a+' ≠ '+b);
function records(csv){
  const [head,...lines]=csv.trimEnd().split(/\r?\n/),cols=head.split(',');
  assert.equal(new Set(cols).size,cols.length);
  return lines.map(line=>{
    const matches=[...(','+line).matchAll(/,(?:"((?:[^"]|"")*)"|([^",]*))(?=,|$)/g)];
    assert.equal(matches.map(m=>m[0]).join(''),','+line);
    assert.equal(matches.length,cols.length);
    return Object.fromEntries(matches.map(([,quoted,plain],i)=>[cols[i],plain??quoted.replaceAll('""','"')]));
  });
}

test('线距输入 · 需要投影联检，旧工程仍导出 36 项，空表与未启用严格区分',()=>{
  const {wireSpacing,...legacy}=sample(),{projection,...prior}=legacy;
  assert.throws(()=>normalizeProject({...prior,wireSpacing}),/projection/);
  assert.throws(()=>normalizeProject({...prior,projection:false,wireSpacing:[]}),/projection/);
  assert.throws(()=>normalizeProject({...legacy,wireSpacing:null}),/数组/);
  assert.deepEqual(normalizeProject({...legacy,wireSpacing:[]}).wireSpacing,[]);
  const old=artifacts(legacy);
  assert.equal(Object.keys(old).length,36);
  assert.ok(!Object.hasOwn(reportOf(old),'spacing'));
  assert.ok(!Object.hasOwn(JSON.parse(old['project.json']),'wireSpacing'));
  const enabled=reportOf(artifacts({...legacy,wireSpacing:[]}));
  assert.equal(enabled.spacing.summary.unknowns,30);
  assert.equal(enabled.spacing.summary.unknownPairs,435);
});

test('线距输入 · 最大线径、最小线间净距和来源可独立回读，空值不借用焊球尺寸',()=>{
  assert.deepEqual(normalizeWireSpacing([{wire:row.wire}]),[empty]);
  assert.deepEqual(parseSpacingCSV('wire\nB26a'),[empty]);
  assert.equal(spacingCSV([empty]),header+'\r\nB26a,,,\r\n');
  assert.deepEqual(parseSpacingCSV(header+'\nB26a,,0,'),[{...empty,minGap:0}]);
  assert.deepEqual(parseSpacingCSV('\uFEFF来源\t最小线间净距（μm）\t线号\t最大线径_um\n"规范 A, ""测试""  Rev 2"\t0\tB26a\t25.5µm'),[row]);
  assert.equal(spacingCSV([row]),header+'\r\nB26a,25.5,0,"规范 A, ""测试""  Rev 2"\r\n');
  const rows=[row,{...row,wire:'B26A'},{...row,wire:'线1/A',diameter:1e-7,minGap:1e7}];
  assert.deepEqual(parseSpacingCSV(spacingCSV(rows)),rows);
  assert.throws(()=>parseToleranceCSV(spacingCSV(rows)),/未知列/);
  assert.throws(()=>parseSpacingCSV(toleranceCSV(sample().tolerances)),/列数|未知列/);
  assert.throws(()=>parseSpacingCSV('线号,焊球直径\nB26A,32'),/未知列/);
});

test('线距输入 · 拒绝零线径、负间隔、危险来源、重复线号、非法列和超额数据',()=>{
  for(const key of ['diameter','minGap']){
    const bad=[false,{},[],NaN,Infinity,-1,'1e-999','1e999','+1+2','1nm','1mm','1_000',10000001];
    if(key==='diameter')bad.push(0,-0,'0','-0');
    for(const v of bad)assert.throws(()=>normalizeWireSpacing([{...row,[key]:v}]),new RegExp(key));
  }
  for(const s of ['=2+2','  +9','＠A','-3','＝1','A\r\nB','\u200B=1','来源\tA','A'.repeat(129),{},3])
    assert.throws(()=>spacingCSV([{...row,source:s}]),/source/);
  for(const v of [3,null,' B1','B1 ','A X','\u200DB1','@A','1,2','W'.repeat(129)])
    assert.throws(()=>normalizeWireSpacing([{wire:v}]),/wire/);
  for(const v of [null,{},'A',new Array(1),[{}],[null],[{...row,pin:'1'}],[Object.create(row)]])
    assert.throws(()=>normalizeWireSpacing(v));
  for(const s of ['','source','wire,线号','wire,min_gap,最小线间净距','wire\nB1,2','wire,source\nB1,"＝1"',
    'wire\n"W','wire,source\nW,"2"0','wire,source\nW,"A\nB"','wire\nW\0','wire\n�','wire\nW\uFEFF1'])
    assert.throws(()=>parseSpacingCSV(s),s);
  assert.throws(()=>parseSpacingCSV('\n线号\nB26A\n\nB26A'),/第 5 行.*第 3 行.*重复/);
  const many=Array.from({length:4096},(_,i)=>({...row,wire:'W'+i}));
  assert.deepEqual(parseSpacingCSV(spacingCSV(many)),many);
  assert.throws(()=>spacingCSV([...many,row]),/4096/);
  assert.throws(()=>parseSpacingCSV('线'.repeat(Math.ceil(4*1024*1024/3))),/4 MiB/);
});

test('线距导出 · 三种状态均可重建 40 项，30 条逐线记录和 435 对明细与报告逐字段对应',()=>{
  for(const mode of ['edge','ok','missing']){
    const p=sample(mode),{wireSpacing,...legacy}=p;
    wire(wireSpacing,'B01').source=row.source;
    wireSpacing.reverse();
    const original=structuredClone(p),files=artifacts(p),old=artifacts(legacy),report=reportOf(files);
    assert.equal(Object.keys(files).length,40);
    assert.deepEqual(Object.keys(files).filter(k=>!(k in old)).sort(),
      ['spacing-check.csv','spacing-pairs.csv','spacing.svg','wire-spacing.csv']);
    const restored=normalizeProject(JSON.parse(files['project.json']));
    assert.deepEqual(restored,original);
    assert.deepEqual(artifacts(restored),files);
    assert.deepEqual(parseSpacingCSV(files['wire-spacing.csv']),wireSpacing);
    assert.equal(report.tool,'PinPlan 2.7.0');
    assert.match(report.projection.scope,/spacing/);
    const {units,rules,scope,...s}=report.spacing;
    assert.equal(units,'µm');assert.match(scope,/二维/);assert.match(scope,/三维/);
    assert.deepEqual(rules,wireSpacing);
    const review=assessProject(p);
    assert.deepEqual(report.issues,review.issues);
    assert.deepEqual(s,spacingForFile(review.geometry.spacing));
    const rows=records(files['spacing-check.csv']),pairs=records(files['spacing-pairs.csv']);
    assert.equal(rows.length,30);
    assert.equal(new Set(rows.map(r=>r.wire)).size,30);
    assert.equal(pairs.length,435);
    let k=0;
    for(const [i,r] of s.rows.entries()){
      assert.equal(r.wire,report.bonding.wires[i].wire);
      assert.deepEqual(rows[i],Object.fromEntries(Object.entries(r).map(([key,v])=>[key,text(v)])));
      for(const other of s.rows.slice(i+1)){
        const {nx,ny,...pair}=s.pairs[k];
        assert.deepEqual([pair.wireA,pair.wireB],[r.wire,other.wire]);
        assert.deepEqual(pairs[k],Object.fromEntries(Object.entries(pair).map(([key,v])=>[key,text(v)])));
        k++;
      }
    }
    for(const key of ['tolerance-ends.csv','projection-check.csv','die.csv','balls.csv','wires.csv'])
      assert.equal(files[key],old[key],key);
    assert.deepEqual(original,p);
  }
});

test('线距示例 · 中心线不交叉，标称净距通过，位置公差使 B26A 与 B26B 一对不合格',()=>{
  const files=artifacts(sample()),report=reportOf(files),{rows,pairs,summary:s}=report.spacing;
  assert.deepEqual([report.projection.summary.ok,report.tolerance.summary.ok,report.dual.summary.ok],[30,30,30]);
  assert.deepEqual([s.total,s.ok,s.errors,s.unknowns,s.pairs,s.checkedPairs,s.omittedPairs],[30,28,2,0,435,435,0]);
  assert.deepEqual([s.failedPairs,s.newFailures],[1,1]);
  assert.deepEqual(report.issues.map(i=>[i.code,i.wires]),[['SPACING_GAP',['B26A','B26B']]]);
  const pair=pairs.find(r=>r.status==='error');
  // The parallel lines differ by 46 µm in X. Project onto their normal.
  const nominal=46*740/Math.hypot(521.25,740);
  close(pair.nominalDistance,nominal);close(pair.distance,nominal-1);
  close(pair.nominalGap,nominal-25);close(pair.gap,nominal-26);
  close(pair.margin,nominal-26-12);
  assert.ok(pair.nominalGap>=12&&pair.gap<12);
  for(const [id,peer] of [['B26A','B26B'],['B26B','B26A']]){
    const r=wire(rows,id);
    assert.deepEqual([r.nearest,r.peer,r.violations,r.diameter,r.required,r.status],[peer,peer,1,25,12,'error']);
    assert.deepEqual([r.gap,r.worstGap,r.margin],[pair.gap,pair.gap,pair.margin]);
    assert.equal(wire(records(files['bonding.csv']),id).issueCodes,'SPACING_GAP');
  }
});

test('线径待定 · 仅 B26A 缺值，中心距离仍可报告，相关 29 对不得填入净距或余量',()=>{
  const files=artifacts(sample('missing')),s=reportOf(files).spacing;
  assert.deepEqual([s.summary.ok,s.summary.errors,s.summary.unknowns,s.summary.checkedPairs,s.summary.unknownPairs],[29,0,1,406,29]);
  const a=wire(s.rows),q=wire(records(files['spacing-check.csv']));
  assert.deepEqual([a.status,a.diameter,a.nearest,a.peer,a.margin],['unknown',null,'','',null]);
  assert.deepEqual([q.diameter,q.nominalGap,q.gap,q.worstGap,q.margin],['','','','','']);
  const pending=records(files['spacing-pairs.csv']).filter(r=>r.status==='unknown');
  assert.equal(pending.length,29);
  for(const pair of pending){
    assert.ok([pair.wireA,pair.wireB].includes('B26A'));
    assert.ok(+pair.nominalDistance>0&&+pair.distance>0);
    assert.deepEqual([pair.nominalGap,pair.gap,pair.margin],['','','']);
  }
});

test('导出精度 · 仅在写文件时稳定化几何距离和法向量，不截断规则或修改判定',()=>{
  const p=sample(),rule=wire(p.wireSpacing);
  rule.diameter=25.1234567890123;rule.minGap=12.3234567890123;
  const g=assessProject(p).geometry.spacing,copy=structuredClone(g),report=reportOf(artifacts(p)).spacing;
  const find=v=>v.pairs.find(q=>q.wireA==='B26A'&&q.wireB==='B26B');
  const raw=find(g),out=find(report);
  assert.equal(wire(report.rows).diameter,rule.diameter);
  assert.equal(wire(report.rows).minGap,rule.minGap);
  assert.equal(out.required,rule.minGap);assert.equal(out.status,raw.status);
  for(const key of ['nominalDistance','distance','nominalGap','gap','margin'])assert.equal(out[key],Number(raw[key].toFixed(10)));
  for(const key of ['nx','ny'])assert.equal(out[key],Number(raw[key].toFixed(12)));
  spacingCheckCSV(g);spacingPairsCSV(g);spacingForFile(g);
  assert.deepEqual(g,copy);
});

// Use parallel segments to exercise output contracts independently of OA fixtures.
function parallel(ys,gaps){
  const wires=ys.map((y,i)=>({wire:'W'+i,pad:'P'+i,pin:String(i),x1:0,x2:100,y1:y,y2:y,length:100}));
  const wireSpacing=wires.map(({wire},i)=>({wire,diameter:10,minGap:gaps?.[i]??4,source:''}));
  const rows=wires.map(({wire})=>({wire,diePosition:0,landPosition:0}));
  return inspectSpacing({wireSpacing},{wires,projection:{rows}},{eps:1e-7,emit:()=>{},pairRoom:()=>true,show:String});
}
test('逐线表 · 最近邻与最小余量邻线分开，逐对明细超过 8192 对后仍统计尾部冲突',()=>{
  const separate=parallel([0,20,25],[0,1,16]);
  const [r]=records(spacingCheckCSV(separate));
  assert.deepEqual([r.nearest,r.gap,r.peer,r.nominalGap,r.worstGap,r.required,r.margin],['W1','10','W2','15','15','16','-1']);
  const ys=Array.from({length:130},(_,i)=>i*40);
  ys[129]=ys[128]+12;
  const all=parallel(ys),s=spacingForFile(all),pairs=records(spacingPairsCSV(all));
  assert.deepEqual([s.summary.pairs,s.summary.checkedPairs,s.summary.failedPairs,s.summary.omittedPairs],[8385,8385,1,193]);
  assert.equal(s.pairs.length,8192);assert.equal(pairs.length,8192);
  assert.ok(pairs.every(q=>q.status==='ok'));
  assert.deepEqual([s.rows[129].peer,s.rows[129].margin,s.rows[129].status],['W128',-2,'error']);
});

test('线距 SVG · 逐线最紧邻线和余量与报告对应，缺线径时明确待补充',()=>{
  const fmt=v=>String(Number(v.toFixed(4)));
  for(const mode of ['edge','ok','missing']){
    const files=artifacts(sample(mode)),svg=files['spacing.svg'],report=reportOf(files);
    assert.doesNotMatch(svg,/NaN|Infinity|undefined|data-a=|data-id=/);
    assert.equal(svg.match(/class="spacingDrawing"/g)?.length,30);
    const cards=svg.split('<g transform="translate(').slice(1);
    assert.equal(cards.length,30);
    for(const r of report.spacing.rows){
      const peer=r.peer||'B26B';
      const own=cards.filter(s=>s.includes('aria-label="'+r.wire+' 与 '+peer+' · 线身投影及外缘净距"'));
      assert.equal(own.length,1,r.wire);
      const [card]=own;
      assert.ok(card.includes('>'+({ok:'通过',unknown:'待定',error:'冲突'}[r.status])+'</text>'));
      if(r.diameter===null){
        assert.match(card,/资料待补充/);
        assert.equal(card.match(/class="spacingHull"/g)?.length,1);
      }else{
        assert.equal(card.match(/class="spacingHull"/g)?.length,2);
        assert.ok(card.includes(r.wire+'   Ø '+fmt(r.diameter)));
        assert.ok(card.includes('标称 '+fmt(r.nominalGap)+'     最坏 '+fmt(r.worstGap)+
          '     要求 '+fmt(r.required)+'     余量 '+fmt(r.margin)+' µm'));
      }
    }
  }
});

function fixture(t){
  const root=realpathSync(tmpdir()),work=mkdtempSync(join(root,'pinplan-spacing-'));
  t.after(()=>{
    assert.equal(realpathSync(work),work);assert.equal(dirname(work),root);
    rmSync(work,{recursive:true,force:true});
  });
  const put=(name,data)=>writeFileSync(join(work,name),data);
  const read=name=>readFileSync(join(work,name),'utf8');
  const run=(expected,...args)=>{
    const ret=spawnSync(process.execPath,[join(dir,'cli.mjs'),...args],{cwd:work,encoding:'utf8',timeout:30000});
    assert.ifError(ret.error);assert.equal(ret.status,expected,ret.stderr+ret.stdout);return ret;
  };
  return {run,put,read,work};
}

test('线距 CLI · 拒绝缺少投影、错误线号、非法输入、重复或互斥参数，失败不写出目录',t=>{
  const {run,put,work}=fixture(t),help=run(0,'--help').stdout;
  assert.match(help,/--wire-spacing/);assert.match(help,/--fit-spacing/);
  const {wireSpacing,...legacy}=sample(),{projection,...prior}=legacy;
  put('prior.json',JSON.stringify(prior));put('legacy.json',JSON.stringify(legacy));
  put('rules.csv',spacingCSV(wireSpacing));
  put('bad.csv',Buffer.from([0xc3,0x28]));put('zero.csv','wire,diameter\nB26A,0');
  const before=readdirSync(work);
  const check=(...args)=>run(1,'--project','legacy.json','--out','blocked',...args).stderr;
  assert.match(run(1,'--project','prior.json','--wire-spacing','rules.csv','--out','blocked').stderr,/--projection/);
  assert.match(check('--wire-spacing','bad.csv'),/UTF-8/);
  assert.match(check('--wire-spacing','zero.csv'),/diameter/);
  assert.match(check('--wire-spacing','rules.csv','--wire-spacing','rules.csv'),/重复/);
  assert.match(check('--fit-spacing','B26A'),/--wire-spacing/);
  assert.match(check('--wire-spacing','rules.csv','--fit-spacing','b26a'),/线号/);
  for(const other of ['--fit-landing','--fit-dual','--fit-tolerance','--fit-projection'])
    assert.match(check('--fit-spacing','B26A',other,'B26A'),/不能同时/);
  assert.deepEqual(readdirSync(work),before);
});

test('线距 CLI · 同时启用投影和线距，40 项结果可复查，调整和独立替换保留输入',t=>{
  const {put,read,run}=fixture(t),p=sample('edge'),{projection,wireSpacing,...prior}=p;
  const original=JSON.stringify(prior),csv='\uFEFF'+spacingCSV(wireSpacing);
  put('prior.json',original);put('线径 A.csv',csv);
  const args=['--project','prior.json','--projection'];
  assert.doesNotMatch(run(0,...args).stdout,/线距联检/);
  const conflict=run(2,...args,'--wire-spacing','线径 A.csv','--out','edge').stdout;
  assert.match(conflict,/线距联检 · 通过 28\/30 · 冲突 2 · 待定 0 · 线对覆盖 435\/435 对 · 冲突线对 1 对 · 新增冲突 1 对/);
  for(const [name,data] of Object.entries(artifacts(p)))assert.equal(read('edge/'+name),data,name);
  const fixed=run(0,'--project','edge/project.json','--fit-spacing','B26A','--out','fixed').stdout;
  assert.match(fixed,/已调整线距落点 · B26A/);
  assert.match(fixed,/线距联检 · 通过 30\/30 · 冲突 0 · 待定 0 · 线对覆盖 435\/435 对/);
  assert.deepEqual(JSON.parse(read('fixed/project.json')),sample('ok'));
  assert.equal(read('fixed/wire-spacing.csv'),read('edge/wire-spacing.csv'));
  const missing=sample('missing').wireSpacing;
  put('missing.csv',spacingCSV(missing));
  const partial=run(3,'--project','fixed/project.json','--wire-spacing','missing.csv','--out','partial').stdout;
  assert.match(partial,/线距联检 · 通过 29\/30 · 冲突 0 · 待定 1 · 线对覆盖 406\/435 对/);
  assert.deepEqual(JSON.parse(read('partial/project.json')),{...sample('ok'),wireSpacing:missing});
  assert.equal(read('prior.json'),original);assert.equal(read('线径 A.csv'),csv);
});
