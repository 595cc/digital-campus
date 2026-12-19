const paths = {
  down:'M5 9l7 7 7-7',
  reset:'M4 4v6h6M4 10a8.5 8.5 0 1 1 1 7',
  sliders:'M3 7h3m5 0h10M3 17h10m5 0h3M11 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0M18 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0',
  cloud:'M6 18a4.5 4.5 0 0 1-.4-9A6.5 6.5 0 0 1 18 10a4 4 0 1 1 0 8Z',
  rain:'M5 15a4 4 0 0 1 .6-8A6.5 6.5 0 0 1 18 8a3.6 3.6 0 0 1 1 7M9 14l-2 6m6-5-2 6m6-7-2 6',
  snow:'M12 2v20M8 4l4 3 4-3M8 20l4-3 4 3M3 7l18 10M3 17 21 7M3 11l4-2-1-4M18 19l-1-4 4-2M3 13l4 2-1 4M18 5l-1 4 4 2',
  mist:'M3 7h9m4 0h4M6 12h14M3 17h4m4 0h7',
  spring:'M12 20v-7Q2 14 3 4q9 0 9 9 0-9 9-9 0 10-9 9',
  leaf:'M20 3C17 7 2 3 5 18 19 23 21 10 20 3ZM3 21l12-12',
  fall:'m12 2 3 6 3-2-1 6 5-1-5 6 1 2-6-2-6 2 1-2-5-6 5 1-1-6 3 2ZM12 14v8',

  clock:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM12 6v6l4 2',
  search:'M20 20l-4.8-4.8 M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z',
  list:'M8 6h13M8 12h13M8 18h13 M3 6h.2M3 12h.2M3 18h.2',
  close:'M5 5l14 14M5 19 19 5',
  campus:'m3 7 9-4 9 4-9 4-9-4ZM3 12l9 4 9-4M3 17l9 4 9-4',
  gate:'M3 20V7h18v13M2 4h20M7 20v-9h10v9M2 20h6m8 0h6',
  lake:'M2 13q2.5-3 5 0t5 0 5 0 5 0M2 18q2.5-3 5 0t5 0 5 0 5 0M5 9a7 7 0 0 1 14 0',
  ball:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM12 2v20M2 12h20M5 5q8 7 0 14M19 5q-8 7 0 14',
  dorm:'M3 21h18M5 21V3h11v18m0-12h4v12M9 7h3M9 11h3M9 15h3',
  plus:'M4 12h16M12 4v16',minus:'M4 12h16',map:'m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3V6Zm6-3v15m6 3V6',
  pin:'M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 0 1 16 0ZM15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
  sun:'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0ZM12 1v2m0 18v2M1 12h2m18 0h2M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2',
  dusk:'M3 17h18M6 21h12M6 14a6 6 0 1 1 12 0M12 2v2M4 6l1.5 1.5M20 6l-1.5 1.5M2 12h1m18 0h1',
  moon:'M21 14A9.5 9.5 0 0 1 10 3a9.5 9.5 0 1 0 11 11Z',
  expand:'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  focus:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 1v5m0 12v5M1 12h5m12 0h5M13 12a1 1 0 1 1-2 0 1 1 0 1 1 2 0Z',
  route:'M8 17a3 3 0 1 1-6 0 3 3 0 1 1 6 0Zm14-10a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM8 17h10a2.5 2.5 0 0 0 0-5H6a2.5 2.5 0 0 1 0-5h10',
};
export function icon(name) {
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  const line=document.createElementNS(svg.namespaceURI,'path');
  svg.setAttribute('viewBox','0 0 24 24');
  svg.setAttribute('class','ico');
  svg.setAttribute('aria-hidden','true');
  line.setAttribute('d',paths[name]);
  svg.append(line);
  return svg;
}
