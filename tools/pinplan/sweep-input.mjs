import { createWireRuleTable } from './tolerance-input.mjs';

// maxSweep is a per-wire lateral bound in µm, independent of endpoint
// position tolerance and maximum wire diameter. Blank is unknown.
const ppSweepInput=createWireRuleTable('线扫规则',{
  maxSweep:['wireSweep','maxWireSweep','线扫','线扫量','最大线扫','最大线扫量','线扫上限','横向线扫','横向线扫量',
    '最大横向线扫','最大横向线扫量','最大横向位移','横向位移上限']
});
export function normalizeWireSweep(raw){return ppSweepInput.rows(raw)}
export function parseSweepCSV(text){return ppSweepInput.read(text)}
export function sweepCSV(rows){return ppSweepInput.write(rows)}
