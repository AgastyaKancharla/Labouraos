/**
 * The pictures of the app (version 1.3.1): small two-tone drawings in the approved style of the business Home
 * (navy outline, one or two brand colours, on a soft tile). 52 x 52, drawn with Path, Circle and Rect only.
 * Each shape is "P|d|paint", "C|cx,cy,r|paint" or "R|x,y,w,h,rx|paint"; paint is "fill,stroke,width" in the colour keys below.
 * Made from the plan's picture source. Do not change a drawing by hand without looking at it at 50 and at 38 px.
 */
import Svg, { Circle, Path, Rect } from 'react-native-svg';

const INK = { n: '#032B73', w: '#FFFFFF', b: '#1A8CFF', k: '#0055C0', y: '#FCCE00', o: '#FB6800', g: '#17A673', c: '#02D0F8', p: '#BFE0FF', s: '#7FA6DC', r: '#FE2901', '-': 'none' } as const;
/** The soft tile behind a picture. */
export const PIC_TILE = { B: '#E3EDFB', W: '#FFF0DE', G: '#DDF3E8', N: '#EDF1F8', R: '#FDE7E4' } as const;
export type PicTile = keyof typeof PIC_TILE;

const PICS = {
  find: { tile: null, shapes: ['C|22,22,12.5|w,n,2.6', 'P|M31.5 31.5l9 9|-,o,5', 'C|22,19,3.6|b,-,0', 'P|M15.5 28.5c.5-4 3-5.5 6.5-5.5s6 1.5 6.5 5.5z|b,-,0'] },
  calendar: { tile: 'W', shapes: ['R|13,15,26,24,4.5|w,n,2.2', 'P|M13 19.5a4.5 4.5 0 0 1 4.5-4.5h17a4.5 4.5 0 0 1 4.5 4.5V23H13z|o,n,2.2', 'P|M20 12v5M32 12v5|-,n,2.6', 'P|M21 31l3.5 3.5 6.5-7|-,n,2.6'] },
  team: { tile: 'G', shapes: ['C|33.5,21,4.6|w,n,2.2', 'P|M30 38h12.5c0-6.5-3.5-10-9-10z|w,n,2.2', 'C|21,19.5,5.6|w,n,2.2', 'P|M10.5 39c0-7.5 4.2-11.5 10.5-11.5S31.5 31.5 31.5 39z|g,n,2.2'] },
  talk: { tile: 'B', shapes: ['P|M14.5 29v-3a11.5 11.5 0 0 1 23 0v3|-,n,2.6', 'R|12,26.5,7,11,3.3|b,n,2.2', 'R|33,26.5,7,11,3.3|b,n,2.2', 'P|M37 37.5c0 3-3 4-8 4|-,n,2.4'] },
  person: { tile: 'B', shapes: ['C|26,19,6.5|w,n,2.2', 'P|M13 40c0-8 5.5-12.5 13-12.5S39 32 39 40z|b,n,2.2'] },
  help: { tile: 'B', shapes: ['P|M12 14a4 4 0 0 1 4-4h20a4 4 0 0 1 4 4v14a4 4 0 0 1-4 4H24l-7 6v-6h-1a4 4 0 0 1-4-4z|w,n,2.2', 'P|M22.5 18.5a3.8 3.8 0 1 1 5.6 3.3c-1.3.8-2.1 1.6-2.1 3.2|-,n,2.4', 'C|26,28.6,1.7|o,-,0'] },
  chat: { tile: 'B', shapes: ['P|M20 12h18a3.5 3.5 0 0 1 3.5 3.5v10a3.5 3.5 0 0 1-3.5 3.5h-1v5l-5.5-5H20z|b,n,2.2', 'P|M10.5 22a3.5 3.5 0 0 1 3.5-3.5h15a3.5 3.5 0 0 1 3.5 3.5v9a3.5 3.5 0 0 1-3.5 3.5H20l-5.5 5v-5H14a3.5 3.5 0 0 1-3.5-3.5z|w,n,2.2', 'C|17,26.5,1.5|n,-,0', 'C|21.5,26.5,1.5|n,-,0', 'C|26,26.5,1.5|n,-,0'] },
  rupee: { tile: 'B', shapes: ['C|26,26,13.5|y,n,2.2', 'P|M21 19.5h10M21 24h10M21 19.5h3.5a4.5 4.5 0 0 1 0 9H21l7.5 7|-,n,2.4'] },
  receipt: { tile: 'B', shapes: ['P|M15 10h22v31l-3.7-2.6-3.6 2.6-3.7-2.6-3.6 2.6-3.7-2.6L15 41z|w,n,2.2', 'P|M20 17h12M20 22h7|-,s,2.2', 'C|30.5,29.5,5|g,n,2', 'P|M28.2 29.6l1.7 1.7 3-3.3|-,w,1.8'] },
  alerts: { tile: 'B', shapes: ['P|M16 33V24a10 10 0 0 1 20 0v9l3 3.5H13z|y,n,2.2', 'P|M22.5 39.5a3.5 3.5 0 0 0 7 0|-,n,2.2', 'C|36.5,16,4.2|o,w,2'] },
  language: { tile: 'B', shapes: ['R|10,12,20,20,5|w,n,2.2', 'P|M15.5 27.5l4.5-11 4.5 11M17.3 24h5.4|-,n,2.2', 'R|23,22,19,19,5|b,n,2.2', 'P|M27.5 27.5h10M32.5 27.5v9M32.5 31.500c-3.5-1-4.5 3.5-1 3.5|-,w,2'] },
  privacy: { tile: 'B', shapes: ['P|M18.5 24v-5a7.5 7.5 0 0 1 15 0v5|-,n,2.6', 'R|14,24,24,17,4.5|b,n,2.2', 'C|26,31,2.6|w,-,0', 'P|M26 32v4|-,w,2.4'] },
  delete: { tile: 'R', shapes: ['P|M16 19h20l-1.6 19a3 3 0 0 1-3 2.7H20.6a3 3 0 0 1-3-2.7z|w,n,2.2', 'P|M13 19h26|-,n,2.6', 'P|M22 19v-3.5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2V19|-,n,2.2', 'P|M22.5 25v10M29.5 25v10|-,r,2.4'] },
  document: { tile: 'B', shapes: ['P|M16 10h14l8 8v22a2 2 0 0 1-2 2H16a2 2 0 0 1-2-2V12a2 2 0 0 1 2-2z|w,n,2.2', 'P|M30 10v8h8z|b,n,2.2', 'P|M19 25h14M19 30h14M19 35h8|-,s,2.2'] },
  place: { tile: 'W', shapes: ['P|M26 42s-11-10.2-11-19a11 11 0 0 1 22 0c0 8.8-11 19-11 19z|o,n,2.2', 'C|26,23,4.2|w,n,2'] },
  refer: { tile: 'G', shapes: ['C|20,20,5.5|w,n,2.2', 'P|M9.5 39c0-7 4.5-11 10.5-11s10.5 4 10.5 11z|g,n,2.2', 'C|37,19,7|y,n,2.2', 'P|M37 15.5v7M33.5 19h7|-,n,2.4'] },
  payouts: { tile: 'G', shapes: ['R|9,16,28,17,3|g,n,2.2', 'C|23,24.5,4|w,n,2', 'C|36,33,8|y,n,2.2', 'P|M33.3 30h5.400M33.3 33h5.400M33.3 30h1.700a1.5 1.5 0 0 1 0 3h-1.700l3.7 4|-,n,1.7'] },
  shield: { tile: 'G', shapes: ['P|M26 9.5l13 5v9.5c0 8.5-5.5 14.5-13 18-7.5-3.5-13-9.5-13-18V14.5z|g,n,2.2', 'P|M20 26l4.5 4.5 8-9|-,w,2.8'] },
  idcard: { tile: 'B', shapes: ['R|9,14,34,25,4.5|w,n,2.2', 'C|19.5,24,4|b,-,0', 'P|M13 34.500c.4-4 2.9-6 6.5-6s6.1 2 6.5 6z|b,-,0', 'P|M30 22h9M30 27.5h9M30 33h5|-,s,2.2'] },
  camera: { tile: 'B', shapes: ['P|M12 18h6l2.5-4h11l2.5 4h6a2 2 0 0 1 2 2v17a2 2 0 0 1-2 2H12a2 2 0 0 1-2-2V20a2 2 0 0 1 2-2z|b,n,2.2', 'C|26,28,6.5|w,n,2.2', 'C|26,28,2.5|y,-,0'] },
  clock: { tile: 'W', shapes: ['C|26,26,14|w,n,2.2', 'P|M26 12a14 14 0 0 1 14 14|-,o,3', 'P|M26 17.5V26l5.5 3.5|-,n,2.6'] },
  warning: { tile: 'W', shapes: ['P|M26 11.5L41 38.5a1.8 1.8 0 0 1-1.6 2.7H12.6A1.8 1.8 0 0 1 11 38.5z|y,n,2.2', 'P|M26 21v9|-,n,2.8', 'C|26,35,1.7|n,-,0'] },
  done: { tile: 'G', shapes: ['C|26,26,14|g,n,2.2', 'P|M19 26.5l5 5 9.5-10.5|-,w,3'] },
  work: { tile: 'B', shapes: ['R|10,19,32,21,4|b,n,2.2', 'P|M20 19v-3.5a2.5 2.5 0 0 1 2.5-2.5h7a2.5 2.5 0 0 1 2.5 2.5V19|-,n,2.2', 'P|M10 28h32|-,n,2', 'R|23,25.5,6,5,1.5|y,n,1.8'] },
  phone: { tile: 'B', shapes: ['P|M17 11h5l2.5 7-3.5 2.5a16 16 0 0 0 9.5 9.5L33 26.5l7 2.5v5a3 3 0 0 1-3 3C24 37 15 28 14 15a3 3 0 0 1 3-4z|b,n,2.2'] },
  mail: { tile: 'B', shapes: ['R|9,15,34,23,4|w,n,2.2', 'P|M10 17.5l16 12 16-12|-,n,2.2', 'C|39,15.5,4.5|o,w,2'] },
  pause: { tile: 'W', shapes: ['C|26,26,14|w,n,2.2', 'P|M22 20.5v11M30 20.5v11|-,o,3.4'] },
  gift: { tile: 'G', shapes: ['R|11,22,30,19,3|w,n,2.2', 'R|9,16,34,7,2.5|o,n,2.2', 'P|M26 16v25|-,n,2.2', 'P|M26 16c-2-6-9-6-8-1.5.6 2 4 1.5 8 1.5zM26 16c2-6 9-6 8-1.5-.6 2-4 1.5-8 1.5z|y,n,2'] },
  all: { tile: 'B', shapes: ['R|11,11,13,13,3.5|b,n,2.2', 'R|28,11,13,13,3.5|y,n,2.2', 'R|11,28,13,13,3.5|w,n,2.2', 'R|28,28,13,13,3.5|o,n,2.2'] },
  sign: { tile: 'B', shapes: ['P|M14 10h15l7 7v23a2 2 0 0 1-2 2H14a2 2 0 0 1-2-2V12a2 2 0 0 1 2-2z|w,n,2.2', 'P|M17 20h10M17 25h7|-,s,2.2', 'P|M16.5 36c2-3 3.5-3 4.5-1s2.5 2 4-1|-,n,2', 'P|M40 21L29 32.500l-1 4.5 4.5-1L43.5 24.500z|o,n,2'] },
  bank: { tile: 'B', shapes: ['R|12,21,28,14,0|w,-,0', 'P|M10 21l16-9 16 9z|y,n,2.2', 'P|M14.5 21v14M22 21v14M30 21v14M37.5 21v14|-,n,2.4', 'R|9,35,34,5.5,1.5|w,n,2.2'] },
  shop: { tile: 'B', shapes: ['R|13,23,26,18,0|w,n,2.2', 'P|M11 13h30l3 10H8z|w,n,2.2', 'P|M17.5 13h6l-.7 10h-6.5zM28.5 13h6l1.2 10h-6.500z|o,-,0', 'P|M8 23a4.5 4.5 0 0 0 9 0 4.5 4.5 0 0 0 9 0 4.5 4.5 0 0 0 9 0 4.5 4.5 0 0 0 9 0z|y,n,2', 'R|29,31,7,10,0|b,n,2', 'R|16,31,9,6,1|p,n,2'] },
  star: { tile: 'W', shapes: ['P|M26 10.5l4.7 9.6 10.6 1.5-7.7 7.4 1.8 10.5L26 34.5l-9.4 5 1.8-10.5-7.7-7.4 10.6-1.5z|y,n,2.2'] },
  box: { tile: 'W', shapes: ['P|M11 21l15-7 15 7v15l-15 7-15-7z|w,n,2.2', 'P|M11 21l15 7v15l-15-7z|y,n,2.2', 'P|M26 28l15-7|-,n,2.2', 'P|M18.5 17.500l15 7v5|-,o,2.6'] },
  cook: { tile: 'B', shapes: ['P|M16 27a7.5 7.5 0 1 1 2.7-14.4 8.5 8.5 0 0 1 14.6 0A7.5 7.5 0 1 1 36 27v5H16z|w,n,2.2', 'P|M16 32h20v5.5a2 2 0 0 1-2 2H18a2 2 0 0 1-2-2z|y,n,2.2', 'P|M22 23v5M30 23v5|-,n,2'] },
  kitchen: { tile: 'B', shapes: ['P|M14 25h24v9.5a5 5 0 0 1-5 5H19a5 5 0 0 1-5-5z|b,n,2.2', 'P|M14 29h-3.5M38 29h3.5|-,n,3', 'P|M12.5 25h27|-,n,2.4', 'P|M29 25l6-12.5|-,o,3.4', 'P|M19 20c-2.5-3 2.5-4.5 0-8M25 20c-2.5-3 2.5-4.5 0-8|-,s,2.2'] },
  waiter: { tile: 'B', shapes: ['P|M13.5 34a12.5 12.5 0 0 1 25 0z|w,n,2.2', 'P|M10 34.500h32|-,n,2.6', 'C|26,19,2.3|o,n,1.8', 'P|M13 40h26|-,y,3.4'] },
  cup: { tile: 'W', shapes: ['P|M14 21h20v9a8 8 0 0 1-8 8h-4a8 8 0 0 1-8-8z|w,n,2.2', 'P|M14 21h20v4H14z|o,n,2.2', 'P|M34 24h3a3.5 3.5 0 0 1 0 7h-3.3|-,n,2.2', 'P|M11 41.500h26|-,n,2.4', 'P|M20 16c-2-2.5 2-3.5 0-6.5M27 16c-2-2.5 2-3.5 0-6.5|-,s,2.2'] },
  bread: { tile: 'W', shapes: ['P|M12 24a6.5 6.5 0 0 1 6.5-6.5h15a6.5 6.5 0 0 1 3.5 12V37a2 2 0 0 1-2 2H17a2 2 0 0 1-2-2v-7.5a6.5 6.5 0 0 1-3-5.5z|y,n,2.2', 'P|M21 23v5M26 23v5M31 23v5|-,o,2.4'] },
  bucket: { tile: 'B', shapes: ['P|M12 24a10 10 0 0 1 20 0|-,n,2.2', 'P|M12 24h20l-2 14.5a2.5 2.5 0 0 1-2.5 2.2h-11a2.5 2.5 0 0 1-2.5-2.2z|b,n,2.2', 'P|M39.5 10v23|-,n,2.6', 'P|M35.5 32h8l1.5 9.500h-11z|y,n,2.2'] },
  spray: { tile: 'B', shapes: ['P|M18 25h13v14a2.5 2.5 0 0 1-2.5 2.5h-8a2.5 2.5 0 0 1-2.5-2.5z|b,n,2.2', 'P|M21 25v-5h7v5z|w,n,2.2', 'P|M19 13h13v7H19zM32 15.500h4|w,n,2.2', 'P|M40 12l3-1.5M40.5 16.500h3.500M40 21l3 1.5|-,o,2.2'] },
  plant: { tile: 'G', shapes: ['P|M26 31V19|-,n,2.2', 'P|M26 24c-8 1-11-3-11-8 7-1 11 2 11 8zM26 19.500c0-6 4-9 10.5-8.5.5 6-3.5 9-10.5 8.5z|g,n,2.2', 'P|M17 31h18l-2 10.500H19z|o,n,2.2'] },
  iron: { tile: 'B', shapes: ['P|M10 35c0-9 6-14 18-14h8a4 4 0 0 1 4 4v10z|b,n,2.2', 'P|M22 21v-3.500a3 3 0 0 1 3-3h13|-,n,2.2', 'C|33,28.5,1.7|w,-,0', 'P|M13 40.500h3M21 40.500h3M29 40.500h3M37 40.500h3|-,s,2.2'] },
  tools: { tile: 'B', shapes: ['P|M36 11.5l-5 5 1 4 4 1 5-5a8 8 0 0 1-9.5 10.5L17.3 41a3 3 0 0 1-4.3-4.3L27.2 22.5A8 8 0 0 1 36 11.5z|b,n,2.2', 'C|15.2,38.8,1.3|w,-,0', 'C|38,36,4.6|y,n,2.2'] },
  heart: { tile: 'W', shapes: ['P|M26 40s-14-8.5-14-18a7.5 7.5 0 0 1 14-4 7.5 7.5 0 0 1 14 4c0 9.5-14 18-14 18z|o,n,2.2', 'P|M26 21.5v8M22 25.5h8|-,w,2.6'] },
  home: { tile: 'B', shapes: ['P|M14 23.500v17h24v-17L26 13.500z|w,n,2.2', 'P|M10 25l16-13 16 13|-,n,2.8', 'R|22.5,30,7,10.5,0|b,n,2', 'P|M33 14.500v-3h3.500v6|y,n,1.8'] },
  bolt: { tile: 'B', shapes: ['P|M29 9L14 29h10l-2.5 14L37 22.5H26.5z|y,n,2.2'] },
  tap: { tile: 'B', shapes: ['P|M12 19h17a7 7 0 0 1 7 7v4h-7v-3.5H12z|b,n,2.2', 'P|M20 19v-5M15.5 13.5h9|-,n,2.6', 'P|M32.5 34.5c-1.8 2.5-2.5 3.8-2.5 5a2.5 2.5 0 0 0 5 0c0-1.2-.7-2.5-2.5-5z|c,n,1.8'] },
  hammer: { tile: 'W', shapes: ['P|M23.5 19v21a2.5 2.5 0 0 0 5 0V19z|y,n,2.2', 'P|M14 11h18c4 0 7 3 7 8h-7v-1.500H14z|b,n,2.2'] },
  roller: { tile: 'B', shapes: ['R|12,11,24,10,3|o,n,2.2', 'P|M36 16h4v8H26v5|-,n,2.2', 'R|23.5,29,5,13,2|y,n,2.2'] },
  bricks: { tile: 'W', shapes: ['R|10,30,15,9,1.5|o,n,2', 'R|27,30,15,9,1.5|o,n,2', 'R|18.5,19,15,9,1.5|y,n,2', 'P|M8 41.5h36|-,n,2.4'] },
  helmet: { tile: 'B', shapes: ['P|M12 33a14 14 0 0 1 28 0z|y,n,2.2', 'P|M22.5 19.500a3.5 3.5 0 0 1 7 0v7h-7z|y,n,2', 'P|M9 33h34v3.5a1.5 1.5 0 0 1-1.5 1.5h-31A1.5 1.5 0 0 1 9 36.5z|o,n,2.2'] },
  car: { tile: 'B', shapes: ['P|M11 31l2.5-8.5a4 4 0 0 1 3.8-2.8h17.4a4 4 0 0 1 3.8 2.8L41 31v6H11z|b,n,2.2', 'P|M16.5 27l1.3-4h16.4l1.3 4z|w,n,1.8', 'C|18,37,3.6|w,n,2.2', 'C|34,37,3.6|w,n,2.2'] },
  scooter: { tile: 'W', shapes: ['R|9,19,13,10,2|o,n,2.2', 'P|M16 37h13l5-14h4M31 18.500h5|-,n,2.6', 'P|M19 30.500h9|-,n,3.2', 'C|16,37,4.5|w,n,2.2', 'C|38,37,4.5|w,n,2.2'] },
  truck: { tile: 'B', shapes: ['R|8,17,21,17,2|b,n,2.2', 'P|M29 22h8l6 7v5H29z|y,n,2.2', 'C|16,36,4|w,n,2.2', 'C|36,36,4|w,n,2.2'] },
  ambulance: { tile: 'B', shapes: ['R|8,17,23,17,2|w,n,2.2', 'P|M31 22h6.5l5.5 7v5H31z|w,n,2.2', 'P|M19.5 20.5v9M15 25h9|-,b,3.2', 'C|16,36,4|w,n,2.2', 'C|36,36,4|w,n,2.2', 'R|32,14.5,5,4,1.5|o,n,1.6'] },
  guard: { tile: 'B', shapes: ['P|M26 9.5l13 5v9.5c0 8.5-5.5 14.5-13 18-7.5-3.5-13-9.5-13-18V14.5z|b,n,2.2', 'P|M26 17.500l2.3 4.7 5.2.7-3.8 3.6.9 5.1L26 29.200l-4.6 2.4.9-5.1-3.8-3.6 5.2-.700z|y,n,1.6'] },
  reception: { tile: 'W', shapes: ['P|M14 33a12 12 0 0 1 24 0z|y,n,2.2', 'P|M11 37h30|-,n,3', 'P|M26 21v-3M22.5 17.5h7|-,n,2.4', 'P|M41 19.500l2.5-2M42.5 25h3|-,o,2.2'] },
  computer: { tile: 'B', shapes: ['R|10,12,32,21,3|w,n,2.2', 'R|13.5,15.5,25,14,1|b,-,0', 'P|M20 41h12M26 33v8|-,n,2.4'] },
  calculator: { tile: 'W', shapes: ['R|14,9,24,34,4|w,n,2.2', 'R|18,13.5,16,7,1.5|b,n,1.8', 'C|20,26.5,1.9|n,-,0', 'C|26,26.5,1.9|n,-,0', 'C|32,26.5,1.9|o,-,0', 'C|20,32,1.9|n,-,0', 'C|26,32,1.9|n,-,0', 'C|32,32,1.9|o,-,0', 'C|20,37.5,1.9|n,-,0', 'C|26,37.5,1.9|n,-,0', 'C|32,37.5,1.9|o,-,0'] },
  ac: { tile: 'B', shapes: ['R|9,13,34,15,4|w,n,2.2', 'P|M14 23h24|-,n,2', 'C|37,18,1.6|g,-,0', 'P|M17 33c0 3-2 3-2 6M26 33c0 3-2 3-2 6M35 33c0 3-2 3-2 6|-,b,2.4'] },
  cctv: { tile: 'B', shapes: ['P|M22 26v9h-9M13 31v8|-,n,2.4', 'R|10,15,24,11,3|w,n,2.2', 'P|M34 17.5l7-2v11l-7-2z|b,n,2.2', 'C|16,20.5,2|o,-,0'] },
  scissors: { tile: 'W', shapes: ['P|M20 32.5L35 10M32 32.5L17 10|-,n,2.6', 'C|17,36,5|y,n,2.2', 'C|35,36,5|y,n,2.2', 'C|26,23.5,1.6|o,-,0'] },
  lotus: { tile: 'G', shapes: ['P|M12 22c7 0 12 4 14 12-8 1-13-4-14-12zM40 22c-7 0-12 4-14 12 8 1 13-4 14-12z|y,n,2', 'P|M26 13c5 5 5 14 0 21-5-7-5-16 0-21z|o,n,2', 'P|M14 40h24|-,n,2.4'] },
  dumbbell: { tile: 'B', shapes: ['P|M17 26h18|-,n,3', 'R|10,18,7,16,2.5|b,n,2.2', 'R|35,18,7,16,2.5|b,n,2.2', 'R|6.5,22,3.5,8,1.5|y,n,1.8', 'R|42,22,3.5,8,1.5|y,n,1.8'] },
  medical: { tile: 'B', shapes: ['R|11,11,30,30,8|w,n,2.2', 'P|M26 18.5v15M18.5 26h15|-,b,5'] },
  lab: { tile: 'B', shapes: ['P|M23.5 10v10L14 37a3 3 0 0 0 2.7 4.5h18.6A3 3 0 0 0 38 37L28.5 20V10z|w,-,0', 'P|M18.3 30h15.4l3.9 7.100a2.6 2.6 0 0 1-2.3 3.900H16.700a2.6 2.6 0 0 1-2.3-3.900z|b,-,0', 'P|M22 10h8M23.5 10v10L14 37a3 3 0 0 0 2.7 4.5h18.6A3 3 0 0 0 38 37L28.5 20V10|-,n,2.2', 'C|24,35.5,1.4|w,-,0', 'C|29,33,1|w,-,0'] },
  pill: { tile: 'W', shapes: ['P|M17 19h9v14h-9a7 7 0 0 1 0-14z|o,n,2.2', 'P|M26 19h9a7 7 0 0 1 0 14h-9z|w,n,2.2', 'P|M29.5 22.500h4.5|-,s,2'] },
  tooth: { tile: 'B', shapes: ['P|M17 13c3-2.5 6 .5 9 .5s6-3 9-.5c4 3.5 2.5 10-.5 14-1.5 6-1.5 13.5-4 13.5s-2-8-4.5-8-2 8-4.5 8-2.5-7.5-4-13.5c-3-4-4.5-10.5-.5-14z|w,n,2.2', 'P|M40 8v5M37.5 10.5h5|-,o,2'] },
  bag: { tile: 'B', shapes: ['P|M14 20h24l2 19a2.5 2.5 0 0 1-2.5 2.8H14.5A2.5 2.5 0 0 1 12 39z|o,n,2.2', 'P|M20 24.500v-7a6 6 0 0 1 12 0v7|-,n,2.4'] },
  gear: { tile: 'B', shapes: ['P|M26 10.500v5M26 36.500v5M10.5 26h5M36.5 26h5M15 15l3.5 3.5M33.5 33.500l3.5 3.5M15 37l3.5-3.5M33.5 18.500l3.5-3.5|-,n,3.6', 'C|26,26,9.5|b,n,2.2', 'C|26,26,3.5|w,n,2'] },
  thread: { tile: 'W', shapes: ['R|18,15,16,22,0|o,n,2.2', 'P|M18 21h16M18 26h16M18 31h16|-,n,1.6', 'R|15,10,22,6,2|y,n,2.2', 'R|15,36,22,6,2|y,n,2.2', 'P|M41.5 13v24|-,n,2'] },
  restaurant: { tile: 'W', shapes: ['C|26,27,11|w,n,2.2', 'C|26,27,5.5|y,n,1.8', 'P|M8.5 12v7a2.5 2.5 0 0 0 5 0v-7M11 12v29|-,n,2.2', 'P|M43 41V12c-3.5 3-4.5 9-3 15h3|-,n,2.2'] },
  hotel: { tile: 'B', shapes: ['P|M22 23h16a5 5 0 0 1 5 5v3H22z|b,n,2.2', 'C|15.5,25.5,3.5|y,n,2', 'P|M9 15v24M9 31h34M43 31v8|-,n,2.6'] },
  cart: { tile: 'W', shapes: ['P|M16.2 19h20.3L33 31H18.8z|o,n,2.2', 'P|M9 13h5l4.8 18|-,n,2.4', 'C|21,38,2.8|w,n,2.2', 'C|33,38,2.8|w,n,2.2'] },
  shirt: { tile: 'B', shapes: ['P|M19 11l-9 6 4 7 4-2.5V41h16V21.5l4 2.5 4-7-9-6c-1 3-3.5 4.5-7 4.5S20 14 19 11z|b,n,2.2'] },
  mobile: { tile: 'B', shapes: ['R|16,9,20,34,4.5|w,n,2.2', 'R|19.5,14,13,20,1|b,-,0', 'C|26,38.5,1.5|n,-,0'] },
  gem: { tile: 'B', shapes: ['P|M17 13h18l7 9-16 20L10 22z|y,n,2.2', 'P|M10 22h32M20 22l6 20 6-20M17 13l3 9M35 13l-3 9M26 13v9|-,n,1.6'] },
  school: { tile: 'B', shapes: ['P|M15 24.5v8.5c3.5 3.5 18.5 3.5 22 0v-8.5z|w,n,2.2', 'P|M8 21l18-8 18 8-18 8z|b,n,2.2', 'P|M41 22.5V33|-,o,2.6', 'C|41,34.5,1.8|o,-,0'] },
  book: { tile: 'W', shapes: ['P|M26 15c-4-3-9-3.5-14-2.5v24c5-1 10-.5 14 2.5 4-3 9-3.5 14-2.5v-24c-5-1-10-.5-14 2.5z|w,n,2.2', 'P|M26 15v24|-,n,2', 'P|M16 19.5c2.5-.3 4.5 0 6.5 1M16 25c2.5-.3 4.5 0 6.5 1|-,s,1.8', 'P|M32.5 13.500v9l2.5-2 2.5 2v-9.800z|o,n,1.6'] },
  hospital: { tile: 'B', shapes: ['R|12,13,28,28,3|w,n,2.2', 'P|M26 17.500v10M21 22.500h10|-,b,4', 'R|22.5,32,7,9,0|b,n,2'] },
  office: { tile: 'B', shapes: ['R|14,9,24,32,2.5|w,n,2.2', 'R|18.5,14,5,5,1|b,-,0', 'R|28.5,14,5,5,1|b,-,0', 'R|18.5,22.5,5,5,1|b,-,0', 'R|28.5,22.5,5,5,1|y,-,0', 'R|23,32,6,9,0|o,n,1.8', 'P|M9 41h34|-,n,2.4'] },
  factory: { tile: 'W', shapes: ['P|M9 41V24l9 5v-5l9 5V12h8v29z|w,n,2.2', 'R|27,12,8,5,0|o,n,2.2', 'R|13,33,5,4,0.5|b,-,0', 'R|21,33,5,4,0.5|b,-,0', 'P|M38 9c2-2 4 1 6-1|-,s,2.2', 'P|M35 41h8V30h-8|w,n,2.2'] },
  sun: { tile: 'W', shapes: ['P|M26 9.5v5M26 37.5v5M9.5 26h5M37.5 26h5M14.3 14.3l3.6 3.6M34.1 34.1l3.6 3.6M14.3 37.7l3.6-3.6M34.1 17.9l3.6-3.6|-,n,2.6', 'C|26,26,8|y,n,2.2'] },
  moon: { tile: 'B', shapes: ['P|M27 11a15 15 0 1 0 13.500 23.500A12.500 12.500 0 0 1 27 11z|y,n,2.2', 'P|M37 12l1.600 3.900 3.900 1.600-3.900 1.600L37 23l-1.600-3.900-3.900-1.600 3.900-1.600z|y,n,1.6'] },
  rotate: { tile: 'B', shapes: ['P|M26 18.5a7.500 7.500 0 0 0 0 15z|y,-,0', 'P|M26 18.5a7.500 7.500 0 0 1 0 15z|b,-,0', 'C|26,26,7.5|-,n,2', 'P|M12.500 23a14 14 0 0 1 24.500-6M39.500 29a14 14 0 0 1-24.500 6|-,n,2.4', 'P|M37.500 10.500V17.500h-7M14.500 41.500V34.500h7|-,n,2.4'] },
  anytime: { tile: 'G', shapes: ['C|24,24,13.5|w,n,2.2', 'P|M24 16.500V24l5 3|-,n,2.6', 'C|36,36,8.5|g,n,2', 'P|M32 36l2.800 2.800 5-5.200|-,w,2.4'] },
  whatsapp: { tile: 'G', shapes: ['P|M26.500 10a15.500 15.500 0 1 1-7.800 28.900L10 41.500l2.800-8.400A15.500 15.500 0 0 1 26.500 10z|g,n,2.2', 'P|M21 17.500h3l2.200 5-2.400 2.200a12.500 12.500 0 0 0 5.800 5.800l2.200-2.400 5 2.200v3a2.300 2.300 0 0 1-2.500 2.200C25.500 35 19 28.500 18.800 20a2.300 2.300 0 0 1 2.200-2.500z|w,-,0'] },
  parttime: { tile: 'W', shapes: ['C|26,26,14|w,-,0', 'P|M26 12a14 14 0 0 1 0 28z|y,-,0', 'C|26,26,14|-,n,2.2', 'P|M26 17.500V26l-6 3.500|-,n,2.6'] },
} as const satisfies Record<string, { tile: PicTile | null; shapes: readonly string[] }>;

export type PicName = keyof typeof PICS;
export const PIC_NAMES = Object.keys(PICS) as PicName[];

function shape(code: string, i: number) {
  const [kind = '', geometry = '', paint = ''] = code.split('|');
  const [fill = '-', stroke = '-', width = '0'] = paint.split(',');
  const look = { fill: INK[fill as keyof typeof INK], stroke: INK[stroke as keyof typeof INK], strokeWidth: Number(width), strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  if (kind === 'P') return <Path key={i} d={geometry} {...look} />;
  const n = geometry.split(',').map(Number);
  if (kind === 'C') return <Circle key={i} cx={n[0]} cy={n[1]} r={n[2]} {...look} />;
  return <Rect key={i} x={n[0]} y={n[1]} width={n[2]} height={n[3]} rx={n[4]} {...look} />;
}

interface PicProps {
  name: PicName;
  /** 50 in a card row, 44 in a card head, 38 in a list row, 40 without a tile on a tinted card, 64 in an empty state. */
  size?: number;
  /** Another tile colour, or false for no tile (on a tinted card). Left out: the picture's own tile ('find' has none: give it 'B' on a white card). */
  tile?: PicTile | false;
  /** Over or closed: a grey tile and a paler drawing. */
  quiet?: boolean;
}

/** One picture. It says nothing to a screen reader: the words next to it do. */
export function Pic({ name, size = 50, tile, quiet = false }: PicProps) {
  const pic = PICS[name];
  const back = quiet ? 'N' : tile === undefined ? pic.tile : tile;
  return (
    <Svg width={size} height={size} viewBox="0 0 52 52" opacity={quiet ? 0.62 : 1} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {back ? <Rect width={52} height={52} rx={15} fill={PIC_TILE[back]} /> : null}
      {pic.shapes.map(shape)}
    </Svg>
  );
}

/** The shop front on a business ID card while there is no photo of the shop (86 x 86, as approved). */
export function ShopFront({ size = 86 }: { size?: number }) {
  const line = { stroke: INK.n, strokeLinejoin: 'round' as const };
  return (
    <Svg width={size} height={size} viewBox="0 0 86 86" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Rect width={86} height={86} fill="#CFE4FF" />
      <Rect y={66} width={86} height={20} fill="#9CC3F5" />
      <Rect x={15} y={34} width={56} height={36} fill="#FFFFFF" strokeWidth={2.4} {...line} />
      <Path d="M13 20h60l5 14H8z" fill="#FFFFFF" strokeWidth={2.4} {...line} />
      <Path d="M25 20h12l-1 14H22zM49 20h12l3 14H50z" fill="#FB6800" />
      <Path d="M8 34a7 7 0 0 0 14 0 7 7 0 0 0 14 0 7 7 0 0 0 14 0 7 7 0 0 0 14 0 7 7 0 0 0 14 0z" fill="#FCCE00" strokeWidth={2.2} {...line} />
      <Rect x={22} y={49} width={20} height={13} rx={1.5} fill="#BFE0FF" strokeWidth={2.2} {...line} />
      <Path d="M50 70V49h13v21z" fill="#1A8CFF" strokeWidth={2.2} {...line} />
    </Svg>
  );
}

/** The head and shoulders that stand for a person's photo, in the pictures' own style (24 x 27, bottom-aligned by the caller). */
export function PersonFigure({ width, height }: { width: number; height: number }) {
  return (
    <Svg width={width} height={height} viewBox="0 0 24 27" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Circle cx={12} cy={9.2} r={4.7} fill="#FFFFFF" stroke={INK.n} strokeWidth={1.3} />
      <Path d="M2.6 27.6c.7-6.3 4.4-9.4 9.4-9.400s8.7 3.1 9.4 9.400z" fill="#1A8CFF" stroke={INK.n} strokeWidth={1.3} strokeLinejoin="round" />
    </Svg>
  );
}

/** The round blue plus of "Add another vacancy" (52 x 40, as approved). */
export function AddMark() {
  return (
    <Svg width={52} height={40} viewBox="0 0 52 40" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Circle cx={26} cy={20} r={17} fill="#0055C0" />
      <Path d="M26 12.5v15M18.5 20h15" stroke="#FFFFFF" strokeWidth={3} strokeLinecap="round" />
    </Svg>
  );
}

/** The picture of each kind of work, by the server's own name of the work (src/modules/trade/trade-catalogue.ts, all 75, plus the older names "Cleaner" and "Sales staff"). */
export const WORK_PIC: Readonly<Record<string, PicName>> = {
  'Cook': 'cook',
  'Kitchen helper': 'kitchen',
  'Waiter': 'waiter',
  'Barista': 'cup',
  'Bakery / pastry chef': 'bread',
  'Head chef': 'cook',
  'Restaurant captain': 'waiter',
  'Housekeeping': 'bucket',
  'Cleaner': 'bucket',
  'Housekeeping supervisor': 'bucket',
  'Office boy / peon': 'cup',
  'Car washer': 'spray',
  'Gardener': 'plant',
  'Pest control technician': 'spray',
  'Laundry / ironing': 'iron',
  'Facility maintenance technician': 'tools',
  'Caretaker / nanny': 'heart',
  'House maid': 'home',
  'Home cook': 'kitchen',
  'Patient care attendant': 'heart',
  'Electrician': 'bolt',
  'Plumber': 'tap',
  'Carpenter': 'hammer',
  'Painter': 'roller',
  'Mason': 'bricks',
  'Tile layer': 'bricks',
  'Construction helper': 'helmet',
  'False ceiling / POP worker': 'helmet',
  'Aluminium / glass fitter': 'tools',
  'Driver': 'car',
  'Delivery rider': 'scooter',
  'Heavy vehicle driver': 'truck',
  'Goods auto / tempo driver': 'truck',
  'Ambulance driver': 'ambulance',
  'Security guard': 'guard',
  'Telecaller': 'talk',
  'Customer support': 'talk',
  'Field sales executive': 'work',
  'Bank / insurance sales officer': 'bank',
  'Receptionist / front office': 'reception',
  'Back office / data entry': 'computer',
  'Accountant': 'calculator',
  'Hospital billing / insurance (TPA)': 'calculator',
  'AC technician': 'ac',
  'Two-wheeler mechanic': 'tools',
  'Car mechanic': 'tools',
  'RO / appliance technician': 'tools',
  'CCTV / broadband technician': 'cctv',
  'Beautician': 'scissors',
  'Hair stylist / barber': 'scissors',
  'Spa therapist': 'lotus',
  'Gym trainer': 'dumbbell',
  'Nurse': 'medical',
  'Ward boy / aaya (GDA)': 'medical',
  'Nursing assistant / ANM': 'medical',
  'Lab technician': 'lab',
  'Phlebotomist (blood collection)': 'lab',
  'X-ray / scan technician': 'lab',
  'OT technician': 'medical',
  'Dialysis technician': 'medical',
  'Pharmacist': 'pill',
  'Pharmacy helper': 'pill',
  'Physiotherapist': 'medical',
  'EMT / paramedic': 'ambulance',
  'Dental assistant': 'tooth',
  'Retail staff': 'bag',
  'Sales staff': 'bag',
  'Cashier / billing': 'calculator',
  'Store helper': 'box',
  'Store manager': 'bag',
  'Helper / loader': 'box',
  'Warehouse packer': 'box',
  'Machine operator': 'gear',
  'Welder': 'gear',
  'Tailor': 'thread',
  'Store keeper': 'box',
  'Forklift operator': 'truck',
};

/** A work the list does not know (typed by a business, or added by the office later): by a word in its name, else the bag. */
const WORK_WORDS: readonly [RegExp, PicName][] = [
  [/cook|chef/i, 'cook'], [/kitchen|dish/i, 'kitchen'], [/wait|steward|captain|serv/i, 'waiter'], [/tea|coffee|barista|juice/i, 'cup'], [/bak|pastry|sweet/i, 'bread'],
  [/clean|housekeep|sweep|mop/i, 'bucket'], [/garden|farm|plant/i, 'plant'], [/laundry|iron|wash/i, 'iron'], [/maid|house help/i, 'home'], [/care|nanny|baby|elder|attendant/i, 'heart'],
  [/electric/i, 'bolt'], [/plumb/i, 'tap'], [/carpent|wood/i, 'hammer'], [/paint/i, 'roller'], [/mason|tile|brick/i, 'bricks'], [/construct|site|helper/i, 'helmet'],
  [/ambulance|paramedic|emt/i, 'ambulance'], [/deliver|rider|courier/i, 'scooter'], [/truck|lorry|tempo|heavy|forklift/i, 'truck'], [/driv|cab|auto/i, 'car'],
  [/secur|guard|watch/i, 'guard'], [/tele|call|support|bpo/i, 'talk'], [/recept|front/i, 'reception'], [/data|computer|office|typist/i, 'computer'], [/account|cash|bill/i, 'calculator'],
  [/cctv|camera/i, 'cctv'], [/\bac\b|air con/i, 'ac'], [/mechanic|technician|repair|fitter|weld/i, 'tools'], [/beaut|hair|barber|salon/i, 'scissors'], [/spa|massage/i, 'lotus'], [/gym|fitness/i, 'dumbbell'],
  [/dent/i, 'tooth'], [/pharma/i, 'pill'], [/lab|x-ray|scan|blood/i, 'lab'], [/nurs|ward|hospital|physio|clinic/i, 'medical'],
  [/tailor|stitch|sew/i, 'thread'], [/machine|operator|factory/i, 'gear'], [/pack|load|store|warehouse|godown/i, 'box'], [/sales|retail|shop/i, 'bag'],
];

export function workPic(trade: string | null | undefined): PicName {
  const name = (trade ?? '').trim();
  return WORK_PIC[name] ?? WORK_WORDS.find(([words]) => words.test(name))?.[1] ?? 'work';
}

/** The picture of each kind of business, by the server's value of the kind (businessKinds.ts, all of them). */
export const KIND_PIC: Readonly<Record<string, PicName>> = {
  restaurant: 'restaurant',
  hotel_lodge: 'hotel',
  dhaba: 'restaurant',
  bakery: 'bread',
  sweet_shop: 'bread',
  tea_coffee_stall: 'cup',
  juice_ice_cream_shop: 'cup',
  fast_food_street_food: 'restaurant',
  catering: 'waiter',
  cloud_kitchen: 'kitchen',
  canteen_mess: 'restaurant',
  bar_pub: 'cup',
  food_court: 'restaurant',
  supermarket: 'cart',
  grocery_kirana: 'cart',
  clothing_textiles: 'shirt',
  footwear: 'bag',
  electronics_mobile_shop: 'mobile',
  hardware_paints_sanitary: 'roller',
  furniture: 'hammer',
  jewellery: 'gem',
  stationery_books: 'book',
  fruits_vegetables: 'cart',
  meat_fish_chicken: 'shop',
  liquor_shop: 'shop',
  auto_parts: 'gear',
  gift_general_store: 'gift',
  salon: 'scissors',
  spa_massage: 'lotus',
  laundry_dry_cleaning: 'iron',
  tailoring_boutique: 'thread',
  repair_shop: 'tools',
  auto_garage: 'tools',
  car_bike_wash: 'spray',
  petrol_pump: 'car',
  courier_logistics: 'truck',
  printing_xerox: 'document',
  gym_fitness: 'dumbbell',
  event_management: 'gift',
  travel_agency: 'car',
  packers_movers: 'box',
  hospital: 'hospital',
  nursing_home: 'hospital',
  maternity_child_hospital: 'hospital',
  eye_hospital: 'hospital',
  clinic: 'medical',
  dental_clinic: 'tooth',
  skin_hair_clinic: 'medical',
  diagnostic_lab: 'lab',
  pharmacy: 'pill',
  home_healthcare: 'heart',
  old_age_home: 'heart',
  dialysis_centre: 'medical',
  physiotherapy_rehab: 'medical',
  ivf_fertility: 'medical',
  deaddiction_rehab: 'medical',
  ayush_centre: 'lotus',
  ambulance_service: 'ambulance',
  veterinary_clinic: 'medical',
  school: 'school',
  college: 'school',
  coaching_tuition: 'book',
  hostel_pg: 'hotel',
  apartment_society: 'office',
  household: 'home',
  villa_gated_community: 'home',
  office: 'office',
  it_company: 'computer',
  coworking_space: 'computer',
  bank_finance: 'bank',
  real_estate: 'office',
  factory: 'factory',
  warehouse: 'box',
  construction: 'helmet',
  packaging_unit: 'box',
  security_agency: 'guard',
  housekeeping_facility: 'bucket',
  cleaning_services: 'bucket',
  farm: 'plant',
  plant_nursery: 'plant',
  dairy: 'cup',
  restaurant_hotel: 'restaurant',
  retail_shop: 'shop',
  retail: 'shop',
  hospital_clinic: 'hospital',
};

export function kindPic(kind: string | null | undefined): PicName {
  return KIND_PIC[kind ?? ''] ?? 'shop';
}

/** The picture of each shift and kind of job, by the server's value. */
export const CHOICE_PIC: Readonly<Record<string, PicName>> = {
  day: 'sun', night: 'moon', rotational: 'rotate', any: 'anytime',
  full_time: 'work', part_time: 'parttime', live_in: 'home',
};
