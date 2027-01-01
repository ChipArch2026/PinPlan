import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { pcbDataSources, verifyPCBData } from './io-pcb-reference.mjs';

export async function loadPCBData(){
 const data={};
 for(const [k,name] of pcbDataSources())data[k]=JSON.parse(await readFile(new URL('./examples/'+name+'.json',import.meta.url),'utf8'));
 return verifyPCBData(data,text=>createHash('sha256').update(text).digest('hex'));
}
