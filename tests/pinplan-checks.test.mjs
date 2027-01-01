import test from 'node:test';
import assert from 'node:assert/strict';
import {analyze, suggest} from '../tools/pinplan/checks.mjs';

const port = (extra = {}) => ({
  name:'bus[0]', kind:'io', direction:'output', voltage:'1.80', standard:'LV_A', pin:'A1',
  drive:'', slew:'', pull:'', pair:'', polarity:'', locked:false, ...extra
});
const pin = (extra = {}) => ({
  pin:'A1', pad:'', kind:'io', direction:'inout', bank:'IOA', voltage:'1.8', standards:'LV_A|LV_B', maxDrive:'8',
  pair:'', polarity:'', ...extra
});
const project = (ports = [port()], pins = [pin()]) => ({name:'test',ports,pins});
const one = (p, s) => project([port(p)], [pin(s)]);
const codes = data => analyze(data).map(i => i.code);
const matches = (data, code, level) => {
  const issue = analyze(data).find(item => item.code === code);
  assert.ok(issue, `missing ${code}, got ${JSON.stringify(analyze(data))}`);
  assert.equal(issue.level, level);
  assert.ok(issue.message && Array.isArray(issue.ports) && Array.isArray(issue.pins));
  return issue;
};
const assignments = data => suggest(data).ports.map(p => p.pin);
const differential = () => project([
  port({name:'txp', pair:'tx', polarity:'P', pin:'A1'}),
  port({name:'txn', pair:'tx', polarity:'N', pin:'A2'})
], [
  pin({pin:'A2', pair:'D01', polarity:'N'}),
  pin({pin:'A1', pair:'D01', polarity:'P'})
]);

test('numeric V and mA comparisons, allowed standards and explicit defaults', () => {
  assert.deepEqual(analyze(one({drive:'8.0',slew:'FAST',pull:'NONE',standard:'LV_B'})), []);
  assert.deepEqual(analyze(one({direction:'input',pull:'UP'})), []);
  assert.deepEqual(analyze(one({kind:'clock'},{kind:'clock'})), []);
  assert.deepEqual(analyze(one({direction:'inout'},{direction:'inout'})), []);
  assert.deepEqual(analyze(one({name:'constructor'},{bank:'__proto__',pad:'toString'})), []);
});

test('missing evidence cannot validate an empty design or names with no binding', () => {
  assert.deepEqual(codes(project([], [])), ['NO_PORTS','NO_PINS']);
  assert.deepEqual(codes(one({pin:'',locked:true})), ['UNASSIGNED']);
  assert.deepEqual(matches(one({pin:'X0'}), 'UNKNOWN_PIN', 'error').pins, ['X0']);
});

for (const [code,p,s] of [
  ['KIND_MISSING',{kind:''},{}], ['KIND_MISSING',{}, {kind:''}],
  ['DIRECTION_MISSING',{direction:''},{}], ['DIRECTION_MISSING',{}, {direction:''}],
  ['VOLTAGE_MISSING',{voltage:''},{}], ['VOLTAGE_MISSING',{}, {voltage:''}],
  ['BANK_MISSING',{}, {bank:''}], ['STANDARD_MISSING',{standard:''},{}],
  ['STANDARDS_MISSING',{}, {standards:''}], ['MAX_DRIVE_MISSING',{drive:'2'},{maxDrive:''}]
]) {
  test(`missing ${code} ${Object.keys(p).length ? 'port' : 'pin'} also blocks recommendation`, () => {
    matches(one(p,s), code, 'unknown');
    assert.deepEqual(assignments(one({...p,pin:''},s)), ['']);
  });
}

for (const [code,p,s] of [
  ['KIND',{kind:'clock'},{}], ['KIND',{}, {kind:'analog'}], ['KIND',{}, {kind:'power'}],
  ['RESERVED',{}, {kind:'reserved'}], ['DIRECTION',{direction:'inout'},{direction:'input'}],
  ['DIRECTION',{direction:'input'},{direction:'output'}], ['VOLTAGE',{voltage:'3.3'},{}],
  ['STANDARD',{standard:'LV'},{}], ['DRIVE',{drive:'8.1'},{}],
  ['INPUT_DRIVE',{direction:'input',slew:'SLOW'},{}], ['INPUT_DRIVE',{direction:'input',drive:'1'},{}],
  ['INVALID_DRIVE',{drive:'-1'},{}], ['INVALID_SLEW',{slew:'?'} ,{}], ['INVALID_PULL',{pull:'?'} ,{}],
  ['INVALID_VOLTAGE',{voltage:'0'},{}], ['INVALID_MAX_DRIVE',{drive:'1'}, {maxDrive:'invalid'}]
]) {
  test(`conflict ${code} ${JSON.stringify(p)} ${JSON.stringify(s)}`, () => {
    const issue = matches(one(p,s), code, 'error');
    assert.deepEqual(issue.ports, ['bus[0]']);
    assert.deepEqual(issue.pins, ['A1']);
    assert.deepEqual(assignments(one({...p,pin:''},s)), ['']);
  });
}

test('one diagnostic identifies all users of a physical pin and both pins of a reused PAD', () => {
  const data = project([port(), port({name:'z'})], [pin({pad:'P'}), pin({pin:'A2', pad:'P'})]);
  assert.deepEqual(matches(data, 'PIN_CONFLICT','error').ports,['bus[0]','z']);
  assert.deepEqual(matches(data, 'PAD_CONFLICT','error').pins,['A1','A2']);
  assert.equal(codes(data).length,2);
  assert.deepEqual(assignments(project([port({pin:''})],data.pins)),['']);
});

test('analog and supply pins need explicit voltage, no Bank, no digital attributes', () => {
  for (const [kind,voltage] of [['power','1.2'],['power','-1.2'],['ground','0'],['analog','2.5'],['analog','-2.5']]) {
    const properties = {kind,voltage,direction:kind==='analog'?'input':''};
    const p = {...properties,standard:''}, s = {...properties,bank:'',standards:''};
    assert.deepEqual(codes(one(p,s)),[]);
    matches(one({...p,voltage:''},s),'VOLTAGE_MISSING','unknown');
    matches(one({...p,pull:'DOWN'},s),'NON_DIGITAL','error');
    assert.deepEqual(assignments(one({...p,pin:''},s)),['']);
  }
  matches(one({kind:'ground',voltage:'1.8',standard:''},{kind:'ground'}),'INVALID_VOLTAGE','error');
  matches(one({kind:'analog',direction:'',standard:''},{kind:'analog'}),'DIRECTION_MISSING','unknown');
});

test('Bank contradiction considers unused digital pins and logical demands, excludes unrelated pin types', () => {
  const data = project([port()],[pin(),pin({pin:'A2',kind:'clock',voltage:'3.3'})]);
  assert.deepEqual(matches(data,'BANK_VOLTAGE','error').pins,['A1','A2']);
  data.pins[1].kind = 'analog';
  assert.deepEqual(codes(data),[]);
  data.pins[1].kind = 'io';
  data.pins[1].voltage = '';
  data.ports.push(port({name:'aux',pin:'A2',voltage:'2.5'}));
  matches(data,'BANK_VOLTAGE','error');
  matches(data,'VOLTAGE_MISSING','unknown');
  data.pins[1].voltage = '1.8';
  matches(data,'BANK_VOLTAGE','error');
  matches(data,'VOLTAGE','error');
  data.ports[0].pin = '';
  assert.deepEqual(assignments(data),['','A2']);
  data.pins.push(pin({pin:'B1',bank:'IOB'}));
  assert.deepEqual(assignments(data),['B1','A2']);
});

test('differential group identifiers are local to each table, polarity is absolute', () => {
  const data = differential();
  assert.deepEqual(codes(data),[]);
  [data.ports[0].pin,data.ports[1].pin] = ['A2','A1'];
  assert.deepEqual(codes(data),['POLARITY','POLARITY']);
  data.ports[0].polarity = 'N';
  matches(data,'PAIR_POLARITY','error');
  data.ports[0].polarity = '';
  matches(data,'POLARITY_MISSING','unknown');
});

test('missing and malformed physical pair groups remain distinct from proven split groups', () => {
  const data = differential();
  data.pins[0].pair = '';
  matches(data,'PAIR_MISSING','unknown');
  matches(data,'PAIR_CAPABILITY','unknown');
  matches(data,'PAIR_SIZE','unknown');
  data.pins[0].pair = 'D02';
  matches(data,'PAIR_SPLIT','error');
  data.pins[0].pair = 'D01';
  data.pins[0].bank = 'IOB';
  matches(data,'PAIR_BANK','error');
  data.pins.push(pin({pin:'A3',pair:'D01',polarity:'P'}));
  matches(data,'PAIR_SIZE','error');
});

test('logical pair properties and cardinality must agree', () => {
  for (const change of [{voltage:'2.5'},{direction:'input'},{standard:'LV_B'},{kind:'clock'}]) {
    const data = differential();
    Object.assign(data.ports[1],change);
    matches(data,'PAIR_PROPERTIES','error');
    data.ports.forEach(p => {p.pin='';});
    assert.deepEqual(assignments(data),['','']);
  }
  const data = differential();
  data.ports.pop();
  matches(data,'PAIR_SIZE','unknown');
  data.ports[0].pin = '';
  assert.deepEqual(assignments(data),['']);
});

test('suggestion reserves differential pairs before singles and does not mutate the source', () => {
  const data = differential();
  data.ports.forEach(p => {p.pin='';});
  data.ports.unshift(port({name:'single',pin:''}));
  data.pins.push(pin({pin:'C1'}));
  const before = structuredClone(data);
  const proposed = suggest(data);
  assert.deepEqual(data,before);
  assert.deepEqual(proposed.ports.map(p=>p.pin), ['C1','A1','A2']);
  assert.deepEqual(codes(proposed),[]);
  assert.deepEqual(suggest(proposed),proposed);
  proposed.pins[0].pin = 'test';
  assert.deepEqual(data,before);
});

test('partially bound pair uses only its mate, never an unrelated group', () => {
  const data = differential();
  data.pins.unshift(...data.pins.map(s => ({...s,pair:'D00',pin:s.pin.replace('A','B')})));
  data.ports[0].locked = true;
  data.ports[1].pin = '';
  assert.deepEqual(assignments(data),['A1','A2']);
  data.ports.push(port({name:'taken',pin:'A2'}));
  assert.deepEqual(assignments(data),['A1','','A2']);
  data.ports[0].pin = '';
  assert.deepEqual(assignments(data),['','','A2']);
  data.ports[0].locked = false;
  assert.deepEqual(assignments(data),['B1','B2','A2']);
});

test('insufficient evidence on one side prevents a new half-pair', () => {
  const data = differential();
  data.ports.forEach(p=>{p.pin='';});
  data.pins[0].standards = '';
  assert.deepEqual(assignments(data),['','']);
  data.pins[0].standards = 'LV_A';
  data.pins[0].polarity = 'P';
  assert.deepEqual(assignments(data),['','']);
  data.pins[0].polarity = 'N';
  data.ports[1].drive = '9';
  assert.deepEqual(assignments(data),['','']);
});

test('suggestion never moves an assigned, invalid, reserved or locked row', () => {
  const data = project([
    port({name:'unknown',pin:'X'}), port({name:'wrong',pin:'R'}), port({name:'lock',pin:'',locked:true}),
    port({name:'one',pin:''}), port({name:'two',pin:''}), port({name:'three',pin:''})
  ], [pin({pin:'R',kind:'reserved'}),pin({pin:'R2',kind:'reserved'}),pin({pin:'Z3'}),pin({pin:'Z1'})]);
  assert.deepEqual(assignments(data),['X','R','','Z3','Z1','']);
});

test('4096 lanes can be checked and assigned without pin reuse, including an incompatible bus', () => {
  const data = project(
    Array.from({length:4096},(_,i)=>port({name:`data[${i}]`,pin:''})),
    Array.from({length:4096},(_,i)=>pin({pin:`A${i}`}))
  );
  const matched = suggest(data);
  assert.deepEqual(codes(matched),[]);
  assert.equal(new Set(matched.ports.map(p=>p.pin)).size,4096);
  for (const p of data.ports) p.standard = 'UNKNOWN';
  assert.ok(suggest(data).ports.every(p=>!p.pin));
});

