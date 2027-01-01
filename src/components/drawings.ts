import type { Vehicle } from '@/lib/types';

/** Riders on the map, seen from above and facing up. The white edge keeps them clear of the road. */
export const VEHICLES_FROM_ABOVE: Record<Vehicle, string> = {
  motorbike: '<ellipse cx="30" cy="32" rx="15" ry="25" fill="#141416" opacity=".14"/><path d="M27 6Q30 3 33 6V16H27ZM27 44H33V53Q30 56 27 53Z" fill="#141416" stroke="#fff" stroke-width="3" paint-order="stroke"/><path d="M17 17Q30 11 43 17" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round"/><path d="M17 17Q30 11 43 17" fill="none" stroke="#141416" stroke-width="3.5" stroke-linecap="round"/><path d="M25 13Q30 10 35 13L37 34H23Z" fill="#FF5A1F" stroke="#fff" stroke-width="2"/><path d="M20 28Q30 20 40 28L38 36H22Z" fill="#3A3B41"/><circle cx="30" cy="27" r="7.5" fill="#FFFFFF" stroke="#141416" stroke-width="2"/><path d="M24.5 24Q30 18.5 35.5 24" fill="none" stroke="#141416" stroke-width="3" stroke-linecap="round"/><rect x="20" y="36" width="20" height="15" rx="3.5" fill="#FF5A1F" stroke="#fff" stroke-width="2"/><path d="M20 43.5H40" stroke="#C93F0C" stroke-width="2"/>',
  car: '<rect x="15" y="7" width="30" height="49" rx="12" fill="#141416" opacity=".14"/><path d="M12 24H17M43 24H48" stroke="#141416" stroke-width="4" stroke-linecap="round"/><rect x="16" y="4" width="28" height="50" rx="11" fill="#FF5A1F" stroke="#fff" stroke-width="2.5"/><path d="M20 21Q30 14 40 21L37.500 28H22.500Z" fill="#141416"/><path d="M22.500 41H37.500L39.500 47Q30 50 20.500 47Z" fill="#141416"/><path d="M22.500 29.500H37.500V39.500H22.500Z" fill="#FF7A47"/><path d="M20 9.500L24 7.500M40 9.500L36 7.500" stroke="#FFEDE5" stroke-width="2.500" stroke-linecap="round"/>',
  bicycle: '<ellipse cx="30" cy="32" rx="12" ry="24" fill="#141416" opacity=".14"/><path d="M30 6V18M30 40V54" stroke="#fff" stroke-width="7" stroke-linecap="round"/><path d="M30 6V54" stroke="#141416" stroke-width="3.500" stroke-linecap="round"/><path d="M19 18Q30 13 41 18" fill="none" stroke="#fff" stroke-width="6.500" stroke-linecap="round"/><path d="M19 18Q30 13 41 18" fill="none" stroke="#141416" stroke-width="3" stroke-linecap="round"/><path d="M20 30Q30 21 40 30L37 39H23Z" fill="#FF5A1F" stroke="#fff" stroke-width="2"/><circle cx="30" cy="28" r="7" fill="#FFFFFF" stroke="#141416" stroke-width="2"/>',
  foot: '<path d="M30 3L40 17H20Z" fill="#FF5A1F" stroke="#fff" stroke-width="2" stroke-linejoin="round"/><circle cx="30" cy="31" r="17" fill="#FF5A1F" stroke="#fff" stroke-width="3"/><circle cx="30" cy="31" r="7" fill="#141416"/>',
};

// Generated from the Modern white design source. Order matches clothing_categories ids 1 to 10.
export const CLOTHES = [
  "<path d=\"M20 8L31 4Q40 13 49 4L60 8L77 25L65 37L59 31V75H21V31L15 37L3 25Z\" fill=\"#FF5A1F\"/><path d=\"M49 12L60 8L77 25L65 37L59 31V75H49Z\" fill=\"#E0440C\"/>",
  "<path d=\"M24 20Q26 4 40 4Q54 4 56 20L66 26L76 66L64 69L59 48V76H21V48L16 69L4 66L14 26Z\" fill=\"#3A3B41\"/><path d=\"M30 20Q31 11 40 11Q49 11 50 20Q46 28 40 28Q34 28 30 20Z\" fill=\"#222328\"/><path d=\"M35 29V40M45 29V40\" fill=\"none\" stroke=\"#fff\" stroke-width=\"3\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"M28 66L32 54H48L52 66\" fill=\"none\" stroke=\"#fff\" stroke-width=\"3\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
  "<path d=\"M19 4H61L68 76H47L40 30L33 76H12Z\" fill=\"#3A3B41\"/><path d=\"M46 4H61L68 76H47L42 40Z\" fill=\"#222328\"/><path d=\"M20 14H60\" fill=\"none\" stroke=\"#fff\" stroke-width=\"2.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
  "<path d=\"M26 4H50V44L68 58Q76 66 68 73Q64 76 58 76H46Q40 76 36 72L28 63Q26 60 26 56Z\" fill=\"#C3C5CC\"/><path d=\"M26 4H50V16H26Z\" fill=\"#FF5A1F\"/><path d=\"M68 58Q76 66 68 73Q64 76 58 76H52Q52 62 62 54Z\" fill=\"#A9ABB4\"/>",
  "<path d=\"M22 4H58L63 66H46L40 30L34 66H17Z\" fill=\"#FF5A1F\"/><path d=\"M17 66H34V76H17ZM46 66H63V76H46Z\" fill=\"#3A3B41\"/><path d=\"M22 4H58L59 13H21Z\" fill=\"#3A3B41\"/><path d=\"M27 22L24 58M53 22L56 58\" fill=\"none\" stroke=\"#fff\" stroke-width=\"3\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
  "<path d=\"M16 6H64V74H16Z\" fill=\"#C3C5CC\"/><path d=\"M46 6H64V74H46Z\" fill=\"#A9ABB4\"/><path d=\"M16 52H64V60H16Z\" fill=\"#FF5A1F\"/>",
  "<path d=\"M12 22Q8 12 18 14Q40 18 62 14Q72 12 68 22Q64 34 68 46Q72 56 62 54Q40 50 18 54Q8 56 12 46Q16 34 12 22Z\" fill=\"#C3C5CC\"/><path d=\"M8 60H72V74H8Z\" fill=\"#3A3B41\"/><path d=\"M22 24Q40 28 58 24\" fill=\"none\" stroke=\"#fff\" stroke-width=\"3\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
  "<path d=\"M16 10H64Q72 10 72 18V62Q72 70 64 70H16Q8 70 8 62V18Q8 10 16 10Z\" fill=\"#3A3B41\"/><path d=\"M29 10V70M51 10V70M8 30H72M8 50H72\" fill=\"none\" stroke=\"#A9ABB4\" stroke-width=\"3\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
  "<path d=\"M8 34Q20 38 26 26Q36 36 40 42Q44 36 54 26Q60 38 72 34L70 54Q56 66 40 56Q24 66 10 54Z\" fill=\"#FF5A1F\"/><path d=\"M10 34L20 8M70 34L60 8\" fill=\"none\" stroke=\"#3A3B41\" stroke-width=\"4\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
  "<path d=\"M24 6L40 14L56 6L68 14L77 64L65 67L60 44V76H20V44L15 67L3 64L12 14Z\" fill=\"#A9ABB4\"/><path d=\"M40 14L56 6L68 14L77 64L65 67L60 44V76H40Z\" fill=\"#8E9099\"/><path d=\"M40 16V76\" fill=\"none\" stroke=\"#3A3B41\" stroke-width=\"3\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"M27 50H33M47 50H53\" fill=\"none\" stroke=\"#3A3B41\" stroke-width=\"3\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>"
];

export const LOGO_MARK = "<g transform=\"translate(6 0) skewX(-7)\"><path d=\"M42 18H50Q58 29 66 18H74L93 34L84 47L76 42V84H40V42L32 47L23 34Z\" fill=\"#141416\" stroke=\"#141416\" stroke-width=\"6\" stroke-linejoin=\"round\"/><path d=\"M14 58H29M20 70H29M8 82H29\" stroke=\"#FF5A1F\" stroke-width=\"7\" stroke-linecap=\"round\" fill=\"none\"/></g>";

export const ICONS = {
  "star": "<path d=\"M12 3.500l2.600 5.400 5.900.8-4.300 4.100 1 5.900-5.200-2.800-5.200 2.800 1-5.900L3.500 9.700l5.900-.8z\"/>",
  "help": "<circle cx=\"12\" cy=\"12\" r=\"8.500\"/><path d=\"M9.500 9.700a2.500 2.500 0 1 1 3.600 2.200c-.7.400-1.100.9-1.100 1.700M12 16.600h.010\"/>",
  "flag": "<path d=\"M6 21V4h11l-2 4 2 4H6\"/>",
  "mail": "<rect x=\"3\" y=\"5.500\" width=\"18\" height=\"13\" rx=\"2\"/><path d=\"M3.500 7.500L12 13l8.500-5.500\"/>",
  "lock": "<rect x=\"5\" y=\"11\" width=\"14\" height=\"9\" rx=\"2\"/><path d=\"M8 11V8a4 4 0 0 1 8 0v3\"/>",
  "cash": "<rect x=\"2.500\" y=\"6\" width=\"19\" height=\"12\" rx=\"2.500\"/><circle cx=\"12\" cy=\"12\" r=\"2.600\"/><path d=\"M6 12h.010M18 12h.010\"/>",
  "eye": "<path d=\"M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12z\"/><circle cx=\"12\" cy=\"12\" r=\"3\"/>",
  "eyeOff": "<path d=\"M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12z\"/><circle cx=\"12\" cy=\"12\" r=\"3\"/><path d=\"M4 20L20 4\"/>",
  "moon": "<path d=\"M20 14.500A8.500 8.500 0 0 1 9.500 4a8.500 8.500 0 1 0 10.500 10.500z\"/>",
  "doc": "<path d=\"M7 3h7l4 4v14H7zM14 3v4h4M10 12h5M10 16h5\"/>",
  "id": "<rect x=\"3\" y=\"5\" width=\"18\" height=\"14\" rx=\"2\"/><circle cx=\"8.500\" cy=\"11\" r=\"2\"/><path d=\"M5.500 16a3 3 0 0 1 6 0M14 10h4M14 14h4\"/>",
  "tag": "<path d=\"M4 4h8l8 8-8 8-8-8z\"/><circle cx=\"8.500\" cy=\"8.500\" r=\"1\"/>",
  "close": "<path d=\"M6 6l12 12M18 6L6 18\"/>",
  "focus": "<circle cx=\"12\" cy=\"12\" r=\"6\"/><circle cx=\"12\" cy=\"12\" r=\"1.500\"/><path d=\"M12 2.500V6M12 18v3.500M2.500 12H6M18 12h3.500\"/>",
  "pin": "<path d=\"M12 21c4-5 6.500-8 6.500-11a6.500 6.500 0 0 0-13 0c0 3 2.500 6 6.500 11z\"/><circle cx=\"12\" cy=\"10\" r=\"2.300\"/>",
  "user": "<circle cx=\"12\" cy=\"8\" r=\"4\"/><path d=\"M4.5 20.500a7.500 7.500 0 0 1 15 0\"/>",
  "check": "<path d=\"M5 12.5l4.5 4.5L19 7.5\"/>",
  "plus": "<path d=\"M12 5v14M5 12h14\"/>",
  "minus": "<path d=\"M5 12h14\"/>",
  "cam": "<path d=\"M4 8h4l1.5-2.5h5L16 8h4v11H4z\"/><circle cx=\"12\" cy=\"13\" r=\"3.3\"/>",
  "chat": "<path d=\"M4 5.500h16v11h-9l-4 3.500v-3.500H4z\"/>",
  "send": "<path d=\"M12 19V5M6 11l6-6 6 6\"/>",
  "phone": "<path d=\"M5 4h4l1.5 5-2.3 1.6a12 12 0 0 0 5.2 5.2L15 13.5l5 1.5v4c0 .6-.4 1-1 1C11 20 4 13 4 5c0-.6.4-1 1-1z\"/>",
  "bell": "<path d=\"M6 16V11a6 6 0 0 1 12 0v5l1.500 2h-15zM10 21h4\"/>",
  "bag": "<path d=\"M6 8h12l1 12H5zM9 8a3 3 0 0 1 6 0\"/>",
  "home": "<path d=\"M4 11l8-7 8 7v9h-5v-6H9v6H4z\"/>",
  "mob": "<rect x=\"7\" y=\"3\" width=\"10\" height=\"18\" rx=\"2\"/><path d=\"M11 18h2\"/>",
  "scale": "<path d=\"M4 20h16l-2-9H6zM12 11V8M7 5h10M12 8a3 3 0 0 0 3-3H9a3 3 0 0 0 3 3z\"/>",
  "clock": "<circle cx=\"12\" cy=\"12\" r=\"8.500\"/><path d=\"M12 7.500V12l3 2\"/>",
  "back": "<path d=\"M19 12H5M11 6l-6 6 6 6\"/>",
  "bank": "<path d=\"M4 10h16L12 4zM6 10v7M10 10v7M14 10v7M18 10v7M4 20h16\"/>",
  "chev": "<path d=\"M9 6l6 6-6 6\"/>",
  "shop": "<path d=\"M4 10v10h16V10M3 10l2-6h14l2 6zM10 20v-5h4v5\"/>",
  "car": "<path d=\"M4 16v-4l2-5h12l2 5v4zM4 12h16\"/><circle cx=\"7.500\" cy=\"17\" r=\"1.800\"/><circle cx=\"16.500\" cy=\"17\" r=\"1.800\"/>",
  "cycle": "<circle cx=\"6\" cy=\"16\" r=\"3.500\"/><circle cx=\"18\" cy=\"16\" r=\"3.500\"/><path d=\"M6 16l3.500-7H15l3 7M9.500 9l3 7H6M12.500 16L15 9l-.8-2.500H17M8 8.500h3\"/>",
  "walk": "<circle cx=\"13\" cy=\"4.500\" r=\"1.800\"/><path d=\"M9 21l2.500-6 3 2.500V21M11.500 15l1-6-3.500 2v3M12.500 9l2.500 3 3 .5\"/>",
  "bike": "<circle cx=\"6\" cy=\"16\" r=\"3\"/><circle cx=\"18\" cy=\"16\" r=\"3\"/><path d=\"M6 16l3-6h5l4 6M14 10l-1.500-4H16M7 10h4\"/>",
  "left": "<path d=\"M18 20v-6a4 4 0 0 0-4-4H5M10 5l-5 5 5 5\"/>",
  "right": "<path d=\"M6 20v-6a4 4 0 0 1 4-4h9M14 5l5 5-5 5\"/>",
  "up": "<path d=\"M12 21V4M5.500 10.500L12 4l6.500 6.500\"/>",
  "keepLeft": "<path d=\"M14 21v-6L7 6M6 12V5h7\"/>",
  "keepRight": "<path d=\"M10 21v-6l7-9M18 12V5h-7\"/>",
  "round": "<circle cx=\"12\" cy=\"11\" r=\"4.500\"/><path d=\"M12 21.500v-6M16 8l4-4M15.500 3.500H20.500V8.500\"/>",
  "uturn": "<path d=\"M17 20V9.500a4.500 4.500 0 0 0-9 0V16M4 12l4 4 4-4\"/>",
  "sound": "<path d=\"M4 9.500h3.500L12 5.500v13l-4.500-4H4zM15.500 9a4 4 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11\"/>",
  "soundOff": "<path d=\"M4 9.500h3.500L12 5.500v13l-4.500-4H4zM16 9.500l5 5M21 9.500l-5 5\"/>",
  "whole": "<path d=\"M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5\"/>",
  "wash": "<rect x=\"4\" y=\"3\" width=\"16\" height=\"18\" rx=\"3\"/><circle cx=\"12\" cy=\"13.500\" r=\"4.500\"/><path d=\"M8 6.500h.1M11 6.500h.1\"/>"
} as const;
