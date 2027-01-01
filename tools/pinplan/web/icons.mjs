const paths = {
 help:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0 M9 9a3 3 0 1 1 4.5 2.6C12 12.5 12 13 12 14 M12 17h.01',
 import:'M12 16V3m-5 5 5-5 5 5 M4 14v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5',
 export:'M12 3v13m-5-5 5 5 5-5 M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4',
 undo:'M9 5 3 11l6 6 M3 11h11a6 6 0 0 1 6 6v2',redo:'M15 5l6 6-6 6 M21 11H10a6 6 0 0 0-6 6v2',
 down:'m6 9 6 6 6-6',right:'m9 6 6 6-6 6',left:'m15 6-6 6 6 6',plus:'M12 5v14 M5 12h14',close:'M6 6l12 12M6 18 18 6',
 chip:'M5 5h14v14H5zM9 9h6v6H9z M9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3M19 9h3m-3 6h3',
 expand:'M9 3H3v6m12-6h6v6M9 21H3v-6m12 6h6v-6',
 search:'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0 M16 16l5 5',
 edit:'m15 5 4 4M4 20l5-1L21 7a2 2 0 0 0 0-3l-1-1a2 2 0 0 0-3 0L5 15z',
 lock:'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3',
 unlock:'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8-1M12 14v3',
 auto:'M4 20 16 8l-3-3L1 17zM10 8l3 3 M19 12v6m-3-3h6 M20 2v4m-2-2h4 M5 2v5M2.5 4.5h5',
 check:'m5 12 4 4L19 6',ok:'M22 12A10 10 0 1 1 2 12a10 10 0 0 1 20 0 M8 12l3 3 5-6',
 error:'M22 12A10 10 0 1 1 2 12a10 10 0 0 1 20 0 M12 7v6 M12 17h.01',
 warn:'m10 4-8 14q-1 2 2 2h16q3 0 2-2L14 4q-2-3-4 0M12 9v4M12 16h.01',
 list:'M9 5h12M9 12h12M9 19h12M2 5l1 1 3-3M2 12l1 1 3-3M2 19l1 1 3-3',
 file:'M6 3h8l5 5v13H5V3zM14 3v6h5 M9 13h6m-6 4h6',
 folder:'M2 7V5a1 1 0 0 1 1-1h6l3 3h9a1 1 0 0 1 1 1v10q0 2-2 2H4q-2 0-2-2z',
 unlink:'m9 15 6-6 M8 5a5 5 0 0 0-6 6M16 19a5 5 0 0 0 6-6 M6 18l-3 3M18 6l3-3'
};
function icon(name, size=17) {
 return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;
}
