import { createWireRuleTable } from './tolerance-input.mjs';

// Use the maximum process-adjusted wire diameter, independent of ball size.
const ppSpacingInput=createWireRuleTable('线距规则',{
  diameter:['wireDiameter','maxWireDiameter','线径','最大线径','键合线径','键合线直径','最大键合线直径','导线直径'],
  minGap:['minWireGap','minWireSpacing','最小线距','最小线间距','线间净距','最小线间净距','最小净距','线间最小净距']
});
export function normalizeWireSpacing(raw){return ppSpacingInput.rows(raw)}
export function parseSpacingCSV(text){return ppSpacingInput.read(text)}
export function spacingCSV(rows){return ppSpacingInput.write(rows)}
