/**
 * lively.identity.PostcardArt
 *
 * How a postcard LOOKS: the papers, the two printed patterns, the stickers and stamps keo ships, and the card's front and back as DOM. Every screen that shows a card draws it with
 * this, so that what a person arranges in the Studio is what the one who gets it sees.
 *
 * A card is given in the Studio's units (shell/keo-studio.js): percent of the card for a place and a width, times for a scale, degrees for a turn. The names of the papers, borders,
 * layouts, stickers and stamps are the card format's (shell/keo-postcard.js): a name this file cannot draw is one the format must not have, and the other way round (the keo
 * repository's tests/keo-postcardart-test.js compares the two).
 *
 * SIZES ON THE CARD are never pixels but --kpc-u, 1/628 of the card's width (the Studio's card at its widest), so a card is the same picture at any size. It is a registered <length>:
 * it is worked out once, at the card's face, and a smaller container inside (a pattern, a stamp) does not change it.
 *
 * The drawings are this file's own constant markup. Everything a person wrote goes in with textContent, and a picture only by the address `opts.src` gives for it.
 *
 * Not for: reading or checking a card that came from somebody (the shell does that), nor for deciding what may be shown.
 */

module("lively.identity.PostcardArt")
  .requires()
  .toRun(function () {

    // paper: the front; back: the other side; frame and mark: the border and the ink that go with it, set when the paper is chosen; swatch: its two colours in the list
    var THEMES = [
      { id: "cotton", name: "Archival Cotton", paper: "#FFFFFF", back: "#FCFBF8", ink: "#17191C", muted: "#5B616A", line: "#DFE2DC", dark: false, frame: "gallery", mark: "charcoal", swatch: ["#FFFFFF", "#17191C"] },
      { id: "starlight", name: "Starlight Edge", paper: "#FFFFFF", back: "#FAF8F2", ink: "#1B2034", muted: "#59607A", line: "#E5DEC9", dark: false, frame: "stars", mark: "charcoal", swatch: ["#1B2034", "#EBC96E"] },
      { id: "midnight", name: "Midnight Folio", paper: "#171A21", back: "#1D212B", ink: "#F3F4F6", muted: "#B0B7C3", line: "#303645", dark: true, frame: "gallery", mark: "cobalt", swatch: ["#171A21", "#93C5FD"] },
      { id: "botanical", name: "Mineral Sage", paper: "#EDF1EC", back: "#F3F6F2", ink: "#1B2A22", muted: "#4B5E53", line: "#CFD8CD", dark: false, frame: "ledger", mark: "forest", swatch: ["#DCE5DA", "#14532D"] },
      { id: "kyoto", name: "Cedar & Paper", paper: "#F2F0EC", back: "#F7F5F1", ink: "#24201C", muted: "#615A52", line: "#DDD7CE", dark: false, frame: "gallery", mark: "crimson", swatch: ["#E7E2DA", "#8B3A2B"] },
      { id: "riviera", name: "Azure Ledger", paper: "#EFF5F9", back: "#F6FAFD", ink: "#0F2537", muted: "#456078", line: "#C8DCEA", dark: false, frame: "full", mark: "cobalt", swatch: ["#DBEBF5", "#0369A1"] },
    ];
    var PATTERNS = [
      { id: "pattern-cobalt", name: "Cobalt Airsheet", where: "Typographic Edition", sub: "By Air Mail · Priority Dispatch", bg: "#1E3A8A", fg: "#DBEAFE" },
      { id: "pattern-stone", name: "Linen Specimen", where: "Studio Blank", sub: "Correspondence Card No. 04", bg: "#E7E9E3", fg: "#17191C" },
    ];
    // scale and turn: how a sticker lies when it is put on
    var STICKERS = [
      { id: "airmail-plane", name: "Airmail Plane", group: "Postal", scale: 1.05, turn: -8, svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 60"><rect x="6" y="10" width="68" height="40" rx="20" fill="#FFFFFF" stroke="#1D4ED8" stroke-width="2.2"/><path d="M18 32L60 19L42 43L37 32L18 32Z" fill="#1D4ED8"/><path d="M37 32L60 19L33 27L37 32Z" fill="#60A5FA"/><path d="M22 40L32 37" stroke="#B91C1C" stroke-width="2.5" stroke-linecap="round"/><path d="M14 36L20 34" stroke="#B91C1C" stroke-width="2.5" stroke-linecap="round"/></svg>' },
      { id: "wax-seal", name: "Wax Seal", group: "Postal", scale: 0.95, turn: 6, svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 72 72"><path d="M36 6C44 6 49 10 56 12C63 14 66 22 65 30C64 38 66 47 60 54C54 61 45 64 36 65C26 66 17 62 12 55C7 48 6 39 8 31C10 23 11 14 19 10C25 7 30 6 36 6Z" fill="#B91C1C" stroke="#FFFFFF" stroke-width="2.5"/><circle cx="36" cy="36" r="20" fill="#991B1B" stroke="#FCA5A5" stroke-width="1.2" stroke-opacity="0.6"/><path d="M36 22L39 32L49 32L41 38L44 48L36 42L28 48L31 38L23 32L33 32Z" fill="#FEE2E2" fill-opacity="0.92"/></svg>' },
      { id: "priority-label", name: "Priority Tag", group: "Postal", scale: 1.1, turn: -5, svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 112 46"><rect x="4" y="4" width="104" height="38" rx="4" fill="#FFFFFF"/><rect x="7" y="7" width="98" height="32" rx="2.5" fill="#1D4ED8"/><rect x="11" y="11" width="90" height="24" rx="1.5" fill="none" stroke="#FFFFFF" stroke-width="1" stroke-dasharray="3 2"/><text x="56" y="26" text-anchor="middle" fill="#FFFFFF" font-size="11" font-weight="600" letter-spacing="1.6">PAR AVION</text></svg>' },
      { id: "postage-star", name: "Cancel Star", group: "Postal", scale: 0.9, turn: 12, svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 72 72"><circle cx="36" cy="36" r="30" fill="#FFFFFF"/><circle cx="36" cy="36" r="25" fill="none" stroke="#1D4ED8" stroke-width="2" stroke-dasharray="4 3"/><circle cx="36" cy="36" r="19" fill="#EFF6FF" stroke="#1D4ED8" stroke-width="1.5"/><path d="M36 20L39.8 31.2L51.5 31.5L42.2 38.6L45.6 49.8L36 43L26.4 49.8L29.8 38.6L20.5 31.5L32.2 31.2Z" fill="#1D4ED8"/></svg>' },
      { id: "compass-rose", name: "Compass Rose", group: "Travel", scale: 1.05, turn: 0, svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 76 76"><circle cx="38" cy="38" r="32" fill="#FFFFFF"/><circle cx="38" cy="38" r="27" fill="#F8FAFC" stroke="#17191C" stroke-width="1.8"/><path d="M38 14L43 33L62 38L43 43L38 62L33 43L14 38L33 33Z" fill="#17191C"/><path d="M38 14L43 33L38 38Z" fill="#B91C1C"/><path d="M38 62L33 43L38 38Z" fill="#1D4ED8"/><circle cx="38" cy="38" r="4" fill="#FFFFFF" stroke="#17191C" stroke-width="1.5"/><text x="38" y="12" text-anchor="middle" font-size="6.5" fill="#B91C1C" font-weight="600">N</text></svg>' },
      { id: "vintage-camera", name: "35mm Camera", group: "Travel", scale: 1, turn: 5, svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 84 64"><rect x="6" y="12" width="72" height="44" rx="10" fill="#FFFFFF"/><rect x="12" y="18" width="60" height="32" rx="5" fill="#1E293B"/><rect x="12" y="18" width="60" height="10" rx="3" fill="#E2E8F0"/><rect x="26" y="11" width="16" height="8" rx="2" fill="#CBD5E1" stroke="#FFFFFF" stroke-width="2"/><circle cx="44" cy="35" r="11" fill="#FFFFFF"/><circle cx="44" cy="35" r="8" fill="#0F172A"/><circle cx="44" cy="35" r="4" fill="#3B82F6"/><circle cx="47" cy="32" r="1.5" fill="#FFFFFF"/><rect x="59" y="21" width="8" height="4.5" rx="1" fill="#B91C1C"/></svg>' },
      { id: "paper-boat", name: "Paper Boat", group: "Travel", scale: 1, turn: -6, svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 86 60"><path d="M10 35L43 10L76 35L64 49H22L10 35Z" fill="#FFFFFF" stroke="#1D4ED8" stroke-width="2.5" stroke-linejoin="round"/><path d="M43 10L56 35H30L43 10Z" fill="#DBEAFE" stroke="#1D4ED8" stroke-width="1.5" stroke-linejoin="round"/><path d="M14 35H72L62 46H24L14 35Z" fill="#EFF6FF" stroke="#1D4ED8" stroke-width="1.4" stroke-linejoin="round"/><path d="M19 52C26 49 32 54 39 51C46 48 53 54 61 51C65 50 68 51 71 52" fill="none" stroke="#0369A1" stroke-width="2" stroke-linecap="round"/></svg>' },
      { id: "lighthouse", name: "Sea Beacon", group: "Travel", scale: 1, turn: 3, svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 84"><path d="M18 76H46L41 26L32 10L23 26L18 76Z" fill="#FFFFFF" stroke="#FFFFFF" stroke-width="8" stroke-linejoin="round"/><path d="M22 72L26 28H38L42 72H22Z" fill="#F8FAFC" stroke="#17191C" stroke-width="1.8"/><path d="M24.2 52H39.8L38.9 42H25.1L24.2 52Z" fill="#B91C1C"/><path d="M23 68H41L40.3 60H23.7L23 68Z" fill="#B91C1C"/><rect x="26" y="20" width="12" height="8" fill="#FDE68A" stroke="#17191C" stroke-width="1.6"/><path d="M24 20L32 11L40 20H24Z" fill="#1D4ED8" stroke="#17191C" stroke-width="1.6" stroke-linejoin="round"/><path d="M16 72H48" stroke="#17191C" stroke-width="2.4" stroke-linecap="round"/></svg>' },
      { id: "fern-leaf", name: "Pressed Fern", group: "Botanical", scale: 1.1, turn: 18, svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 68 84"><path d="M34 8C23 21 15 38 17 58C20 67 27 72 34 75C41 72 48 67 51 58C53 38 45 21 34 8Z" fill="#FFFFFF"/><path d="M34 15V72" stroke="#14532D" stroke-width="2" stroke-linecap="round"/><path d="M34 24L25 20M34 24L43 20M34 34L22 29M34 34L46 29M34 44L20 39M34 44L48 39M34 54L22 50M34 54L46 50M34 63L26 60M34 63L42 60" stroke="#15803D" stroke-width="3.8" stroke-linecap="round"/></svg>' },
      { id: "cherry-blossom", name: "Blossom", group: "Botanical", scale: 0.95, turn: -10, svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 72 72"><circle cx="36" cy="36" r="29" fill="#FFFFFF"/><ellipse cx="36" cy="21" rx="8.5" ry="12.5" fill="#FBCFE8" stroke="#BE185D" stroke-width="1.2" transform="rotate(0 36 36)"/><ellipse cx="36" cy="21" rx="8.5" ry="12.5" fill="#FBCFE8" stroke="#BE185D" stroke-width="1.2" transform="rotate(72 36 36)"/><ellipse cx="36" cy="21" rx="8.5" ry="12.5" fill="#FBCFE8" stroke="#BE185D" stroke-width="1.2" transform="rotate(144 36 36)"/><ellipse cx="36" cy="21" rx="8.5" ry="12.5" fill="#FBCFE8" stroke="#BE185D" stroke-width="1.2" transform="rotate(216 36 36)"/><ellipse cx="36" cy="21" rx="8.5" ry="12.5" fill="#FBCFE8" stroke="#BE185D" stroke-width="1.2" transform="rotate(288 36 36)"/><circle cx="36" cy="36" r="6" fill="#FDE68A" stroke="#B45309" stroke-width="1"/></svg>' },
      { id: "mountain-peak", name: "Alpine Peak", group: "Botanical", scale: 1.05, turn: 0, svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 88 62"><path d="M6 52L34 10L51 34L62 20L82 52H6Z" fill="#FFFFFF" stroke="#FFFFFF" stroke-width="6" stroke-linejoin="round"/><path d="M10 50L34 13L56 50H10Z" fill="#1E3A8A"/><path d="M36 50L62 22L79 50H36Z" fill="#334155"/><path d="M34 13L26 26L31 28L35 24L40 28L42 26L34 13Z" fill="#FFFFFF"/><path d="M62 22L56 31L60 32L63 29L68 32L62 22Z" fill="#E2E8F0"/></svg>' },
      { id: "sunburst", name: "Noon Sun", group: "Botanical", scale: 0.95, turn: 8, svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 72 72"><circle cx="36" cy="36" r="30" fill="#FFFFFF"/><line x1="36" y1="10" x2="36" y2="18" stroke="#D97706" stroke-width="3" stroke-linecap="round" transform="rotate(0 36 36)"/><line x1="36" y1="10" x2="36" y2="18" stroke="#D97706" stroke-width="3" stroke-linecap="round" transform="rotate(30 36 36)"/><line x1="36" y1="10" x2="36" y2="18" stroke="#D97706" stroke-width="3" stroke-linecap="round" transform="rotate(60 36 36)"/><line x1="36" y1="10" x2="36" y2="18" stroke="#D97706" stroke-width="3" stroke-linecap="round" transform="rotate(90 36 36)"/><line x1="36" y1="10" x2="36" y2="18" stroke="#D97706" stroke-width="3" stroke-linecap="round" transform="rotate(120 36 36)"/><line x1="36" y1="10" x2="36" y2="18" stroke="#D97706" stroke-width="3" stroke-linecap="round" transform="rotate(150 36 36)"/><line x1="36" y1="10" x2="36" y2="18" stroke="#D97706" stroke-width="3" stroke-linecap="round" transform="rotate(180 36 36)"/><line x1="36" y1="10" x2="36" y2="18" stroke="#D97706" stroke-width="3" stroke-linecap="round" transform="rotate(210 36 36)"/><line x1="36" y1="10" x2="36" y2="18" stroke="#D97706" stroke-width="3" stroke-linecap="round" transform="rotate(240 36 36)"/><line x1="36" y1="10" x2="36" y2="18" stroke="#D97706" stroke-width="3" stroke-linecap="round" transform="rotate(270 36 36)"/><line x1="36" y1="10" x2="36" y2="18" stroke="#D97706" stroke-width="3" stroke-linecap="round" transform="rotate(300 36 36)"/><line x1="36" y1="10" x2="36" y2="18" stroke="#D97706" stroke-width="3" stroke-linecap="round" transform="rotate(330 36 36)"/><circle cx="36" cy="36" r="14" fill="#F59E0B" stroke="#B45309" stroke-width="1.5"/><circle cx="32" cy="32" r="4" fill="#FEF3C7" fill-opacity="0.6"/></svg>' },
      { id: "espresso-cup", name: "Espresso Cup", group: "Daily", scale: 0.95, turn: -4, svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 76 68"><rect x="8" y="10" width="60" height="50" rx="18" fill="#FFFFFF"/><ellipse cx="36" cy="49" rx="22" ry="5" fill="#CBD5E1" stroke="#17191C" stroke-width="1.5"/><path d="M20 26H52V36C52 44 45 48 36 48C27 48 20 44 20 36V26Z" fill="#F8FAFC" stroke="#17191C" stroke-width="1.8"/><path d="M52 29C58 29 59 38 52 39" fill="none" stroke="#17191C" stroke-width="2.2"/><ellipse cx="36" cy="26" rx="16" ry="3.5" fill="#451A03"/><path d="M30 19C29 16 32 15 31 12M39 18C38 15 41 14 40 11" fill="none" stroke="#64748B" stroke-width="1.8" stroke-linecap="round"/></svg>' },
      { id: "crescent-moon", name: "Night Moon", group: "Daily", scale: 0.9, turn: -12, svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 72 72"><circle cx="36" cy="36" r="28" fill="#FFFFFF"/><circle cx="36" cy="36" r="23" fill="#1E293B"/><path d="M42 18C31 19 23 28 24 39C25 50 35 56 46 53C38 53 31 46 31 37C31 28 35 21 42 18Z" fill="#FDE68A"/><circle cx="46" cy="26" r="2" fill="#F8FAFC"/><circle cx="51" cy="35" r="1.4" fill="#93C5FD"/></svg>' },
      { id: "fountain-pen", name: "Fountain Pen", group: "Daily", scale: 1.05, turn: 24, svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 86"><path d="M32 6L46 34L40 76H24L18 34L32 6Z" fill="#FFFFFF" stroke="#FFFFFF" stroke-width="8" stroke-linejoin="round"/><path d="M32 10L43 34L37 46H27L21 34L32 10Z" fill="#E2E8F0" stroke="#17191C" stroke-width="1.8" stroke-linejoin="round"/><line x1="32" y1="12" x2="32" y2="33" stroke="#17191C" stroke-width="1.8"/><circle cx="32" cy="34" r="3" fill="#17191C"/><rect x="25" y="46" width="14" height="28" rx="2" fill="#1D4ED8" stroke="#17191C" stroke-width="1.8"/><line x1="25" y1="53" x2="39" y2="53" stroke="#FDE68A" stroke-width="2.5"/></svg>' },
      { id: "heart-seal", name: "Heart Seal", group: "Daily", scale: 0.9, turn: -7, svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 72 68"><path d="M36 60C36 60 10 43 10 24C10 14 18 8 27 8C32 8 36 12 36 15C36 12 40 8 45 8C54 8 62 14 62 24C62 43 36 60 36 60Z" fill="#FFFFFF" stroke="#FFFFFF" stroke-width="4"/><path d="M36 55C36 55 14 40 14 24C14 16 20 12 27 12C31.5 12 34.5 15 36 18.5C37.5 15 40.5 12 45 12C52 12 58 16 58 24C58 40 36 55 36 55Z" fill="#B91C1C"/><path d="M24 20C22 21 21 24 21 26" fill="none" stroke="#FEE2E2" stroke-width="2.5" stroke-linecap="round"/></svg>' },
    ];
    // In the drawing, {ink} and {accent} are the stamp's own two colours
    var STAMPS = [
      { id: "st-kyoto-lantern", no: "PM-001", name: "Shirakawa Lantern", region: "Kyoto, JP", series: "Voyage", value: "85¢", rarity: "Common", year: 2026, bg: "#F3EFE8", ink: "#29221E", accent: "#B91C1C", story: "Issued to mark twilight walks along the stone canals of Gion.", svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><line x1="32" y1="6" x2="32" y2="14" stroke="{ink}" stroke-width="2"/><rect x="20" y="14" width="24" height="34" rx="10" fill="{accent}" fill-opacity="0.88" stroke="{ink}" stroke-width="1.8"/><line x1="20" y1="24" x2="44" y2="24" stroke="{ink}" stroke-width="1.2"/><line x1="20" y1="38" x2="44" y2="38" stroke="{ink}" stroke-width="1.2"/><rect x="24" y="12" width="16" height="4" rx="1" fill="{ink}"/><rect x="24" y="46" width="16" height="4" rx="1" fill="{ink}"/><line x1="32" y1="50" x2="32" y2="57" stroke="{ink}" stroke-width="2" stroke-linecap="round"/></svg>' },
      { id: "st-lisbon-tram", no: "PM-002", name: "Tramway No. 28", region: "Lisbon, PT", series: "Voyage", value: "1.10", rarity: "Rare", year: 2026, bg: "#EBF1F8", ink: "#162447", accent: "#D97706", story: "Celebrates the azulejo-lined hill climb between Alfama and Graça.", svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><path d="M22 10L32 16L42 10" fill="none" stroke="{ink}" stroke-width="1.8"/><rect x="16" y="16" width="32" height="32" rx="4" fill="{accent}" stroke="{ink}" stroke-width="1.8"/><rect x="20" y="21" width="10" height="11" rx="1.5" fill="#FFFFFF" stroke="{ink}" stroke-width="1.2"/><rect x="34" y="21" width="10" height="11" rx="1.5" fill="#FFFFFF" stroke="{ink}" stroke-width="1.2"/><circle cx="32" cy="40" r="3" fill="#FFFFFF" stroke="{ink}" stroke-width="1.3"/><line x1="12" y1="53" x2="52" y2="53" stroke="{ink}" stroke-width="2"/><line x1="18" y1="48" x2="15" y2="53" stroke="{ink}" stroke-width="2"/><line x1="46" y1="48" x2="49" y2="53" stroke="{ink}" stroke-width="2"/></svg>' },
      { id: "st-nordic-beacon", no: "PM-003", name: "Basalt Beacon", region: "Reykjavik, IS", series: "Nocturne", value: "1.40", rarity: "Rare", year: 2026, bg: "#1E293B", ink: "#F1F5F9", accent: "#93C5FD", story: "A slate-blue night edition printed for North Atlantic correspondents.", svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><path d="M8 50H56" stroke="{accent}" stroke-width="2" stroke-linecap="round"/><path d="M24 50L27 20H37L40 50H24Z" fill="{ink}" fill-opacity="0.92"/><rect x="25.5" y="34" width="13" height="6" fill="{accent}"/><rect x="27" y="13" width="10" height="7" fill="{accent}"/><path d="M25 13L32 6L39 13H25Z" fill="{ink}"/><path d="M40 16L54 11M40 18L55 21" stroke="{accent}" stroke-width="1.6" stroke-linecap="round"/></svg>' },
      { id: "st-paris-espresso", no: "PM-004", name: "Corner Café", region: "Paris, FR", series: "Airmail", value: "90¢", rarity: "Common", year: 2026, bg: "#F7F6F2", ink: "#17191C", accent: "#1D4ED8", story: "Everyday correspondence stamp honoring marble tables and quiet mornings.", svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><path d="M18 28H44V38C44 45 38 49 31 49C24 49 18 45 18 38V28Z" fill="none" stroke="{ink}" stroke-width="2.2"/><path d="M44 31C50 31 50 40 44 41" fill="none" stroke="{ink}" stroke-width="2.2"/><line x1="14" y1="53" x2="48" y2="53" stroke="{accent}" stroke-width="2.5" stroke-linecap="round"/><path d="M25 22C24 18 27 17 26 13M34 21C33 17 36 16 35 12" fill="none" stroke="{accent}" stroke-width="2" stroke-linecap="round"/></svg>' },
      { id: "st-med-olive", no: "PM-005", name: "Terrace Olive", region: "Cyclades, GR", series: "Botanical", value: "1.05", rarity: "Common", year: 2026, bg: "#EBF3F7", ink: "#0F2E40", accent: "#166534", story: "Engraved sprig from sun-bleached limestone balconies overlooking the sea.", svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><path d="M16 50C24 36 34 24 48 12" fill="none" stroke="{ink}" stroke-width="2" stroke-linecap="round"/><ellipse cx="26" cy="31" rx="4.5" ry="9" transform="rotate(-38 26 31)" fill="{accent}" fill-opacity="0.85"/><ellipse cx="38" cy="34" rx="4.5" ry="9" transform="rotate(42 38 34)" fill="{accent}" fill-opacity="0.85"/><ellipse cx="34" cy="20" rx="4" ry="8" transform="rotate(-25 34 20)" fill="{accent}"/><circle cx="29" cy="43" r="3.5" fill="{ink}"/><circle cx="43" cy="24" r="3" fill="{ink}"/></svg>' },
      { id: "st-alpine-summit", no: "PM-006", name: "Bergsee Dawn", region: "Tyrol, AT", series: "Voyage", value: "1.25", rarity: "Rare", year: 2026, bg: "#E7EFEA", ink: "#192C23", accent: "#2563EB", story: "Misty high-altitude issue released for winter and early-spring travelers.", svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><path d="M6 48L25 18L39 39L47 28L58 48H6Z" fill="{ink}" fill-opacity="0.9"/><path d="M25 18L19 28L25 25L31 28L25 18Z" fill="#FFFFFF"/><circle cx="48" cy="15" r="5" fill="{accent}"/><line x1="8" y1="53" x2="56" y2="53" stroke="{accent}" stroke-width="1.6" stroke-dasharray="3 2"/></svg>' },
      { id: "st-compass-air", no: "PM-007", name: "True North", region: "International", series: "Airmail", value: "1.50", rarity: "Common", year: 2026, bg: "#FFFFFF", ink: "#1D4ED8", accent: "#B91C1C", story: "Standard international priority stamp valid for every postcard theme.", svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><circle cx="32" cy="32" r="22" fill="none" stroke="{ink}" stroke-width="1.8"/><path d="M32 12L36 28L52 32L36 36L32 52L28 36L12 32L28 28Z" fill="{ink}"/><path d="M32 12L36 28L32 32Z" fill="{accent}"/><circle cx="32" cy="32" r="3" fill="#FFFFFF"/></svg>' },
      { id: "st-swift-swallow", no: "PM-008", name: "First Flight", region: "Air Route", series: "Airmail", value: "2.00", rarity: "Rare", year: 2026, bg: "#1D4ED8", ink: "#FFFFFF", accent: "#FCA5A5", story: "For a card that flies to an address for the first time.", svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><path d="M10 30L54 16L36 48L30 34L10 30Z" fill="{ink}"/><path d="M30 34L54 16L24 26L30 34Z" fill="{accent}"/><path d="M12 44H28M16 50H25" stroke="{accent}" stroke-width="2" stroke-linecap="round"/></svg>' },
      { id: "st-crescent-nocturne", no: "PM-009", name: "Blue Hour Moon", region: "Helsinki, FI", series: "Nocturne", value: "1.60", rarity: "Rare", year: 2026, bg: "#111827", ink: "#E5E7EB", accent: "#FDE68A", story: "Deep midnight foil impression stamped for late-evening letter writers.", svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><path d="M39 12C27 13 18 23 19 35C20 47 31 54 44 50C35 50 28 43 28 33C28 23 32 15 39 12Z" fill="{accent}"/><circle cx="44" cy="22" r="2" fill="{ink}"/><circle cx="49" cy="33" r="1.5" fill="{ink}"/><circle cx="42" cy="40" r="1.2" fill="{ink}"/></svg>' },
      { id: "st-forest-fern", no: "PM-010", name: "Herbarium Fern", region: "Portland, US", series: "Botanical", value: "75¢", rarity: "Common", year: 2026, bg: "#EEF2EC", ink: "#1B3A2A", accent: "#3F6212", story: "Pressed Pacific Northwest frond rendered in quiet forest ink.", svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><line x1="32" y1="10" x2="32" y2="54" stroke="{ink}" stroke-width="2" stroke-linecap="round"/><path d="M32 16L24 13M32 16L40 13M32 24L20 20M32 24L44 20M32 33L18 29M32 33L46 29M32 42L21 39M32 42L43 39M32 49L25 47M32 49L39 47" stroke="{accent}" stroke-width="3.2" stroke-linecap="round"/></svg>' },
      { id: "st-pacific-wave", no: "PM-011", name: "Tide Study", region: "Naoshima, JP", series: "Botanical", value: "1.80", rarity: "Legendary", year: 2026, bg: "#E0F2FE", ink: "#0C4A6E", accent: "#0284C7", story: "Limited island edition celebrating calm inland sea currents.", svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><path d="M8 26C16 16 24 36 32 26C40 16 48 36 56 26" fill="none" stroke="{ink}" stroke-width="2.5" stroke-linecap="round"/><path d="M8 37C16 27 24 47 32 37C40 27 48 47 56 37" fill="none" stroke="{accent}" stroke-width="2.5" stroke-linecap="round"/><path d="M8 48C16 38 24 58 32 48C40 38 48 58 56 48" fill="none" stroke="{ink}" stroke-width="2" stroke-linecap="round"/><circle cx="46" cy="14" r="4" fill="{accent}"/></svg>' },
      { id: "st-archive-press", no: "PM-012", name: "Founders Press", region: "Zurich, CH", series: "Nocturne", value: "2.50", rarity: "Legendary", year: 2026, bg: "#222225", ink: "#F4F4F5", accent: "#DC2626", story: "Numbered monochrome specimen honoring classic Swiss grid stationery.", svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect x="12" y="12" width="40" height="40" fill="none" stroke="{ink}" stroke-width="2"/><line x1="12" y1="32" x2="52" y2="32" stroke="{ink}" stroke-width="1.4"/><line x1="32" y1="12" x2="32" y2="52" stroke="{ink}" stroke-width="1.4"/><circle cx="22" cy="22" r="5" fill="{accent}"/><rect x="37" y="37" width="10" height="10" fill="{ink}"/></svg>' },
    ];
    var LAYOUTS = [
      { id: "single", name: "Single", svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 24"><rect x="2" y="2" width="32" height="20" rx="1.5" fill="currentColor" fill-opacity="0.85"/></svg>' },
      { id: "split-2", name: "Diptych", svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 24"><rect x="2" y="2" width="15" height="20" rx="1.5" fill="currentColor" fill-opacity="0.85"/><rect x="19" y="2" width="15" height="20" rx="1.5" fill="currentColor" fill-opacity="0.55"/></svg>' },
      { id: "stack-2", name: "Stacked", svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 24"><rect x="2" y="2" width="32" height="9" rx="1.5" fill="currentColor" fill-opacity="0.85"/><rect x="2" y="13" width="32" height="9" rx="1.5" fill="currentColor" fill-opacity="0.55"/></svg>' },
      { id: "trio-left", name: "Trio L", svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 24"><rect x="2" y="2" width="18" height="20" rx="1.5" fill="currentColor" fill-opacity="0.88"/><rect x="22" y="2" width="12" height="9" rx="1.5" fill="currentColor" fill-opacity="0.58"/><rect x="22" y="13" width="12" height="9" rx="1.5" fill="currentColor" fill-opacity="0.4"/></svg>' },
      { id: "trio-right", name: "Trio R", svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 24"><rect x="2" y="2" width="12" height="9" rx="1.5" fill="currentColor" fill-opacity="0.58"/><rect x="2" y="13" width="12" height="9" rx="1.5" fill="currentColor" fill-opacity="0.4"/><rect x="16" y="2" width="18" height="20" rx="1.5" fill="currentColor" fill-opacity="0.88"/></svg>' },
      { id: "strip-3", name: "Strip", svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 24"><rect x="2" y="2" width="9.3" height="20" rx="1.2" fill="currentColor" fill-opacity="0.88"/><rect x="13.3" y="2" width="9.3" height="20" rx="1.2" fill="currentColor" fill-opacity="0.62"/><rect x="24.6" y="2" width="9.4" height="20" rx="1.2" fill="currentColor" fill-opacity="0.42"/></svg>' },
      { id: "quad", name: "Quad", svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 24"><rect x="2" y="2" width="15" height="9" rx="1.2" fill="currentColor" fill-opacity="0.88"/><rect x="19" y="2" width="15" height="9" rx="1.2" fill="currentColor" fill-opacity="0.58"/><rect x="2" y="13" width="15" height="9" rx="1.2" fill="currentColor" fill-opacity="0.48"/><rect x="19" y="13" width="15" height="9" rx="1.2" fill="currentColor" fill-opacity="0.72"/></svg>' },
      { id: "scrapbook", name: "Scrapbook", svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 24"><g transform="rotate(-7 12 12)"><rect x="4" y="4" width="15" height="16" rx="1" fill="#FFFFFF" stroke="currentColor" stroke-width="1.2"/><rect x="6" y="6" width="11" height="10" fill="currentColor" fill-opacity="0.78"/></g><g transform="rotate(6 25 13)"><rect x="17" y="4" width="15" height="15" rx="1" fill="#FFFFFF" stroke="currentColor" stroke-width="1.2"/><rect x="19" y="6" width="11" height="9" fill="currentColor" fill-opacity="0.5"/></g></svg>' },
    ];
    var FRAMES = [{ id: "gallery", name: "Gallery Mat" }, { id: "stars", name: "Starlight Edge" }, { id: "ledger", name: "Ledger Caption" }, { id: "full", name: "Full Bleed" }];
    var GUTTERS = [{ id: "none", name: "None" }, { id: "tight", name: "Tight" }, { id: "classic", name: "Classic" }, { id: "wide", name: "Wide" }];
    var PRINTS = [{ id: "polaroid", name: "Polaroid" }, { id: "taped", name: "Taped" }, { id: "clean", name: "Clean" }];
    var INKS = [{ id: "cobalt", name: "Cobalt", color: "#1D4ED8" }, { id: "crimson", name: "Crimson", color: "#B91C1C" }, { id: "charcoal", name: "Charcoal", color: "#17191C" }, { id: "forest", name: "Forest", color: "#14532D" }];
    var WAVE = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 40" fill="none"><circle cx="20" cy="20" r="16.5" stroke="#CC0057" stroke-width="1.5"/><circle cx="20" cy="20" r="12" stroke="#CC0057" stroke-width="0.9" stroke-opacity="0.6"/><path d="M20 11.5L21.9 16.5L27 17.1L23 20.4L24.2 25.5L20 22.6L15.8 25.5L17 20.4L13 17.1L18.1 16.5L20 11.5Z" stroke="#CC0057" stroke-width="1.25" stroke-linejoin="round" fill="#FDEBF3"/><circle cx="20" cy="20" r="1.4" fill="#CC0057"/><circle cx="11.5" cy="14" r="0.9" fill="#CC0057"/><circle cx="28.5" cy="26.5" r="0.9" fill="#CC0057"/><path d="M39 12.5C43 9.5 47 15.5 51 12.5C54.5 9.8 58 12.8 61 12" stroke="#CC0057" stroke-width="1.5" stroke-linecap="round"/><path d="M40 20C44 17 48 23 52 20C55.5 17.3 59 20.3 62 19.5" stroke="#CC0057" stroke-width="1.5" stroke-linecap="round"/><path d="M39 27.5C43 24.5 47 30.5 51 27.5C54.5 24.8 58 27.8 61 27" stroke="#CC0057" stroke-width="1.5" stroke-linecap="round"/></svg>';
    var SEAL = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 144 96"><path d="M88 26C99 21 110 31 121 26C128 23 134 24 139 26" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M90 38C101 33 112 43 123 38C130 35 136 36 140 38" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M90 50C101 45 112 55 123 50C130 47 136 48 140 50" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M88 62C99 57 110 67 121 62C128 59 134 60 139 62" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="48" cy="48" r="41" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="48" cy="48" r="30" fill="none" stroke="currentColor" stroke-width="1"/><line x1="18" y1="39" x2="78" y2="39" stroke="currentColor" stroke-width="0.9"/><line x1="18" y1="57" x2="78" y2="57" stroke="currentColor" stroke-width="0.9"/><text x="48" y="30" text-anchor="middle" fill="currentColor" font-size="6.6" letter-spacing="0.5">CITYY</text><text x="48" y="51" text-anchor="middle" fill="currentColor" font-size="7.4" font-weight="600">DATEE</text><text x="48" y="71" text-anchor="middle" fill="currentColor" font-size="6.2" letter-spacing="1.1">POSTMARK</text></svg>';

    function find(list, id) { return list.filter(function (x) { return x.id === id; })[0] || list[0]; }

    function el(tag, cls, text, attrs) {
      var n = document.createElement(tag);
      if (cls) n.className = cls;
      if (text !== undefined && text !== null) n.textContent = text;
      if (attrs) Object.keys(attrs).forEach(function (k) { if (attrs[k] !== null && attrs[k] !== undefined && attrs[k] !== false) n.setAttribute(k, attrs[k]); });
      if (tag === "button" && !(attrs && attrs.type)) n.type = "button";
      return n;
    }
    // a Material Symbols Rounded glyph, `px` tall
    function icon(name, px) { var n = el("span", "kpc-ms", name, { "aria-hidden": "true" }); n.style.fontSize = (px || 16) + "px"; return n; }
    // A row of tabs. items: [{ id, name, soon }]; opts: { cls, label, pick(id) }. -> { node, set(id): marks the one that is open }. The arrow keys go along the row.
    // An item that is `soon` is not built yet: it is drawn (its button has the class "soon" and says so in its tooltip), but it is never the open one, a press on it does nothing, and the
    // arrow keys pass it over.
    function tabs(items, opts) {
      var row = el("div", opts.cls, null, { role: "tablist", "aria-label": opts.label });
      items.forEach(function (it) {
        var b = el("button", it.soon ? "soon" : null, it.name, { role: "tab", "data-tab": it.id, "aria-disabled": it.soon ? "true" : null, title: it.soon ? it.name + " (coming soon)" : null });
        if (!it.soon) b.addEventListener("click", function () { opts.pick(it.id); });
        row.appendChild(b);
      });
      row.addEventListener("keydown", function (e) {
        var by = { ArrowLeft: -1, ArrowRight: 1 }[e.key], all = row.children, at = Array.prototype.indexOf.call(all, document.activeElement);
        if (!by) return;
        e.preventDefault();
        for (var n = 1; n <= all.length; n++) {
          var to = all[(((at + by * n) % all.length) + all.length) % all.length];
          if (to.classList.contains("soon")) continue;
          to.focus({ preventScroll: true });
          to.click();
          return;
        }
      });
      return { node: row, set: function (id) {
        Array.prototype.forEach.call(row.children, function (b) { var on = b.getAttribute("data-tab") === id; b.classList.toggle("on", on); b.setAttribute("aria-selected", String(on)); b.tabIndex = on ? 0 : -1; });
      } };
    }
    // one of this file's own drawings (constant markup, never anything that came from outside)
    function drawing(markup, cls) {
      var t = document.createElement("template");
      t.innerHTML = markup;
      var svg = t.content.firstChild;
      svg.setAttribute("aria-hidden", "true");
      if (cls) svg.setAttribute("class", cls);
      return svg;
    }

    function ensureStyle() {
      if (document.getElementById("postcard-art-style")) return;
      var s = el("style", null, [
        "@property --kpc-u { syntax: '<length>'; inherits: true; initial-value: 1px; }",
        ".kpc, .kpc *, .kpc-stamp, .kpc-stamp * { box-sizing: border-box; }",
        ".kpc-ms { font-family: 'Material Symbols Rounded'; font-weight: 400; font-style: normal; line-height: 1; letter-spacing: normal; text-transform: none; white-space: nowrap; display: inline-flex; align-items: center; justify-content: center; font-feature-settings: 'liga'; }",

        // the card: a front and a back on one sheet that turns over
        ".kpc { container-type: inline-size; width: 100%; aspect-ratio: 3 / 2; perspective: 1400px; font-family: 'Atkinson Hyperlegible', Helvetica, Arial, sans-serif; line-height: 1.25; }",
        ".kpc-turn { position: relative; width: 100%; height: 100%; transform-style: preserve-3d; transition: transform 500ms cubic-bezier(.22,1.35,.36,1); }",
        ".kpc-turn.over { transform: rotateY(180deg); }",
        ".kpc-side { position: absolute; inset: 0; backface-visibility: hidden; -webkit-backface-visibility: hidden; }",
        ".kpc-side.back { transform: rotateY(180deg); }",
        ".kpc-face { --kpc-u: calc(100cqi / 628); position: relative; width: 100%; height: 100%; overflow: hidden; border-radius: calc(14 * var(--kpc-u)); user-select: none; -webkit-user-select: none;",
        "  box-shadow: 0 10px 28px rgba(23,25,28,.12), 0 0 0 1px rgba(23,25,28,.08); }",

        // the front: a border, and inside it the photos
        ".kpc-front.gallery { padding: calc(16 * var(--kpc-u)); }",
        ".kpc-front.ledger { padding: calc(14 * var(--kpc-u)); }",
        ".kpc-front.stars { padding: calc(22 * var(--kpc-u)); background: radial-gradient(circle at 14% 18%, rgba(235,201,110,.16), transparent 34%), radial-gradient(circle at 86% 82%, rgba(235,201,110,.14), transparent 34%), linear-gradient(135deg, #1B2034 0%, #242B47 52%, #191D2E 100%) !important; }",
        ".kpc-sheet { position: relative; width: 100%; height: 100%; overflow: hidden; border-radius: calc(10 * var(--kpc-u)); }",
        ".stars > .kpc-sheet { padding: calc(5 * var(--kpc-u)); background: #FAF8F2; border-radius: calc(12 * var(--kpc-u)); box-shadow: 0 0 0 1px rgba(235,201,110,.35); }",
        ".full > .kpc-sheet { border-radius: calc(14 * var(--kpc-u)); }",
        ".ledger > .kpc-sheet { border: 1px solid; padding-bottom: calc(28 * var(--kpc-u)); }",
        ".kpc-star { position: absolute; }",
        ".kpc-rail { position: absolute; display: flex; align-items: center; justify-content: space-between; }",
        ".kpc-rail svg, .kpc-rail i { flex: none; display: block; }",
        ".kpc-rail i { width: calc(4 * var(--kpc-u)); height: calc(4 * var(--kpc-u)); border-radius: 50%; background: #F8F5EC; opacity: .75; }",

        // the layouts with frames
        ".kpc-grid { position: relative; width: 100%; height: 100%; display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); grid-template-rows: repeat(2, minmax(0, 1fr)); }",
        ".kpc-grid.tight { gap: calc(6 * var(--kpc-u)); } .kpc-grid.classic { gap: calc(10 * var(--kpc-u)); } .kpc-grid.wide { gap: calc(14 * var(--kpc-u)); }",
        ".kpc-frame { position: relative; overflow: hidden; min-width: 0; min-height: 0; padding: 0; margin: 0; border: none; display: block; border-radius: calc(10 * var(--kpc-u)); background: #F4F1F8; grid-row: span 2; grid-column: span 12; font: inherit; color: inherit; }",
        ".single > .kpc-frame { border-radius: calc(10 * var(--kpc-u)); }",
        ".split-2 > .kpc-frame { grid-column: span 6; }",
        ".stack-2 > .kpc-frame { grid-row: span 1; }",
        ".strip-3 > .kpc-frame { grid-column: span 4; }",
        ".quad > .kpc-frame { grid-column: span 6; grid-row: span 1; }",
        ".trio-left > .kpc-frame, .trio-right > .kpc-frame { grid-column: span 5; grid-row: span 1; }",
        ".trio-left > .kpc-frame:nth-child(1) { grid-column: 1 / span 7; grid-row: 1 / span 2; }",
        ".trio-right > .kpc-frame:nth-child(1) { grid-column: 1 / span 5; grid-row: 1; }",
        ".trio-right > .kpc-frame:nth-child(2) { grid-column: 1 / span 5; grid-row: 2; }",
        ".trio-right > .kpc-frame:nth-child(3) { grid-column: 6 / span 7; grid-row: 1 / span 2; }",
        ".kpc-img { display: block; width: 100%; height: 100%; object-fit: cover; pointer-events: none; }",
        ".kpc-gone { width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; background: #E2DDEC; color: #6C6582; }",

        // a printed pattern in place of a photo: its words shrink with its frame
        ".kpc-pat { container-type: size; width: 100%; height: 100%; background-image: radial-gradient(rgba(255,255,255,.14) 1px, transparent 1px); background-size: 16px 16px; }",
        ".kpc-pat > div { width: 100%; height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; padding: 3cqmin; }",
        ".kpc-pat-where { font-size: min(calc(9 * var(--kpc-u)), 5cqi, 6cqb); text-transform: uppercase; letter-spacing: .2em; opacity: .8; }",
        ".kpc-pat-name { font-size: min(calc(24 * var(--kpc-u)), 11cqi, 15cqb); line-height: 1.2; margin-top: .25em; text-wrap: balance; }",
        ".kpc-pat-sub { font-size: min(calc(10 * var(--kpc-u)), 5cqi, 6.5cqb); letter-spacing: .025em; opacity: .8; margin-top: .8em; padding-top: .8em; border-top: 1px solid color-mix(in srgb, currentColor 25%, transparent); }",

        // the scrapbook: prints laid anywhere
        ".kpc-book { position: relative; width: 100%; height: 100%; overflow: hidden; background-size: 14px 14px; }",
        ".kpc-at { position: absolute; transform: translate(-50%, -50%) rotate(var(--turn)) scale(var(--times)); }",
        ".kpc-print { display: block; padding: 0; margin: 0; border: none; background: none; font: inherit; color: inherit; text-align: left; border-radius: calc(12 * var(--kpc-u)); }",
        ".kpc-paper { position: relative; display: block; width: 100%; border-radius: calc(12 * var(--kpc-u)); box-shadow: 0 6px 17px rgba(23,25,28,.2); }",
        ".polaroid > .kpc-paper { background: #fff; padding: calc(6 * var(--kpc-u)); padding-bottom: calc(22 * var(--kpc-u)); }",
        ".taped > .kpc-paper { background: #fff; padding: calc(4 * var(--kpc-u)); }",
        ".kpc-cut { position: relative; display: block; aspect-ratio: 4 / 3; width: 100%; overflow: hidden; background: #F4F1F8; border-radius: calc(12 * var(--kpc-u)); }",
        ".polaroid .kpc-cut { border-radius: calc(8 * var(--kpc-u)); } .taped .kpc-cut { border-radius: calc(9 * var(--kpc-u)); }",
        ".kpc-tape { position: absolute; width: calc(28 * var(--kpc-u)); height: calc(10 * var(--kpc-u)); background: rgba(231,227,212,.85); border-radius: calc(3 * var(--kpc-u)); box-shadow: 0 1px rgba(0,0,0,.05); pointer-events: none; z-index: 1; }",
        ".kpc-tape.a { top: calc(-8 * var(--kpc-u)); left: calc(12 * var(--kpc-u)); transform: rotate(-8deg); } .kpc-tape.b { bottom: calc(-6 * var(--kpc-u)); right: calc(12 * var(--kpc-u)); transform: rotate(6deg); }",
        ".kpc-caption { position: absolute; left: calc(6 * var(--kpc-u)); right: calc(6 * var(--kpc-u)); bottom: calc(4 * var(--kpc-u)); text-align: center; font-style: italic; font-size: calc(10 * var(--kpc-u)); line-height: 1.3; color: rgba(42,36,56,.75); overflow: hidden; white-space: nowrap; text-overflow: ellipsis; pointer-events: none; }",

        // the title over the photos, or under them on a ledger
        ".kpc-title { position: absolute; left: 0; right: 0; bottom: 0; padding: calc(40 * var(--kpc-u)) calc(16 * var(--kpc-u)) calc(12 * var(--kpc-u)); pointer-events: none; color: #fff; background: linear-gradient(to top, rgba(0,0,0,.72), rgba(0,0,0,.32) 50%, transparent); }",
        ".kpc-title.light { color: #2A2438; background: linear-gradient(to top, rgba(255,255,255,.92), rgba(255,255,255,.55) 50%, transparent); }",
        ".kpc-title b { display: block; font-weight: 400; font-size: calc(18 * var(--kpc-u)); line-height: 1.25; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }",
        ".kpc-title span { display: block; font-size: calc(10 * var(--kpc-u)); text-transform: uppercase; letter-spacing: .14em; margin-top: calc(2 * var(--kpc-u)); opacity: .85; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }",
        ".kpc-ledger { position: absolute; left: 0; right: 0; bottom: 0; height: calc(28 * var(--kpc-u)); padding: 0 calc(12 * var(--kpc-u)); display: flex; align-items: center; justify-content: space-between; gap: calc(12 * var(--kpc-u)); pointer-events: none; }",
        ".kpc-ledger b { font-weight: 400; font-size: calc(12 * var(--kpc-u)); overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }",
        ".kpc-ledger span { flex: none; max-width: 50%; font-size: calc(9 * var(--kpc-u)); text-transform: uppercase; letter-spacing: .1em; opacity: .75; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }",

        ".kpc-stickers { position: absolute; inset: 0; pointer-events: none; }",
        ".kpc-stk { display: block; width: calc(64 * var(--kpc-u)); height: calc(64 * var(--kpc-u)); padding: 0; margin: 0; border: none; background: none; }",
        ".kpc-stk > svg, .kpc-stk > img { display: block; width: 100%; height: 100%; object-fit: contain; pointer-events: none; filter: drop-shadow(0 2px 3px rgba(23,25,28,.24)); }",

        // the other side
        ".kpc-back { padding: calc(28 * var(--kpc-u)); display: flex; flex-direction: column; }",
        ".kpc-head { display: flex; justify-content: space-between; gap: calc(12 * var(--kpc-u)); font-size: calc(9 * var(--kpc-u)); text-transform: uppercase; letter-spacing: .2em; white-space: nowrap; }",
        ".kpc-head span:last-child { overflow: hidden; text-overflow: ellipsis; }",
        ".kpc-halves { flex: 1; min-height: 0; margin-top: calc(12 * var(--kpc-u)); display: grid; grid-template-columns: 7fr 5fr; }",
        ".kpc-letter { min-width: 0; min-height: 0; display: flex; flex-direction: column; padding-right: calc(20 * var(--kpc-u)); border-right: 1px solid; }",
        ".kpc-note { flex: 1; min-height: 0; width: 100%; margin: 0; padding: 0; border: none; outline: none; resize: none; background: transparent; color: inherit; font-family: inherit; font-style: italic; font-size: calc(16 * var(--kpc-u)); line-height: 1.6; white-space: pre-wrap; overflow-wrap: anywhere; overflow-y: auto; scrollbar-width: thin; }",
        ".kpc-note.long { font-size: calc(13.5 * var(--kpc-u)); } .kpc-note.longer { font-size: calc(11.5 * var(--kpc-u)); line-height: 1.5; }",
        "textarea.kpc-note::placeholder { color: inherit; opacity: .55; }",
        ".kpc-from { display: flex; align-items: baseline; justify-content: space-between; gap: calc(8 * var(--kpc-u)); padding-top: calc(8 * var(--kpc-u)); font-size: calc(12 * var(--kpc-u)); }",
        ".kpc-from * { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; } .kpc-from span { font-size: calc(10 * var(--kpc-u)); }",
        ".kpc-address { min-width: 0; padding-left: calc(24 * var(--kpc-u)); display: flex; flex-direction: column; justify-content: space-between; }",
        ".kpc-post { position: relative; align-self: flex-end; width: calc(72 * var(--kpc-u)); }",
        ".kpc-seal { position: absolute; left: calc(-56 * var(--kpc-u)); top: calc(8 * var(--kpc-u)); width: calc(96 * var(--kpc-u)); height: calc(64 * var(--kpc-u)); opacity: .8; pointer-events: none; }",
        ".kpc-line { display: flex; align-items: baseline; justify-content: flex-end; gap: calc(8 * var(--kpc-u)); padding-bottom: calc(4 * var(--kpc-u)); margin-top: calc(12 * var(--kpc-u)); border-bottom: 1px solid rgba(23,23,27,.18); font-size: calc(11 * var(--kpc-u)); }",
        ".dark .kpc-line { border-color: rgba(245,246,243,.28); }",
        ".kpc-line i { margin-right: auto; font-style: normal; font-size: calc(9 * var(--kpc-u)); text-transform: uppercase; letter-spacing: .1em; opacity: .7; }",
        ".kpc-line b { font-weight: 400; font-size: calc(14 * var(--kpc-u)); } .kpc-line b, .kpc-line span { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }",

        // a stamp, in proportion to its own width
        ".kpc-stamp { container-type: inline-size; display: block; width: 116px; aspect-ratio: 4 / 5; border-radius: 2px; box-shadow: 0 3px 10px rgba(23,25,28,.14), 0 0 0 1px rgba(23,25,28,.08); background: radial-gradient(circle at 0 6px, transparent 2.5px, #fff 2.8px), radial-gradient(circle at 100% 6px, transparent 2.5px, #fff 2.8px), #fff; text-align: left; font-family: 'Atkinson Hyperlegible', Helvetica, Arial, sans-serif; }",
        ".kpc-stamp.missing { opacity: .5; filter: grayscale(1); box-shadow: inset 0 0 0 1px rgba(23,25,28,.12); }",
        ".kpc-stamp > div { width: 100%; height: 100%; padding: 5.2cqi; }",
        ".kpc-stamp > div > div { width: 100%; height: 100%; display: flex; flex-direction: column; justify-content: space-between; padding: 5cqi; border: 1px solid; }",
        ".kpc-stamp-top { display: flex; justify-content: space-between; gap: 3cqi; line-height: 1; font-size: 7.2cqi; white-space: nowrap; } .kpc-stamp-top b { font-weight: 500; font-size: 9cqi; }",
        ".kpc-stamp-art { flex: 1; min-height: 0; display: flex; align-items: center; justify-content: center; padding: 3cqi; } .kpc-stamp-art svg { display: block; width: 100%; height: 100%; }",
        ".kpc-stamp-name { line-height: 1.15; font-size: 9cqi; padding-top: 3cqi; border-top: 1px solid; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }",
        ".kpc-stamp-where { font-size: 6.4cqi; line-height: 1.15; margin-top: 1.5cqi; text-transform: uppercase; letter-spacing: .05em; opacity: .75; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }",
        ".kpc-stamp.small .kpc-stamp-where { display: none; }",

        "@keyframes kpc-pop { 0% { opacity: 0; scale: .62; } 65% { opacity: 1; scale: 1.08; } 100% { opacity: 1; scale: 1; } }",
        "@keyframes kpc-snap { 0% { scale: .984; } 55% { scale: 1.01; } 100% { scale: 1; } }",
        ".kpc-new { animation: kpc-pop 280ms cubic-bezier(.22,1.35,.36,1) both; } .kpc-snap { animation: kpc-snap 250ms cubic-bezier(.22,1.35,.36,1) both; }",
        "@media (prefers-reduced-motion: reduce) { .kpc-turn { transition-duration: .01ms; } .kpc-new, .kpc-snap { animation: none; } }",
      ].join("\n"));
      s.id = "postcard-art-style";
      document.head.appendChild(s);
    }

    // ─── the pieces ─────────────────────────────────────────────────────────────

    function gone() { var n = el("div", "kpc-gone"); n.appendChild(icon("broken_image", 20)); return n; }
    function picture(src, cls) {
      var i = el("img", cls, null, { alt: "", draggable: "false" });
      i.decoding = "sync";       // the card is drawn again when something on it changes: its photos must not blink
      i.src = src;
      return i;
    }

    // What fills a frame or a print: one of the person's pictures, or a printed pattern
    function fill(thing, opts) {
      if (thing.own) { var src = opts.src && opts.src(thing.own); return src ? picture(src, "kpc-img") : gone(); }
      var p = find(PATTERNS, thing.art), n = el("div", "kpc-pat"), inside = el("div");
      n.style.backgroundColor = p.bg;
      n.style.color = p.fg;
      inside.appendChild(el("div", "kpc-pat-where", p.where));
      inside.appendChild(el("div", "kpc-pat-name", p.name));
      inside.appendChild(el("div", "kpc-pat-sub", p.sub));
      n.appendChild(inside);
      return n;
    }

    // A sticker's picture alone: { art } one of keo's own, or { own } one of the person's
    function sticker(thing, src) {
      if (!thing.own) return drawing(find(STICKERS, thing.art).svg);
      return src ? picture(src) : gone();
    }

    // opts: { small: without the region, got: false for one the person does not have }. Its width is the caller's to set.
    function stamp(id, opts) {
      var s = find(STAMPS, id), o = opts || {}, n = el("div", "kpc-stamp" + (o.small ? " small" : "") + (o.got === false ? " missing" : "")), mat = el("div"), face = el("div");
      face.style.backgroundColor = s.bg; face.style.color = s.ink; face.style.borderColor = s.ink + "33";
      var top = el("div", "kpc-stamp-top");
      top.appendChild(el("span", null, s.no));
      top.appendChild(el("b", null, s.value));
      var art = el("div", "kpc-stamp-art");
      art.appendChild(drawing(s.svg.replace(/\{ink\}/g, s.ink).replace(/\{accent\}/g, s.accent)));
      var foot = el("div"), name = el("div", "kpc-stamp-name", s.name);
      name.style.borderColor = s.ink + "22";
      foot.appendChild(name);
      foot.appendChild(el("div", "kpc-stamp-where", s.region));
      face.appendChild(top); face.appendChild(art); face.appendChild(foot);
      mat.appendChild(face); n.appendChild(mat);
      return n;
    }

    // The cancellation over the stamp. Its first word and the date are written by a person or a clock, so they go in as text.
    function seal(city, date, ink) {
      var n = drawing(SEAL, "kpc-seal"), t = n.querySelectorAll("text");
      n.style.color = find(INKS, ink).color;
      t[0].textContent = String(city || "").trim().toUpperCase().split(/\s+/)[0].slice(0, 10) || "AIRMAIL";
      t[1].textContent = String(date || "").replace(/,/g, "").replace(/20(\d{2})/, "$1").trim().toUpperCase().slice(0, 10);
      return n;
    }

    function stars(face) {
      var four = "M12 1.2 L14.4 9.6 L22.8 12 L14.4 14.4 L12 22.8 L9.6 14.4 L1.2 12 L9.6 9.6 Z", five = "M12 2 L14.9 8.6 L22 9.3 L16.6 14 L18.2 21 L12 17.3 L5.8 21 L7.4 14 L2 9.3 L9.1 8.6 Z";
      function star(d, color, size) {
        var n = drawing('<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="' + d + '" fill="' + color + '"/></svg>');
        n.style.width = n.style.height = "calc(" + size + " * var(--kpc-u))";
        return n;
      }
      [["top", "left"], ["top", "right"], ["bottom", "left"], ["bottom", "right"]].forEach(function (c) {
        var n = star(four, "#F6D986", 14);
        n.setAttribute("class", "kpc-star");
        n.style[c[0]] = n.style[c[1]] = "calc(4 * var(--kpc-u))";
        face.appendChild(n);
      });
      var along = [[five, "#F2CF70", 10], [four, "#FAF8F2", 10], [five, "#E8BC52", 10], [four, "#F5DA8E", 12], [five, "#E8BC52", 10], [four, "#FAF8F2", 10], [five, "#F2CF70", 10]];
      var down = [[five, "#F2CF70", 10], [four, "#FAF8F2", 12], [five, "#F2CF70", 10]];
      ["top", "bottom", "left", "right"].forEach(function (edge) {
        var flat = edge === "top" || edge === "bottom", r = el("div", "kpc-rail"), band = "calc(22 * var(--kpc-u))", inset = "calc(34 * var(--kpc-u))";
        r.style[edge] = "0";
        if (flat) { r.style.left = r.style.right = inset; r.style.height = band; } else { r.style.top = r.style.bottom = inset; r.style.width = band; r.style.flexDirection = "column"; }
        r.appendChild(el("i"));
        (flat ? along : down).forEach(function (x) { r.appendChild(star(x[0], x[1], x[2])); });
        r.appendChild(el("i"));
        face.appendChild(r);
      });
    }

    // Puts something where it lies on the card: also used while it is dragged, when nothing else is drawn again
    function place(node, t, times) {
      node.style.left = t.x + "%";
      node.style.top = t.y + "%";
      node.style.setProperty("--turn", t.rotation + "deg");
      node.style.setProperty("--times", t.scale * (times || 1));
    }

    // ─── the two sides ──────────────────────────────────────────────────────────

    // The front of a card. opts: { src(id): the address of a picture of the person's, or null; edit: true when frames, prints and stickers are buttons (each with data-frame, data-print or
    // data-sticker, its place in the card's list), which is the Studio's }.
    function front(card, opts) {
      ensureStyle();
      var o = opts || {}, theme = find(THEMES, card.theme), book = card.layout === "scrapbook", tag = o.edit ? "button" : "div";
      var face = el("div", "kpc-face kpc-front " + card.frame), sheet = el("div", "kpc-sheet");
      face.style.backgroundColor = theme.paper;
      if (card.frame !== "stars") sheet.style.backgroundColor = theme.paper;
      sheet.style.borderColor = theme.line;
      if (card.frame === "stars") stars(face);
      face.appendChild(sheet);

      var ground = el("div", book ? "kpc-book" : "kpc-grid " + card.layout + " " + card.gutter);
      if (book) {
        ground.style.backgroundColor = theme.back;
        ground.style.backgroundImage = "radial-gradient(" + (theme.dark ? "rgba(255,255,255,.08)" : "rgba(23,25,28,.07)") + " .8px, transparent .8px)";
      }
      card.photos.forEach(function (p, i) {
        var n;
        if (!book) {
          n = el(tag, "kpc-frame", null, o.edit ? { "data-frame": i, "aria-label": "Frame " + (i + 1) } : null);
          n.appendChild(fill(p, o));
          if (o.edit && card.photos.length > 1) n.appendChild(el("span", "kpc-no", i + 1));
        } else {
          n = el(tag, "kpc-at kpc-print " + p.print, null, o.edit ? { "data-print": i, "aria-label": "Photo " + (i + 1) + ". Arrow keys move it, Delete takes it off." } : null);
          n.style.width = p.width + "%";
          place(n, p);
          var paper = el("span", "kpc-paper"), cut = el("span", "kpc-cut");
          if (p.print === "taped") { paper.appendChild(el("span", "kpc-tape a")); paper.appendChild(el("span", "kpc-tape b")); }
          cut.appendChild(fill(p, o));
          paper.appendChild(cut);
          if (p.print === "polaroid") paper.appendChild(el("span", "kpc-caption", p.caption));
          n.appendChild(paper);
        }
        ground.appendChild(n);
      });
      sheet.appendChild(ground);

      if (card.frame === "ledger") {
        var strip = el("div", "kpc-ledger");
        strip.style.color = theme.ink;
        strip.appendChild(el("b", null, card.title));
        strip.appendChild(el("span", null, card.town));
        sheet.appendChild(strip);
      } else if (card.title.trim()) {
        var over = el("div", "kpc-title" + (book && !theme.dark ? " light" : ""));
        over.appendChild(el("b", null, card.title));
        if (card.town.trim()) over.appendChild(el("span", null, card.town));
        sheet.appendChild(over);
      }

      var top = el("div", "kpc-stickers");
      card.stickers.forEach(function (s, i) {
        var name = s.own ? "Your sticker" : find(STICKERS, s.art).name;
        var n = el(tag, "kpc-at kpc-stk", null, o.edit ? { "data-sticker": i, "aria-label": name + ". Arrow keys move it, Delete takes it off." } : null);
        place(n, s);
        n.appendChild(sticker(s, s.own && o.src ? o.src(s.own) : null));
        top.appendChild(n);
      });
      face.appendChild(top);
      return face;
    }

    // The note is written smaller when it would not fit otherwise (worked out from about how many letters go on a line, and how many lines on the card, at each size)
    function noteSize(text) {
      function lines(n) { return text.split("\n").reduce(function (sum, l) { return sum + Math.max(1, Math.ceil(l.length / n)); }, 0); }
      return lines(38) <= 10 ? "" : lines(45) <= 12 ? " long" : " longer";
    }

    // The other side. opts: { from: { name, webid }, date: in words, edit: true when the note is a field, maxNote: how much fits in it }
    function back(card, opts) {
      ensureStyle();
      var o = opts || {}, from = o.from || { name: "", webid: "" }, theme = find(THEMES, card.theme), face = el("div", "kpc-face kpc-back" + (theme.dark ? " dark" : ""));
      face.style.backgroundColor = theme.back;
      face.style.color = theme.ink;
      var head = el("div", "kpc-head");
      head.style.color = theme.muted;
      head.appendChild(el("span", null, "Post Card · Carte Postale"));
      head.appendChild(el("span", null, card.town.trim() || "Air Route"));
      face.appendChild(head);

      var halves = el("div", "kpc-halves"), letter = el("div", "kpc-letter"), address = el("div", "kpc-address");
      letter.style.borderColor = theme.line;
      var note = el(o.edit ? "textarea" : "p", "kpc-note" + noteSize(card.message), o.edit ? null : card.message,
        o.edit ? { placeholder: "Write a note to go with your postcard …", "aria-label": "The note on the back of the card", maxlength: o.maxNote, "data-pc": "note" } : null);
      if (o.edit) { note.value = card.message; note.addEventListener("input", function () { note.className = "kpc-note" + noteSize(note.value); }); }
      letter.appendChild(note);
      var foot = el("div", "kpc-from"), web = el("span", null, from.webid);
      web.style.color = theme.muted;
      foot.appendChild(el("b", null, from.name)).style.fontWeight = "500";
      foot.appendChild(web);
      letter.appendChild(foot);

      var post = el("div", "kpc-post"), s = stamp(card.stamp, { small: true });
      s.style.width = "100%";
      post.appendChild(s);
      post.appendChild(seal(card.city, o.date, card.ink));
      address.appendChild(post);
      var lines = el("div"), to = el("div", "kpc-line"), at = el("div", "kpc-line"), on = el("div", "kpc-line");
      to.appendChild(el("i", null, "To"));
      to.appendChild(el("b", null, card.to.name.trim() || "Recipient name"));
      at.appendChild(el("span", null, card.to.webid.trim() || "name@host"));
      on.appendChild(el("span", null, o.date || ""));
      at.style.color = on.style.color = theme.muted;
      lines.appendChild(to); lines.appendChild(at); lines.appendChild(on);
      address.appendChild(lines);
      halves.appendChild(letter); halves.appendChild(address);
      face.appendChild(halves);
      return face;
    }

    // Both sides on one sheet. turn(true) shows the back. The side that is turned away can be neither clicked nor reached with the keyboard.
    function sheet(frontFace, backFace, over) {
      ensureStyle();
      var n = el("div", "kpc"), t = el("div", "kpc-turn"), f = el("div", "kpc-side front"), b = el("div", "kpc-side back");
      f.appendChild(frontFace); b.appendChild(backFace);
      t.appendChild(f); t.appendChild(b); n.appendChild(t);
      function turn(to) { t.classList.toggle("over", to); f.inert = to; b.inert = !to; }
      turn(!!over);
      return { node: n, turn: turn, setFront: function (x) { f.replaceChildren(x); }, setBack: function (x) { b.replaceChildren(x); } };
    }

    // ─── what a card is when nobody has made anything of it yet ───────────────────

    // A date as it stands on a card: "Jan 01, 2027"
    function dateWords(d) { return d.toLocaleDateString("en-US", { month: "short", day: "2-digit", year: "numeric" }); }

    lively.identity.postcardArt = {
      THEMES: THEMES, PATTERNS: PATTERNS, STICKERS: STICKERS, STAMPS: STAMPS, LAYOUTS: LAYOUTS, FRAMES: FRAMES, GUTTERS: GUTTERS, PRINTS: PRINTS, INKS: INKS,
      find: find, el: el, icon: icon, tabs: tabs, drawing: drawing, ensureStyle: ensureStyle, wave: function () { return drawing(WAVE); }, picture: picture,
      sticker: sticker, stamp: stamp, place: place, front: front, back: back, sheet: sheet, dateWords: dateWords,
    };

  }); // end module('lively.identity.PostcardArt')
