"use strict";

const glyphs = {
  speaker:'<path d="M3 9h4l5-4v14l-5-4H3zM16 9a4 4 0 0 1 0 6m3-9a8 8 0 0 1 0 12"/>',
  silent:'<path d="M3 9h4l5-4v14l-5-4H3zM16 10l5 5m0-5-5 5"/>',
  claude:'<g stroke="#ff9979" stroke-width="2.7">'+Array.from({length:12},(_,i)=>'<path transform="rotate('+i*30+' 12 12)" d="M12 12 11.4 '+(i%3===2?3.9:1.8)+'"/>').join('')+'</g>',
  running:'<path d="M3 10v4m6-9v14m6-11v8m6-6v4" stroke-width="2.8"/>',
  waiting:'<circle cx="12" cy="12" r="9.5"/><path d="M12 7v6m0 4v-.2"/>',
  failed:'<path d="M10 4a2.3 2.3 0 0 1 4 0l8 14a2 2 0 0 1-1.7 3H3.7A2 2 0 0 1 2 18zM12 9v4m0 4v-.2"/>',
  done:'<circle cx="12" cy="12" r="9.5"/><path d="m7.6 12.4 3 2.9 5.9-6.4"/>',
  wifi:'<path d="M2 8.4a15.7 15.7 0 0 1 20 0M5.4 12a10.4 10.4 0 0 1 13.2 0M8.6 15.5a5.4 5.4 0 0 1 6.8 0"/><circle cx="12" cy="19" r="1.3" fill="currentColor" stroke="none"/>',
  down:'<path d="m5 9 7 6 7-6"/>',
  back:'<path d="M15 5 8 12l7 7"/>',
  right:'<path d="m9 5 7 7-7 7"/>',
  refresh:'<path d="M3 10a9.1 9.1 0 0 1 15.6-4.3L21 8M21 3v5h-5M21 14a9.1 9.1 0 0 1-15.6 4.3L3 16M3 21v-5h5"/>',
  clock:'<circle cx="12" cy="12" r="9.25"/><path d="M12 6.5V12l4 2.4"/>',
  sun:'<circle cx="12" cy="12" r="4.4"/><path d="M12 1v2m0 18v2M1 12h2m18 0h2M4.2 4.2l1.5 1.5m12.6 12.6 1.5 1.5m0-15.6-1.5 1.5M5.7 18.3l-1.5 1.5"/>',
  aim:'<circle cx="12" cy="12" r="8.2"/><circle cx="12" cy="12" r="2.5"/><path d="M12 1v5m0 12v5M1 12h5m12 0h5"/>',
  token:'<path d="m2 7 10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5" stroke-width="2.35"/>',
  cursor:'<g stroke="none" fill="currentColor"><path d="m12 1 10 5.5v11L12 23 2 17.5v-11Z"/><path fill="#262a47" d="m4.5 7.8 15.3.1L12 20.5v-8.2z"/></g>',
  gpt:'<g fill="none" stroke="#77edc6" stroke-width="1.55" stroke-linejoin="round">'+Array.from({length:6},(_,i)=>'<path transform="rotate('+i*60+' 12 12)" d="M8.32 12.7V6.9a5.75 5.75 0 0 1 10.9-2.1M8.32 9.88l7.6-4.39"/>').join('')+'</g>',
  agy:'<g fill="none" stroke-width="3.8" stroke-linecap="round"><path d="M2.8 19C7 18 7.9 4.2 12 4.2S17 18 21.2 19" stroke="#6ba7ff"/><path d="M7.5 11.1C8.8 7.6 10 4.2 12 4.2S15.1 7.4 16 10" stroke="#ffbe4e"/><path d="M9 7.3Q12 .6 15 7.3" stroke="#ff7265"/></g>',
  deep:'<g fill="#8ccdff" stroke="none"><path d="M1.3 8.4c1.2 1.3 3.1 2 5.7 1.9 3.6-2.7 8-4.4 12.2-1.5.2-2.7 1.6-4.6 4.3-4.9-1 1.5-1.1 3.6-1 4.5l1.3 2.5c-2 0-3.1-.1-3.9 1.4C17.6 19.1 9 21.1 3.6 16.4 2.1 15 .6 12.5 1.3 8.4Z"/><path fill="#233654" d="M5.5 11.2Q10 18.5 15.6 16C12 15.8 9.6 13.9 8 11.1Z"/><circle cx="16.5" cy="10.7" r="1.15" fill="#243a51"/></g>',
  kiro:'<path fill="#c8b0ff" stroke="none" d="M2.6 20v-9a9.4 9.4 0 0 1 18.8 0v9c0 2-2.4 1.4-3.8.3l-1.3-.8-2.4 1.6q-1.9 1.3-3.8 0l-2.4-1.6-1.3.8c-1.4 1.1-3.8 1.7-3.8-.3Z"/><path d="M9 10v2.5m6-2.5v2.5" stroke="#2a2540" stroke-width="2.7"/>',
  cc:'<g stroke="#dbbaff"><path d="m2 7 10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5" stroke-width="2.2"/></g>'
};
const icon = (id,cls='')=>'<svg class="ico '+cls+'" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" fill="none" stroke="currentColor" stroke-width="2.15" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">'+glyphs[id]+'</svg>';
