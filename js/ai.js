/* Blueprint Designer – Qwen-assisted planning.
 * Qwen interprets requests and the browser's plan engine draws and checks layouts.
 */
(() => {
  "use strict";
  const C = window.BPCatalog;
  const K = window.BPCore;
  const FT = K.FT;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, a: 1, an: 1, single: 1, double: 2 };
  const num = (s) => (s == null ? NaN : WORDS[s] ?? Number(s));

  /* ===================== 1. understand the brief ===================== */
  /* ---------- wishes: "office next to the entrance", "bedrooms away from the kitchen" ---------- */
  const ROOM_WORDS = [
    ["entrance", /^(?:main )?(?:entrance|entry|front door)$/], ["foyer", /^(?:foyer|entry hall)$/],
    ["master-bedroom", /^(?:master|main|primary) (?:bed)?room$|^master suite$/], ["guest-bedroom", /^guest (?:bed)?room$/], ["kids-bedroom", /^kids?'?s? (?:bed)?room$/],
    ["bedroom", /^bed ?rooms?$/], ["ensuite", /^en[- ]?suite$/], ["bathroom", /^bath(?:room)?s?$|^toilets?$/],
    ["kitchen", /^kitchen$/], ["dining", /^dining(?: room| area)?$/], ["living", /^(?:living(?: room| area)?|lounge|great room|family room)$/],
    ["home-office", /^(?:home )?office$/], ["study", /^study$/], ["library", /^library$/], ["laundry", /^laundry$/], ["pantry", /^pantry$/],
    ["garage", /^garage$/], ["home-gym", /^gym$/], ["media-room", /^media room$/], ["playroom", /^play ?room$/],
    ["outdoor", /^(?:patio|deck|garden|yard|outdoors?)$/], ["circulation", /^hall(?:way)?$/],
  ];
  const ROOM_PHRASE = "(?:main |master |primary |guest |kids?'?s? |home |front |living |dining |great |family |media |entry |walk-in |en-?)?(?:bed ?rooms?|rooms?|suite|entrance|entry|door|foyer|hall|hallway|en-?suite|bath(?:room)?s?|toilets?|kitchen|dining(?: room| area)?|living(?: room| area)?|lounge|office|study|library|laundry|pantry|garage|gym|playroom|patio|deck|garden|yard|outdoors?)";
  const wishKey = (phrase) => { const p = phrase.trim().replace(/^the\s+/, ""); return (ROOM_WORDS.find(([, re]) => re.test(p)) || [])[0] || null; };
  function parseWishes(t) {
    const out = [];
    const re = new RegExp(`\\b(${ROOM_PHRASE})\\s+(?:should be\\s+|is\\s+|to be\\s+|that is\\s+|placed\\s+)?(next to|beside|adjacent to|connected to|open to|off|near|close to|by|away from|far from|not next to|separate from|apart from)\\s+(?:the\\s+|a\\s+)?(${ROOM_PHRASE})`, "g");
    let m;
    while ((m = re.exec(t))) {
      const a = wishKey(m[1]), b = wishKey(m[3]);
      if (!a || !b || a === b) continue;
      const want = /away|far|not next|separate|apart/.test(m[2]) ? "far-from" : /near|close|by/.test(m[2]) ? "near" : "next-to";
      if (!out.some((w) => w.a === a && w.b === b)) out.push({ a, b, want, source: "you" });
    }
    if (/\bquiet bed ?rooms?\b|\bbed ?rooms? (?:should be |that are )?quiet\b/.test(t)) {
      [["bedroom", "living"], ["bedroom", "kitchen"]].forEach(([a, b]) => { if (!out.some((w) => w.a === a && w.b === b)) out.push({ a, b, want: "far-from", source: "you" }); });
    }
    return out;
  }

  /* ---------- what each requirement word means in the room catalogue ---------- */
  // key -> { label, subs (subtype ids) | cats (categories), zone (front|back|outdoor), sub (subtype to create), re (how people say it) }
  const KEYDEF = {
    bedroom: { label: "bedroom", cats: ["bedroom"] },
    "master-bedroom": { label: "master bedroom", subs: ["master-bedroom"] },
    guest: { label: "guest bedroom", subs: ["guest-bedroom"], sub: "guest-bedroom", re: /\bguest (?:bed ?room|room|suite)s?\b/ },
    kids: { label: "kids’ bedroom", subs: ["kids-bedroom"], sub: "kids-bedroom", re: /\b(?:kids?'?s?|children'?s?|child'?s?) (?:bed ?room|room)s?\b/ },
    nursery: { label: "nursery", subs: ["nursery"], sub: "nursery", re: /\bnursery\b/ },
    bathroom: { label: "bathroom", subs: ["full-bath", "ensuite", "shower-room"] },
    ensuite: { label: "attached bathroom", subs: ["ensuite"], re: /\b(?:en[- ]?suite|attached (?:bath ?rooms?|baths?|toilets?|washrooms?)|master bath(?:room)?|bath ?rooms? attached)\b/ },
    powder: { label: "powder room / guest WC", subs: ["half-bath"], re: /\b(?:half[- ]bath(?:room)?|powder room|guest (?:wc|toilet)|wc)\b/ },
    kitchen: { label: "kitchen", cats: ["kitchen"] },
    island: { label: "island kitchen", subs: ["island-kitchen"], re: /\b(?:kitchen )?island\b/ },
    living: { label: "living room / hall", subs: ["living-room", "great-room", "lounge", "studio-room"] },
    dining: { label: "dining room", subs: ["dining-room"], sub: "dining-room", zone: "front", re: /\bdining(?: room| area| hall)?\b|\bformal dining\b/ },
    drawing: { label: "drawing room", subs: ["drawing-room"], sub: "drawing-room", zone: "front", re: /\bdrawing (?:room|hall)\b/ },
    family: { label: "family room", subs: ["family-room"], sub: "family-room", zone: "front", re: /\bfamily (?:room|lounge)\b/ },
    puja: { label: "puja room", subs: ["puja-room"], sub: "puja-room", zone: "front", re: /\b(?:pooja|puja|mandir|prayer|god|worship)(?: room| area| space| corner)?\b/ },
    office: { label: "home office", subs: ["home-office"], sub: "home-office", zone: "back", re: /\b(?:home office|office(?: room)?|work from home|wfh|workspace)\b/ },
    study: { label: "study", subs: ["study"], sub: "study", zone: "back", re: /\bstudy(?: room)?\b|\bstudies\b/ },
    library: { label: "library", subs: ["library"], sub: "library", zone: "back", re: /\blibrary\b/ },
    laundry: { label: "laundry", subs: ["laundry"], sub: "laundry", zone: "back", re: /\blaundry(?: room)?\b/ },
    utility: { label: "utility / wash area", subs: ["utility-yard", "dry-balcony"], sub: "utility-yard", zone: "outdoor", re: /\b(?:utility(?: area| yard| room)?|wash(?:ing)? area|dry balcony)\b/ },
    storage: { label: "store room", subs: ["storage"], sub: "storage", zone: "front", re: /\b(?:store ?rooms?|storage(?: room)?|stores?)\b/ },
    pantry: { label: "pantry", subs: ["pantry"], sub: "pantry", zone: "front", re: /\bpantry\b/ },
    mudroom: { label: "mudroom", subs: ["mudroom"], sub: "mudroom", zone: "front", re: /\bmud ?room\b/ },
    walkin: { label: "walk-in closet", subs: ["walk-in-closet"], re: /\b(?:walk[- ]?in(?: closet| wardrobe)?|dressing room|dressing area)\b/ },
    servant: { label: "servant room", subs: ["servant-room"], sub: "servant-room", zone: "back", re: /\b(?:servants?'?s? (?:room|quarters?)|maid'?s? room|staff room|help'?s? room)\b/ },
    staircase: { label: "staircase", subs: ["staircase"], sub: "staircase", zone: "front", re: /\b(?:stair ?case|stairs|stairway)\b/ },
    foyer: { label: "entry foyer", subs: ["foyer", "vestibule"], sub: "foyer", zone: "front", re: /\b(?:foyer|entry hall|entrance hall|lobby|vestibule)\b/ },
    gym: { label: "home gym", subs: ["home-gym"], sub: "home-gym", zone: "front", re: /\b(?:gym|workout room|fitness room)\b/ },
    media: { label: "media room", subs: ["media-room"], sub: "media-room", zone: "front", re: /\b(?:media room|home theat(?:er|re)|cinema room|tv room)\b/ },
    playroom: { label: "playroom", subs: ["playroom"], sub: "playroom", zone: "front", re: /\bplay ?room\b/ },
    sunroom: { label: "sunroom", subs: ["sunroom"], sub: "sunroom", zone: "front", re: /\bsun ?room\b/ },
    den: { label: "den", subs: ["den"], sub: "den", zone: "front", re: /\bden\b/ },
    nook: { label: "breakfast nook", subs: ["breakfast-nook"], sub: "breakfast-nook", zone: "front", re: /\bbreakfast (?:nook|area|corner)\b/ },
    balcony: { label: "balcony", subs: ["balcony"], sub: "balcony", zone: "outdoor", re: /\bbalcon(?:y|ies)\b/ },
    verandah: { label: "verandah / sit-out", subs: ["verandah", "porch"], sub: "verandah", zone: "outdoor", re: /\b(?:verandah?s?|sit[- ]?outs?)\b/ },
    porch: { label: "front porch", subs: ["porch"], zone: "porch", re: /\b(?:front )?porch\b/ },
    patio: { label: "patio", subs: ["patio"], sub: "patio", zone: "outdoor", re: /\bpatio\b/ },
    deck: { label: "deck", subs: ["deck"], sub: "deck", zone: "outdoor", re: /\bdeck\b/ },
    garden: { label: "garden", subs: ["garden"], sub: "garden", zone: "outdoor", re: /\b(?:garden|backyard|lawn|(?<!utility |court |wash )yard)\b/ },
    terrace: { label: "terrace", subs: ["terrace"], sub: "terrace", zone: "outdoor", re: /\b(?:open )?terrace\b/ },
    courtyard: { label: "courtyard", subs: ["courtyard"], sub: "courtyard", zone: "outdoor", re: /\b(?:court ?yard|open court|atrium)\b/ },
    garage: { label: "garage", subs: ["single-garage", "double-garage"], re: /\bgarage\b/ },
    carport: { label: "car parking", subs: ["carport", "single-garage", "double-garage"], re: /\b(?:car ?port|car park(?:ing)?|parking(?: space| area)?)\b/ },
  };
  // Words a size or a direction can be attached to (longest first so "master bedroom" wins over "bedroom")
  const ROOM_NAMES = [
    ["master-bedroom", "(?:master|main|primary|parents'?) bed ?room"], ["guest", "guest (?:bed ?)?room"], ["kids", "(?:kids?'?s?|children'?s?) (?:bed ?)?room"],
    ["ensuite", "(?:attached bath(?:room)?|en[- ]?suite)"], ["puja", "(?:pooja|puja|prayer|god) room|mandir|pooja|puja"], ["drawing", "drawing (?:room|hall)"],
    ["living", "living (?:room|hall|area)|hall|lounge|great room"], ["dining", "dining (?:room|area|hall)|dining"], ["kitchen", "(?:open |modular )?kitchen"],
    ["bedroom", "bed ?rooms?"], ["bathroom", "(?:common )?(?:bath ?rooms?|toilets?|washrooms?)"], ["office", "(?:home )?office"], ["study", "study(?: room)?"],
    ["library", "library"], ["laundry", "laundry"], ["utility", "utility(?: area| room)?|wash area"], ["storage", "store ?room|storage"], ["garage", "garage"],
    ["carport", "car ?port|car parking|parking"], ["balcony", "balcony"], ["verandah", "verandah?|sit[- ]?out"], ["staircase", "stair ?case|stairs"],
    ["foyer", "foyer"], ["gym", "gym"], ["family", "family room"], ["servant", "servant'?s? room"], ["garden", "garden|lawn"], ["patio", "patio"], ["terrace", "terrace"], ["courtyard", "court ?yard"],
  ];
  const NAME_RE = ROOM_NAMES.map(([, r]) => r).join("|");
  const nameKey = (phrase) => (ROOM_NAMES.find(([, r]) => new RegExp(`^(?:${r})$`).test(phrase.trim())) || [])[0] || null;
  const DIRS = { "north east": "north-east", "northeast": "north-east", ne: "north-east", "north west": "north-west", northwest: "north-west", nw: "north-west",
    "south east": "south-east", southeast: "south-east", se: "south-east", "south west": "south-west", southwest: "south-west", sw: "south-west",
    north: "north", south: "south", east: "east", west: "west", centre: "centre", center: "centre", middle: "centre", northern: "north", southern: "south", eastern: "east", western: "west" };
  const DIR_RE = "north[- ]?east|north[- ]?west|south[- ]?east|south[- ]?west|northern|southern|eastern|western|north|south|east|west|centre|center|middle|ne|nw|se|sw";
  const dirOf = (s) => DIRS[String(s).toLowerCase().replace(/-/g, " ").trim()] || DIRS[String(s).toLowerCase().replace(/[- ]/g, "")] || null;
  const NEG_RE = /\b(?:no|without|don'?t (?:need|want)|do not (?:need|want)|doesn'?t need|not (?:needed|required|necessary)|skip(?: the)?|exclude|excluding|except(?: for)?|avoid|minus)\s+(?:a |an |any |the )?([a-z' -]{3,40}?)(?=[,.;!?]|\band\b|\bor\b|\bbut\b|$)/g;

  function parseBrief(text, defaults = {}) {
    const raw = String(text || "");
    let t = ` ${raw.toLowerCase().replace(/[“”]/g, '"').replace(/[’‘]/g, "'").replace(/×/g, "x").replace(/\s+/g, " ")} `;
    const b = {
      width: defaults.width || 40, length: defaults.length || 60,
      bedrooms: 2, bathrooms: 2, halfBath: false, garage: 0, carport: false,
      features: new Set(), counts: {}, sizes: {}, zones: [], exclude: new Set(), entranceSide: null,
      ensuiteAll: false, commonBath: false, openPlan: false, style: "standard", strict: Boolean(defaults.strict),
      setbacks: { ...K.plotDefaults({ setbacks: defaults.setbacks }).setbacks },
      understood: [], asked: [], assumed: [], source: "built-in",
    };
    const ask = (item) => { if (!b.asked.some((a) => a.id === item.id)) b.asked.push(item); };
    const ev = (m) => (m ? m.trim().slice(0, 90) : "");

    /* 1. things the person said they DON'T want – removed from the text first, so "no garage" never adds a garage */
    t = t.replace(NEG_RE, (whole, what) => {
      const phrase = what.trim();
      const key = Object.keys(KEYDEF).find((k) => KEYDEF[k].re && KEYDEF[k].re.test(` ${phrase} `)) || nameKey(phrase);
      if (!key) return whole;
      b.exclude.add(key);
      ask({ id: `no-${key}`, kind: "exclude", key, label: `No ${KEYDEF[key]?.label || key}`, evidence: ev(whole) });
      return " ";
    });
    t = t.replace(/\b([a-z]+(?: [a-z]+)?) (?:is|are) not (?:needed|required|necessary)\b/g, (whole, what) => {
      const key = Object.keys(KEYDEF).find((k) => KEYDEF[k].re && KEYDEF[k].re.test(` ${what} `)) || nameKey(what);
      if (!key) return whole;
      b.exclude.add(key);
      ask({ id: `no-${key}`, kind: "exclude", key, label: `No ${KEYDEF[key]?.label || key}`, evidence: ev(whole) });
      return " ";
    });

    /* 2. entrance / facing direction ("east facing house", "main door on the north") */
    const face = t.match(new RegExp(`\\b(north|south|east|west)[- ]facing\\b(?:\\s+(?:house|home|plot|site|villa|property|entrance|door))?|\\b(?:main )?(?:entrance|entry|front door|main door|main gate|gate|house|home|plot)\\s+(?:should\\s+|must\\s+|will\\s+)?(?:be\\s+|is\\s+)?(?:facing|faces|on|at|towards?|to|in)\\s+(?:the\\s+)?(north|south|east|west)(?:ern)?(?:\\s+side)?\\b`));
    if (face) {
      b.entranceSide = face[1] || face[2];
      ask({ id: "entrance", kind: "entrance", side: b.entranceSide, label: `Main entrance on the ${b.entranceSide} side`, evidence: ev(face[0]) });
      t = t.replace(face[0], " ");
    }

    /* 3. room sizes ("kitchen 10x12", "12 x 14 master bedroom") – found before the plot so they're never mistaken for it */
    const dimRe = "(\\d{1,2}(?:\\.\\d)?)\\s*(?:ft|feet|foot|')?\\s*(?:x|by|\\*)\\s*(\\d{1,2}(?:\\.\\d)?)\\s*(?:ft|feet|foot|')?";
    const sizeAfter = new RegExp(`\\b(${NAME_RE})\\s*(?:of|:|-|–|with|measuring|size|sized|around|about|approx\\.?|approximately|=)?\\s*(?:size\\s*)?${dimRe}(?!\\s*(?:plot|site|land))`, "g");
    const sizeBefore = new RegExp(`${dimRe}\\s+(?:sq\\.?\\s*ft\\s+)?(${NAME_RE})\\b`, "g");
    const setSize = (key, w, l, whole) => {
      if (!key || !(w >= 3 && w <= 80 && l >= 3 && l <= 80)) return;
      b.sizes[key] = [w, l];
      ask({ id: `size-${key}`, kind: "size", key, w, l, label: `${cap(KEYDEF[key]?.label || key)} about ${w} × ${l} ft`, evidence: ev(whole) });
    };
    t = t.replace(sizeAfter, (whole, name, w, l) => { const k = nameKey(name); if (!k) return whole; setSize(k, +w, +l, whole); return ` ${name} `; });
    t = t.replace(sizeBefore, (whole, w, l, name) => { const k = nameKey(name); if (!k) return whole; setSize(k, +w, +l, whole); return ` ${name} `; });

    /* 4. plot size: dimensions next to "plot/site/land", or the first remaining pair */
    const plotRe = new RegExp(`(?:\\b(?:plot|site|land|lot)\\s*(?:size|of|is|area|measuring|:)?\\s*(?:of\\s*)?${dimRe.replace(/\\d\{1,2\}/g, "\\d{2,3}")})|(?:${dimRe.replace(/\\d\{1,2\}/g, "\\d{2,3}")}\\s*(?:plot|site|land|lot)?)`);
    const pm = t.match(plotRe);
    if (pm) {
      const w = +(pm[1] || pm[3]), l = +(pm[2] || pm[4]);
      if (w && l) {
        b.width = clamp(w, 15, 200); b.length = clamp(l, 15, 200);
        ask({ id: "plot", kind: "plot", label: `${b.width} × ${b.length} ft plot`, evidence: ev(pm[0]) });
        t = t.replace(pm[0], " ");
      }
    } else b.assumed.push(`your current ${b.width} × ${b.length} ft plot`);

    /* 5. directions for rooms ("kitchen in the south-east", "pooja room north-east corner", "master bedroom on the south west") */
    const zoneRe = new RegExp(`\\b(${NAME_RE})\\s+(?:should\\s+be\\s+|must\\s+be\\s+|to\\s+be\\s+|is\\s+|placed\\s+|located\\s+|positioned\\s+)?(?:in|on|at|towards?|facing|to)?\\s*(?:the\\s+)?(${DIR_RE})(?:\\s+(?:corner|side|part|direction|zone|end))?\\b`, "g");
    t = t.replace(zoneRe, (whole, name, dir) => {
      const k = nameKey(name), z = dirOf(dir);
      if (!k || !z) return whole;
      if (!b.zones.some((x) => x.key === k)) {
        b.zones.push({ key: k, zone: z });
        ask({ id: `zone-${k}`, kind: "zone", key: k, zone: z, label: `${cap(KEYDEF[k]?.label || k)} in the ${z}`, evidence: ev(whole) });
      }
      return ` ${name} `;
    });

    /* 6. counts */
    if (/\bstudio\b/.test(t) && !/\bstudio (?:room|apartment with)/.test(t)) { b.bedrooms = 0; b.bathrooms = 1; ask({ id: "studio", kind: "count", cat: "bedroom", n: 0, label: "Studio (no separate bedroom)", evidence: "studio" }); }
    const bed = t.match(/\b(\d|one|two|three|four|five|six)\s*(?:-|\s)?(?:bed ?(?:room)?s?|br|bhk|rk)\b/);
    let bedsGiven = false;
    if (bed) {
      b.bedrooms = clamp(num(bed[1]), 0, 6); bedsGiven = true;
      if (/rk\b/.test(bed[0])) b.bedrooms = 0;
      ask({ id: "beds", kind: "count", cat: "bedroom", n: b.bedrooms, label: `${b.bedrooms} bedroom${b.bedrooms === 1 ? "" : "s"}`, evidence: ev(bed[0]) });
    }
    const bath = t.match(/\b(\d(?:\.5)?|one|two|three|four|five)\s*(?:-|\s)?(?:full |common |attached )?(?:bath ?(?:room)?s?|toilets?|washrooms?|ba)\b/);
    if (/\b(?:all|every|each)\s+(?:the\s+)?bed ?rooms?\b[^.;]{0,40}\battached\b|\battached\s+(?:bath ?rooms?|baths?|toilets?|washrooms?)\s+(?:for|in|to|with)\s+(?:all|every|each)\b|\bbed ?rooms\s+(?:with|having|each with)\s+(?:an?\s+)?attached\b|\b(?:all|every)\s+bed ?rooms?\s+(?:are\s+)?(?:with\s+)?(?:en[- ]?suite|attached)\b|\b(?:bhk|bed ?rooms)\s*(?:,|with|having|each with|-)\s*(?:all\s+)?attached\s+(?:bath ?rooms|baths|toilets|washrooms)\b/.test(t) || (/\battached\s+(?:bath ?rooms|baths|toilets|washrooms)\b/.test(t) && !/\b(?:master|main|primary|parents'?)\s+bed ?room\s+(?:with\s+)?(?:an?\s+)?attached/.test(t))) b.ensuiteAll = true;
    if (/\bcommon (?:bath ?room|toilet|washroom)\b/.test(t)) b.commonBath = true;
    if (bath) {
      const n = parseFloat(num(bath[1]));
      b.bathrooms = clamp(Math.floor(n), 1, 6);
      if (b.ensuiteAll && /common/.test(bath[0])) { b.commonBath = true; b.bathrooms = clamp(Math.max(1, b.bedrooms) + Math.floor(n), 1, 8); }
      if (n % 1) b.halfBath = true;
      ask({ id: "baths", kind: "count", cat: "bathroom", n: b.bathrooms, label: `${b.bathrooms} bathroom${b.bathrooms === 1 ? "" : "s"}`, evidence: ev(bath[0]) });
    } else if (b.ensuiteAll) {
      b.bathrooms = Math.max(1, b.bedrooms) + (b.commonBath ? 1 : 0);
      ask({ id: "baths", kind: "count", cat: "bathroom", n: b.bathrooms, label: `${b.bathrooms} bathrooms (an attached one for each bedroom${b.commonBath ? " + a common one" : ""})`, evidence: "attached bathrooms" });
    } else if (bedsGiven) { b.bathrooms = clamp(Math.ceil(b.bedrooms / 2), 1, 4); b.assumed.push(`${b.bathrooms} bathroom${b.bathrooms === 1 ? "" : "s"} for ${b.bedrooms} bedroom${b.bedrooms === 1 ? "" : "s"}`); }
    else b.assumed.push("2 bedrooms and 2 bathrooms");
    if (!bedsGiven && !/\bstudio\b/.test(t) && bath) b.assumed.push(`${b.bedrooms} bedrooms`);
    if (b.ensuiteAll) ask({ id: "ensuite-all", kind: "ensuite", all: true, label: "An attached bathroom for every bedroom", evidence: "attached" });

    /* 7. rooms and features */
    if (/\b(?:double|two[- ]car|2[- ]car)\s+garage\b/.test(t)) { b.garage = 2; ask({ id: "room-garage", kind: "room", key: "garage", n: 1, label: "Double garage", evidence: "double garage" }); }
    else if (KEYDEF.garage.re.test(t)) { b.garage = 1; ask({ id: "room-garage", kind: "room", key: "garage", n: 1, label: "Garage", evidence: "garage" }); }
    else if (KEYDEF.carport.re.test(t)) { b.carport = true; ask({ id: "room-carport", kind: "room", key: "carport", n: 1, label: "Car parking", evidence: ev(t.match(KEYDEF.carport.re)[0]) }); }
    Object.entries(KEYDEF).forEach(([key, def]) => {
      if (!def.re || key === "garage" || key === "carport" || b.exclude.has(key)) return;
      const m = t.match(def.re);
      if (!m) return;
      if (key === "ensuite") { b.features.add("ensuite"); if (!b.ensuiteAll) ask({ id: "ensuite", kind: "ensuite", all: false, label: "Attached bathroom for the master bedroom", evidence: ev(m[0]) }); return; }
      const cnt = t.match(new RegExp(`\\b(\\d|two|three|four)\\s+(?:separate\\s+|small\\s+|large\\s+|big\\s+)?(?:${def.re.source})`));
      const n = cnt ? clamp(num(cnt[1]), 1, 4) : 1;
      b.features.add(key);
      if (n > 1) b.counts[key] = n;
      if (key === "island") { ask({ id: "island", kind: "room", key, n: 1, label: "Kitchen island", evidence: ev(m[0]) }); return; }
      ask({ id: `room-${key}`, kind: "room", key, n, label: `${n > 1 ? n + " × " : ""}${cap(def.label)}`, evidence: ev((cnt || m)[0]) });
    });
    // sizes and directions also mean "I want this room"
    [...Object.keys(b.sizes), ...b.zones.map((z) => z.key)].forEach((k) => { if (KEYDEF[k]?.sub && !b.exclude.has(k)) b.features.add(k); });
    if (/\b(?:open[- ]?plan|open[- ]?concept|open kitchen|kitchen open to)\b/.test(t)) { b.openPlan = true; ask({ id: "open", kind: "open", label: "Open-plan kitchen and living", evidence: "open plan" }); }
    if (/\b(?:compact|small|tiny|budget|low[- ]cost|affordable)\b/.test(t)) { b.style = "compact"; b.understood.push("compact"); }
    if (/\b(?:spacious|large|luxury|luxurious|big|premium|lavish)\b/.test(t)) { b.style = "spacious"; b.understood.push("spacious"); }
    const sb = t.match(/\bsetbacks? (?:of )?(\d{1,2})\s*(?:ft|feet|')?/);
    if (sb) { const v = +sb[1]; b.setbacks = { north: v, south: v, east: v, west: v }; ask({ id: "setbacks", kind: "setback", label: `${v} ft setbacks`, evidence: ev(sb[0]) }); }
    ["north", "south", "east", "west"].forEach((k) => {
      const m = t.match(new RegExp(`\\b${k}(?:ern)?\\s+setback\\s*(?:of)?\\s*(\\d{1,2})`));
      if (m) { b.setbacks[k] = +m[1]; ask({ id: `setback-${k}`, kind: "setback", label: `${cap(k)} setback ${m[1]} ft`, evidence: ev(m[0]) }); }
    });
    if (b.halfBath) b.features.add("powder");
    if (b.features.has("powder")) b.halfBath = true;
    b.adjacency = parseWishes(t);
    const NEEDS = { "home-office": "office", study: "study", library: "library", laundry: "laundry", pantry: "pantry", "home-gym": "gym", "media-room": "media", playroom: "playroom", foyer: "foyer", "guest-bedroom": "guest", "kids-bedroom": "kids", ensuite: "ensuite", dining: "dining", "puja-room": "puja", "drawing-room": "drawing", staircase: "staircase" };
    b.adjacency.forEach((w) => [w.a, w.b].forEach((k) => { if (NEEDS[k] && !b.exclude.has(NEEDS[k])) b.features.add(NEEDS[k]); if (k === "garage" && !b.garage && !b.exclude.has("garage")) b.garage = 1; }));
    b.adjacency.forEach((w) => ask({ id: `wish-${w.a}-${w.want}-${w.b}`, kind: "wish", wish: w, label: wishLabel(w), evidence: wishLabel(w).toLowerCase() }));
    b.understood = [...b.asked.map((a) => a.label.toLowerCase()), ...b.understood];
    return b;
  }
  const cap = (s) => String(s).charAt(0).toUpperCase() + String(s).slice(1);

  /* ---------- merge what Qwen understood (already checked by the server for evidence) ---------- */
  const QWEN_KEY = { bedroom: "bedroom", "master-bedroom": "master-bedroom", "guest-bedroom": "guest", "kids-bedroom": "kids", nursery: "nursery", bathroom: "bathroom", ensuite: "ensuite",
    "powder-room": "powder", kitchen: "kitchen", dining: "dining", living: "living", "drawing-room": "drawing", "family-room": "family", "puja-room": "puja", study: "study", "home-office": "office",
    library: "library", laundry: "laundry", utility: "utility", "store-room": "storage", pantry: "pantry", "walk-in-closet": "walkin", "servant-room": "servant", staircase: "staircase", foyer: "foyer",
    "home-gym": "gym", "media-room": "media", playroom: "playroom", balcony: "balcony", verandah: "verandah", porch: "porch", patio: "patio", deck: "deck", garden: "garden", terrace: "terrace",
    courtyard: "courtyard", garage: "garage", carport: "carport", sunroom: "sunroom", "breakfast-nook": "nook" };
  function mergeQwen(b, q) {
    const added = [];
    const tag = (item) => { item.by = "Qwen"; return item; };
    if (q.plot && !b.asked.some((a) => a.kind === "plot")) {
      b.width = clamp(Math.round(q.plot.width), 15, 200); b.length = clamp(Math.round(q.plot.length), 15, 200);
      b.asked.push(tag({ id: "plot", kind: "plot", label: `${b.width} × ${b.length} ft plot`, evidence: q.plot.evidence }));
      b.assumed = b.assumed.filter((a) => !/plot/.test(a)); added.push("plot size");
    }
    if (q.bedrooms && !b.asked.some((a) => a.id === "beds")) {
      b.bedrooms = clamp(q.bedrooms.count, 0, 6);
      b.asked.push(tag({ id: "beds", kind: "count", cat: "bedroom", n: b.bedrooms, label: `${b.bedrooms} bedroom${b.bedrooms === 1 ? "" : "s"}`, evidence: q.bedrooms.evidence }));
      b.assumed = b.assumed.filter((a) => !/bedroom/.test(a)); added.push("bedrooms");
    }
    if (q.bathrooms && !b.asked.some((a) => a.id === "baths")) {
      b.bathrooms = clamp(Math.floor(q.bathrooms.count), 1, 6); if (q.bathrooms.count % 1) b.halfBath = true;
      b.asked.push(tag({ id: "baths", kind: "count", cat: "bathroom", n: b.bathrooms, label: `${b.bathrooms} bathroom${b.bathrooms === 1 ? "" : "s"}`, evidence: q.bathrooms.evidence }));
      b.assumed = b.assumed.filter((a) => !/bathroom/.test(a)); added.push("bathrooms");
    }
    (q.exclude || []).forEach((x) => {
      const k = QWEN_KEY[x.type]; if (!k || b.exclude.has(k)) return;
      b.exclude.add(k); b.features.delete(k);
      b.asked.push(tag({ id: `no-${k}`, kind: "exclude", key: k, label: `No ${KEYDEF[k]?.label || k}`, evidence: x.evidence })); added.push(`no ${k}`);
    });
    (q.rooms || []).forEach((r) => {
      const k = QWEN_KEY[r.type]; if (!k || b.exclude.has(k)) return;
      if (k === "ensuite") {
        b.features.add("ensuite");
        if (r.attachedTo === "every-bedroom" && !b.ensuiteAll) { b.ensuiteAll = true; b.asked.push(tag({ id: "ensuite-all", kind: "ensuite", all: true, label: "An attached bathroom for every bedroom", evidence: r.evidence })); added.push("attached bathrooms"); }
        else if (!b.asked.some((a) => a.kind === "ensuite")) { b.asked.push(tag({ id: "ensuite", kind: "ensuite", all: false, label: "Attached bathroom for the master bedroom", evidence: r.evidence })); added.push("en-suite"); }
      } else if (k === "garage") { if (!b.garage) { b.garage = 1; b.asked.push(tag({ id: "room-garage", kind: "room", key: k, n: 1, label: "Garage", evidence: r.evidence })); added.push("garage"); } }
      else if (k === "carport") { if (!b.carport && !b.garage) { b.carport = true; b.asked.push(tag({ id: "room-carport", kind: "room", key: k, n: 1, label: "Car parking", evidence: r.evidence })); added.push("parking"); } }
      else if (k === "bedroom" && r.count && !b.asked.some((a) => a.id === "beds")) { b.bedrooms = clamp(r.count, 0, 6); b.asked.push(tag({ id: "beds", kind: "count", cat: "bedroom", n: b.bedrooms, label: `${b.bedrooms} bedrooms`, evidence: r.evidence })); }
      else if (k === "bathroom" && r.count && !b.asked.some((a) => a.id === "baths")) { b.bathrooms = clamp(r.count, 1, 6); b.asked.push(tag({ id: "baths", kind: "count", cat: "bathroom", n: b.bathrooms, label: `${b.bathrooms} bathrooms`, evidence: r.evidence })); }
      else if (KEYDEF[k]?.sub && !b.features.has(k)) {
        b.features.add(k); if (r.count > 1) b.counts[k] = clamp(r.count, 1, 4);
        b.asked.push(tag({ id: `room-${k}`, kind: "room", key: k, n: b.counts[k] || 1, label: `${(b.counts[k] || 1) > 1 ? b.counts[k] + " × " : ""}${cap(KEYDEF[k].label)}`, evidence: r.evidence })); added.push(k);
      } else if (k === "powder" && !b.halfBath) { b.halfBath = true; b.features.add("powder"); b.asked.push(tag({ id: "room-powder", kind: "room", key: k, n: 1, label: "Powder room", evidence: r.evidence })); }
      if (r.widthFt && r.lengthFt && !b.sizes[k]) { b.sizes[k] = [r.widthFt, r.lengthFt]; b.asked.push(tag({ id: `size-${k}`, kind: "size", key: k, w: r.widthFt, l: r.lengthFt, label: `${cap(KEYDEF[k]?.label || k)} about ${r.widthFt} × ${r.lengthFt} ft`, evidence: r.evidence })); added.push(`${k} size`); }
      if (r.zone && !b.zones.some((z) => z.key === k)) { b.zones.push({ key: k, zone: r.zone }); b.asked.push(tag({ id: `zone-${k}`, kind: "zone", key: k, zone: r.zone, label: `${cap(KEYDEF[k]?.label || k)} in the ${r.zone}`, evidence: r.evidence })); added.push(`${k} position`); }
    });
    if (q.entranceSide && !b.entranceSide) { b.entranceSide = q.entranceSide.side; b.asked.push(tag({ id: "entrance", kind: "entrance", side: b.entranceSide, label: `Main entrance on the ${b.entranceSide} side`, evidence: q.entranceSide.evidence })); added.push("entrance side"); }
    if (q.openPlan?.value && !b.openPlan) { b.openPlan = true; b.asked.push(tag({ id: "open", kind: "open", label: "Open-plan kitchen and living", evidence: q.openPlan.evidence })); }
    if (q.style && b.style === "standard") b.style = q.style.value;
    if (q.setbacks) ["north", "south", "east", "west"].forEach((k) => { if (Number.isFinite(q.setbacks[k])) b.setbacks[k] = clamp(q.setbacks[k], 0, 40); });
    const KEYS = new Set(ROOM_WORDS.map(([k]) => k).concat(["puja-room", "drawing-room", "staircase", "utility"]));
    (q.adjacency || []).forEach((w) => {
      if (!KEYS.has(w.a) || !KEYS.has(w.b) || b.adjacency.some((x) => x.a === w.a && x.b === w.b)) return;
      const wish = { a: w.a, b: w.b, want: w.want, source: "you" };
      b.adjacency.push(wish);
      b.asked.push(tag({ id: `wish-${w.a}-${w.want}-${w.b}`, kind: "wish", wish, label: wishLabel(wish), evidence: w.evidence })); added.push("room relationship");
    });
    b.understood = b.asked.map((a) => a.label.toLowerCase());
    return added;
  }

  /* ---------- does a layout do what was asked? ---------- */
  const roomIs = (room, key) => {
    const d = KEYDEF[key]; const sub = room.subtype, cat = C.categoryOf(room);
    if (!d) return sub === key || cat === key;
    return (d.subs && d.subs.includes(sub)) || (d.cats && d.cats.includes(cat));
  };
  function zoneOf(room, W, L) {
    const R = K.ftRect(room), cx = (R.x + R.w / 2) / W, cy = (R.y + R.h / 2) / L;
    return { cx, cy };
  }
  function inZone(room, zone, W, L) {
    const { cx, cy } = zoneOf(room, W, L);
    const n = cy < 0.5, s = cy > 0.5, e = cx > 0.5, w = cx < 0.5;
    return { north: n, south: s, east: e, west: w, "north-east": n && e, "north-west": n && w, "south-east": s && e, "south-west": s && w,
      centre: cx > 0.3 && cx < 0.7 && cy > 0.3 && cy < 0.7 }[zone];
  }
  const SIDE_DIR = { top: "north", bottom: "south", left: "west", right: "east" };
  function checkBrief(rooms, brief) {
    const W = brief.width, L = brief.length;
    const label = (r) => `${r.name} (${Math.round(r.w * FT)} × ${Math.round(r.h * FT)} ft)`;
    return brief.asked.map((a) => {
      const res = (status, detail = "") => ({ id: a.id, label: a.label, status, detail, by: a.by || "you", evidence: a.evidence });
      switch (a.kind) {
        case "plot": return res("met");
        case "setback": return res("met");
        case "count": {
          const got = rooms.filter((r) => (a.cat === "bedroom" ? C.categoryOf(r) === "bedroom" : ["full-bath", "ensuite", "shower-room"].includes(r.subtype))).length;
          return got === a.n ? res("met") : res("unmet", `this layout has ${got}`);
        }
        case "room": {
          const got = rooms.filter((r) => roomIs(r, a.key)).length;
          if (a.key === "garage" || a.key === "carport") return got ? res("met") : res("unmet", "left out – not enough room on the plot");
          if (a.key === "island") return rooms.some((r) => r.subtype === "island-kitchen") ? res("met") : res("unmet", "the kitchen has no island");
          if (a.key === "dining" && !got && rooms.some((r) => r.subtype === "great-room")) return res("partly", "dining is part of the great room");
          if (!got && ["guest", "kids", "nursery"].includes(a.key)) {
            const special = brief.asked.filter((x) => x.kind === "room" && ["guest", "kids", "nursery"].includes(x.key)).length;
            if (special > Math.max(0, brief.bedrooms - 1)) return res("unmet", `you asked for ${brief.bedrooms} bedroom${brief.bedrooms === 1 ? "" : "s"} in total – ask for ${1 + special} to fit this one too`);
          }
          return got >= a.n ? res("met") : got ? res("partly", `${got} of ${a.n}`) : res("unmet", "left out – not enough room on the plot");
        }
        case "ensuite": {
          const beds = rooms.filter((r) => C.categoryOf(r) === "bedroom");
          const withBath = beds.filter((bd) => rooms.some((r) => r.subtype === "ensuite" && (K.sharedSpan(r, bd)?.len || 0) >= 2.5));
          if (a.all) return withBath.length === beds.length && beds.length ? res("met") : withBath.length ? res("partly", `${withBath.length} of ${beds.length} bedrooms`) : res("unmet", "no attached bathrooms");
          return withBath.length ? res("met") : res("unmet", "no attached bathroom");
        }
        case "size": {
          const cands = rooms.filter((r) => roomIs(r, a.key));
          if (!cands.length) return res("unmet", "room not in this layout");
          const best = cands.map((r) => {
            const w = r.w * FT, h = r.h * FT;
            const err = Math.min(Math.abs(w - a.w) + Math.abs(h - a.l), Math.abs(w - a.l) + Math.abs(h - a.w));
            return { r, err, areaErr: Math.abs(w * h - a.w * a.l) / (a.w * a.l) };
          }).sort((p, q) => p.err - q.err)[0];
          if (best.err <= 3) return res("met", label(best.r));
          if (best.areaErr <= 0.2) return res("partly", `similar area, different shape: ${label(best.r)}`);
          return res("unmet", `got ${label(best.r)}`);
        }
        case "zone": {
          const cands = rooms.filter((r) => roomIs(r, a.key));
          if (!cands.length) return res("unmet", "room not in this layout");
          return cands.some((r) => inZone(r, a.zone, W, L)) ? res("met") : res("unmet", `${cands[0].name} ended up elsewhere`);
        }
        case "entrance": {
          const e = K.mainEntrances(rooms)[0];
          if (!e) return res("unmet", "no main entrance");
          const side = SIDE_DIR[e.o.side];
          return side === a.side ? res("met") : res("unmet", `the entrance is on the ${side}`);
        }
        case "exclude": return rooms.some((r) => roomIs(r, a.key)) ? res("unmet", "it’s in this layout") : res("met");
        case "open": return rooms.some((r) => r.subtype === "great-room") || rooms.some((r) => r.subtype?.includes("kitchen") && r.openings.some((o) => o.kind === "opening")) ? res("met") : res("unmet", "kitchen is closed off");
        case "wish": { const w = wishResult(rooms, a.wish); return w.status === "met" ? res("met") : w.status === "n/a" ? res("unmet", w.detail) : res("unmet", w.detail); }
        default: return res("met");
      }
    });
  }

  /* ===================== 2. decide the rooms ===================== */
  // Lower priority rooms are dropped first if the plot is too small. Rooms the person asked for outrank AI extras.
  const PRIORITY = { "master-bedroom": 10, "living-room": 10, "great-room": 10, kitchen: 10, "island-kitchen": 10, "galley-kitchen": 10, "full-bath": 9, foyer: 4, bedroom: 9, "kids-bedroom": 8, "guest-bedroom": 7, nursery: 7, ensuite: 8,
    "dining-room": 6, "half-bath": 5, "single-garage": 6, "double-garage": 6, carport: 5, "home-office": 6, study: 5, laundry: 5, "walk-in-closet": 4, pantry: 3, mudroom: 2, storage: 2, library: 2, "home-gym": 3, "media-room": 3, playroom: 3, "family-room": 4, "breakfast-nook": 3,
    "puja-room": 6, "drawing-room": 5, staircase: 7, "servant-room": 4, sunroom: 3, den: 3 };
  const prio = (it) => (it.essential ? 10 : it.asked ? Math.max(8.5, PRIORITY[it.sub] ?? 5) : it.improv ? Math.min(2, PRIORITY[it.sub] ?? 2) : PRIORITY[it.sub] ?? 5);
  const SIZE_KEY_FOR = (sub) => Object.keys(KEYDEF).find((k) => KEYDEF[k].sub === sub) || null;

  function program(brief, variant) {
    const f = brief.features, ex = brief.exclude || new Set(), strict = brief.strict;
    const improv = [];
    const size = (key) => (brief.sizes && brief.sizes[key]) || null;
    const back = [], front = [], outdoorBack = [];
    const want = (key) => f.has(key) && !ex.has(key);

    /* bedrooms – each with its own attached bathroom when asked ("all bedrooms with attached bathrooms") */
    const beds = [];
    if (brief.bedrooms >= 1) beds.push({ sub: "master-bedroom", name: brief.bedrooms === 1 ? "Bedroom" : "Master bedroom", key: "master", asked: true, essential: true, size: size("master-bedroom") || size("bedroom") });
    const special = [];
    if (want("guest")) special.push("guest-bedroom");
    if (want("kids")) special.push("kids-bedroom");
    if (want("nursery")) special.push("nursery");
    for (let i = 1; i < brief.bedrooms; i++) {
      const sub = special[i - 1] || "bedroom";
      const k = { "guest-bedroom": "guest", "kids-bedroom": "kids", nursery: "nursery" }[sub];
      beds.push({ sub, name: special[i - 1] ? C.SUBTYPES[sub].label : `Bedroom ${i + 1}`, key: `bed${i + 1}`, asked: true, size: (k && size(k)) || size("bedroom") });
    }
    // bathrooms: attached ones first, then common ones
    let baths = brief.bathrooms;
    let ensuites = 0;
    if (brief.bedrooms >= 1) {
      if (brief.ensuiteAll) ensuites = Math.min(beds.length, baths - (brief.commonBath && baths > beds.length ? 1 : 0));
      else if (f.has("ensuite") && !ex.has("ensuite")) ensuites = baths >= 2 || brief.bedrooms === 1 ? 1 : 0;
      else if (!strict && !ex.has("ensuite") && brief.bedrooms >= 2 && baths >= 2) { ensuites = 1; improv.push({ name: "En-suite bathroom", why: "one of your bathrooms is attached to the master bedroom" }); }
    }
    ensuites = Math.max(0, Math.min(ensuites, beds.length, baths));
    let common = baths - ensuites;
    if (brief.bedrooms === 0) common = Math.max(1, common);
    const ensuiteSize = size("ensuite");
    const groups = beds.map((bd, i) => {
      const g = [bd];
      if (i < ensuites) g.push({ sub: "ensuite", name: beds.length === 1 || i === 0 ? "En-suite" : `En-suite ${i + 1}`, attach: bd.key, asked: !improv.some((x) => x.name === "En-suite bathroom"), size: ensuiteSize || size("bathroom") });
      if (i === 0 && want("walkin")) g.push({ sub: "walk-in-closet", name: "Walk-in closet", attach: bd.key, asked: true });
      return g;
    });
    const commonBaths = Array.from({ length: common }, (_, i) => ({ sub: "full-bath", name: common === 1 ? (ensuites ? "Common bathroom" : "Bathroom") : `Bathroom ${i + 1}`, essential: i === 0, asked: true, size: size("bathroom") }));
    const masterGroup = groups.shift() || [];
    const others = [];
    groups.forEach((g, i) => { others.push(...g); if (i === 0 && commonBaths.length) others.push(commonBaths.shift()); });
    if (!masterGroup.length && commonBaths.length) others.push(commonBaths.shift());
    others.push(...commonBaths);
    const work = [];
    const addN = (list, key, sub, name) => {
      const n = brief.counts?.[key] || 1;
      for (let i = 0; i < n; i++) list.push({ sub, name: n > 1 ? `${name} ${i + 1}` : name, asked: true, size: size(key) });
    };
    if (want("office")) addN(work, "office", "home-office", "Home office");
    if (want("study")) addN(work, "study", "study", "Study");
    if (want("library")) addN(work, "library", "library", "Library");
    if (want("laundry")) addN(work, "laundry", "laundry", "Laundry");
    if (want("servant")) addN(work, "servant", "servant-room", "Servant room");

    if (variant === "split" && masterGroup.length) back.push(...work, ...others, ...masterGroup);
    else back.push(...masterGroup, ...others, ...work);

    /* shared rooms at the front */
    const open = brief.openPlan || (variant === "open" && !(want("dining") && strict));
    if (want("foyer")) front.push({ sub: "foyer", name: "Entry foyer", entrance: true, asked: true, size: size("foyer") });
    else if (!strict && !ex.has("foyer") && variant === "classic" && brief.style !== "compact" && brief.bedrooms > 0) { front.push({ sub: "foyer", name: "Entry foyer", entrance: true, improv: true }); improv.push({ name: "Entry foyer", why: "a small lobby inside the front door (Classic style)" }); }
    if (brief.bedrooms === 0) front.push({ sub: "living-room", name: "Studio living", entrance: !front.length, essential: true, size: size("living") });
    else if (open) {
      front.push({ sub: "great-room", name: "Great room", entrance: !front.length, essential: true, size: size("living") });
      if (!brief.openPlan && !strict) improv.push({ name: "Great room", why: "living and dining in one open space (Open-plan style)" });
      if (want("dining")) front.push({ sub: "dining-room", name: "Dining room", open: true, asked: true, size: size("dining") });
    } else {
      front.push({ sub: "living-room", name: "Living room", entrance: !front.length, essential: true, size: size("living") });
      if (want("dining")) front.push({ sub: "dining-room", name: "Dining room", open: true, asked: true, size: size("dining") });
      else if (!strict && !ex.has("dining") && brief.style !== "compact") { front.push({ sub: "dining-room", name: "Dining room", open: true, improv: true }); improv.push({ name: "Dining room", why: "a dining area open to the living room and kitchen" }); }
    }
    if (want("drawing")) addN(front, "drawing", "drawing-room", "Drawing room");
    if (want("family")) addN(front, "family", "family-room", "Family room");
    const islandKitchen = want("island") || (open && !strict && brief.style !== "compact");
    if (islandKitchen && !want("island") && open) improv.push({ name: "Island kitchen", why: "the open plan uses a kitchen with an island" });
    front.push({ sub: islandKitchen ? "island-kitchen" : "kitchen", name: "Kitchen", open, essential: true, size: size("kitchen") });
    if (want("nook")) front.push({ sub: "breakfast-nook", name: "Breakfast nook", open: true, asked: true });
    if (want("pantry")) addN(front, "pantry", "pantry", "Pantry");
    if (want("puja")) addN(front, "puja", "puja-room", "Puja room");
    if (brief.halfBath && !ex.has("powder")) front.push({ sub: "half-bath", name: "Powder room", asked: true });
    if (want("staircase")) front.push({ sub: "staircase", name: "Staircase", asked: true, size: size("staircase") });
    [["gym", "home-gym", "Home gym"], ["media", "media-room", "Media room"], ["playroom", "playroom", "Playroom"], ["storage", "storage", "Store room"],
      ["mudroom", "mudroom", "Mudroom"], ["sunroom", "sunroom", "Sunroom"], ["den", "den", "Den"]].forEach(([k, sub, name]) => { if (want(k)) addN(front, k, sub, name); });
    const garage = brief.garage === 2 && !ex.has("garage") ? { sub: "double-garage", name: "Garage", asked: true } : brief.garage === 1 && !ex.has("garage") ? { sub: "single-garage", name: "Garage", asked: true }
      : brief.carport && !ex.has("carport") ? { sub: "carport", name: "Car parking", asked: true } : null;
    if (garage) { if (variant === "split") front.unshift(garage); else front.push(garage); }

    /* outdoor spaces */
    [["patio", "patio", "Patio"], ["deck", "deck", "Deck"], ["garden", "garden", "Garden"], ["balcony", "balcony", "Balcony"], ["terrace", "terrace", "Terrace"],
      ["verandah", "verandah", "Sit-out"], ["courtyard", "courtyard", "Courtyard"], ["utility", "utility-yard", "Utility / wash area"]].forEach(([k, sub, name]) => { if (want(k)) addN(outdoorBack, k, sub, name); });
    const anyOutdoor = outdoorBack.some((o) => C.SUBTYPES[o.sub].category === "outdoor");
    if (!anyOutdoor && !strict && brief.style !== "compact" && !ex.has("patio") && !ex.has("garden")) { outdoorBack.push({ sub: "patio", name: "Patio", improv: true }); improv.push({ name: "Patio", why: "an outdoor space off the living area" }); }
    return { back, front, outdoorBack, porch: want("porch"), improv };
  }

  /* ===================== 3. place the rooms ===================== */
  const scale = (style) => (style === "compact" ? 0.85 : style === "spacious" ? 1.2 : 1);

  // Give each room a width in a row of the given depth; drops low-priority rooms if needed
  function fitRow(items, rowWidth, depth, style, dropped) {
    const list = items.map((it) => {
      const sub = C.SUBTYPES[it.sub];
      const area = it.size ? (it.size[0] / FT) * (it.size[1] / FT) : sub.size[0] * sub.size[1] * scale(style);
      const desired = Math.max(2, area / depth);
      const min = Math.max(2, Math.ceil(sub.minWidth / FT), Math.ceil(sub.minArea / (depth * FT * FT)));
      return { ...it, desired: Math.max(desired, min), min, max: it.size && it.asked ? Math.max(min, desired) : Math.max(min, desired * 1.8) };
    });
    while (list.reduce((s, r) => s + r.min, 0) > rowWidth) {
      let worst = -1;
      list.forEach((r, i) => { if (prio(r) < 10 && (worst < 0 || prio(r) < prio(list[worst]))) worst = i; });
      if (worst < 0) { // only essentials left: squeeze them to fit
        const total = list.reduce((s, r) => s + r.min, 0);
        list.forEach((r) => { r.min = Math.max(2, Math.floor((r.min * rowWidth) / total)); r.desired = r.min; r.max = r.min; });
        break;
      }
      dropped.push(list.splice(worst, 1)[0].name);
    }
    if (!list.length) return [];
    const sumD = list.reduce((s, r) => s + r.desired, 0), sumM = list.reduce((s, r) => s + r.min, 0);
    let widths;
    if (sumD > rowWidth) {
      const k = (rowWidth - sumM) / Math.max(1e-6, sumD - sumM);
      widths = list.map((r) => r.min + (r.desired - r.min) * k);
    } else {
      widths = list.map((r) => r.desired);
      let spare = rowWidth - sumD;
      const flex = list.map((r, i) => ({ i, w: ["living", "bedroom", "dining"].includes(C.SUBTYPES[r.sub].category) ? 2 : C.SUBTYPES[r.sub].category === "kitchen" ? 1 : 0.4 }));
      for (let pass = 0; pass < 4 && spare > 0.01; pass++) {
        const total = flex.reduce((s, x) => s + (widths[x.i] < list[x.i].max ? x.w : 0), 0);
        if (!total) break;
        let used = 0;
        flex.forEach((x) => {
          if (widths[x.i] >= list[x.i].max) return;
          const add = Math.min(spare * (x.w / total), list[x.i].max - widths[x.i]);
          widths[x.i] += add; used += add;
        });
        spare -= used;
        if (used < 0.01) break;
      }
      if (spare > 0.01) { // leftover to the biggest room that has no size of its own
        const free = widths.map((w, i) => (list[i].size && list[i].asked ? -1 : w));
        const i = Math.max(...free) >= 0 ? free.indexOf(Math.max(...free)) : widths.indexOf(Math.max(...widths));
        widths[i] += spare;
      }
    }
    // integer widths that add up exactly
    const floor = widths.map(Math.floor);
    let rest = rowWidth - floor.reduce((s, v) => s + v, 0);
    widths.map((w, i) => ({ i, f: w - floor[i] })).sort((a, b) => b.f - a.f).forEach(({ i }) => { if (rest > 0) { floor[i]++; rest--; } });
    return list.map((r, i) => ({ ...r, w: floor[i] }));
  }

  // Door in the middle of a wall
  function centreDoor(room, side, kind = "door", width = 3) {
    const len = K.wallLength(room, side);
    return K.addOpening(room, kind, side, Math.max(0.5, Math.min(len - width - 0.5, len / 2 - width / 2)), width);
  }
  function doorBetween(a, b, kind = "door", width = 2.5) {
    const s = K.sharedSpan(a, b);
    if (!s || s.len < width + 0.5) return false;
    K.addOpening(a, kind, s.side, (s.a + s.b) / 2 - width / 2 - s.wallStart, width);
    return true;
  }
  const isPublic = (sub) => ["living", "dining", "kitchen"].includes(C.SUBTYPES[sub].category);

  /* Strategy A – "rows": private rooms at the back, a hallway across, public rooms at the front */
  function rowLayout(prog, f) {
    const { bx, by, bw, bh, style } = f;
    const dropped = [];
    const rooms = [];
    const corridor = prog.back.length ? 2 : 0;
    if (bh < (prog.back.length ? 10 : 5)) return null;
    let backD = prog.back.length ? clamp(Math.round((bh - corridor) * 0.5), 5, style === "spacious" ? 9 : 8) : 0;
    // a size the person asked for in the back row sets the row depth, so the room can come out at exactly that size
    const sized = prog.back.find((it) => it.size && it.asked);
    if (sized && backD) {
      const dims = [sized.size[0], sized.size[1]].map((d) => Math.round(d / FT)).filter((d) => d >= 4 && d <= 10 && d <= bh - corridor - 5);
      if (dims.length) backD = dims.reduce((p, q) => (Math.abs(q - backD) < Math.abs(p - backD) ? q : p));
    }
    let frontD = clamp(bh - corridor - backD, 5, 10);
    if (prog.front.some((r) => r.sub.includes("garage"))) frontD = clamp(Math.max(frontD, 9), 5, bh - corridor - backD);
    if (prog.back.length) backD = clamp(Math.min(backD, bh - corridor - frontD), 4, 10);
    const spare = bh - corridor - backD - frontD;
    const backY = by + spare, hallY = backY + backD, frontY = hallY + corridor;
    const place = (row, y, depth) => {
      let x = bx;
      return fitRow(row, bw, depth, style, dropped).map((it) => {
        const room = K.makeRoom(it.sub, x, y, it.w, depth, it.name);
        room._meta = it;
        x += it.w;
        rooms.push(room);
        return room;
      });
    };
    const backRow = prog.back.length ? place(prog.back, backY, backD) : [];
    if (corridor) rooms.push(K.makeRoom("hallway", bx, hallY, bw, corridor, "Hallway"));
    const frontRow = place(prog.front, frontY, frontD);
    backRow.forEach((room) => {
      const owner = room._meta.attach && backRow.find((o) => o._meta.key === room._meta.attach);
      if (owner && (doorBetween(room, owner) || backRow.some((o) => o._meta.attach === room._meta.attach && o !== room && doorBetween(room, o)))) return;
      centreDoor(room, "bottom", "door", C.SUBTYPES[room.subtype].category === "bathroom" ? 2.5 : 3);
    });
    frontRow.forEach((room, i) => {
      const cat = C.SUBTYPES[room.subtype].category;
      if (cat === "garage") {
        if (corridor) centreDoor(room, "top", "door", 3); else if (frontRow[i - 1]) doorBetween(room, frontRow[i - 1], "door", 3);
        centreDoor(room, "bottom", "garage-door", room.subtype === "double-garage" ? Math.min(16, room.w * FT - 2) : Math.min(9, room.w * FT - 2));
        return;
      }
      const prev = frontRow[i - 1];
      if (room._meta.open && prev && isPublic(prev.subtype)) {
        doorBetween(room, prev, "opening", Math.min(6, Math.min(room.h, prev.h) * FT - 1));
        if (cat === "kitchen" || cat === "dining") return;
      }
      if (room._meta.entrance) centreDoor(room, "bottom", "entrance", 3.5);
      if (corridor) centreDoor(room, "top", cat === "living" || room.subtype === "foyer" ? "opening" : "door", cat === "living" || room.subtype === "foyer" ? 5 : cat === "bathroom" ? 2.5 : 3);
    });
    return { rooms, dropped, kind: "rows" };
  }

  /* Strategy B – "spine": a hallway from the front door straight back, rooms on both sides */
  function spineLayout(prog, f) {
    const { bx, by, bw, bh, style } = f;
    const cw = 2;
    if (bw < 7 || bh < 10) return null;
    const double = bw >= 12;
    const leftW = double ? Math.floor((bw - cw) / 2) : bw - cw;
    const cx = bx + leftW;
    const cols = double ? [{ x: bx, w: leftW, side: "right", y: by + bh }, { x: cx + cw, w: bw - cw - leftW, side: "left", y: by + bh }] : [{ x: bx, w: leftW, side: "right", y: by + bh }];
    const dropped = [];
    const rooms = [];
    // master suite first so it is never the room that runs out of space
    const back = [...prog.back.filter((r) => r.key === "master" || r.attach === "master"), ...prog.back.filter((r) => !(r.key === "master" || r.attach === "master"))];
    const order = [...prog.front, ...back];
    const ownerCol = {};
    const place = (it) => {
      const sub = C.SUBTYPES[it.sub];
      const tryCols = it.attach && ownerCol[it.attach] ? [ownerCol[it.attach]] : cols.slice().sort((a, b) => (b.y - by) - (a.y - by));
      for (const col of tryCols) {
        if (sub.category === "garage" && Math.ceil(sub.minWidth / FT) > col.w) {
          const smaller = ["single-garage", "carport"].find((g) => Math.ceil(C.SUBTYPES[g].minWidth / FT) <= col.w && g !== it.sub);
          if (!smaller) continue;
          dropped.push(`${C.SUBTYPES[it.sub].label} (used a ${C.SUBTYPES[smaller].label.toLowerCase()} instead)`);
          return place(Object.assign(it, { sub: smaller }));
        }
        const area = it.size ? (it.size[0] / FT) * (it.size[1] / FT) : sub.size[0] * sub.size[1] * scale(style);
        const minD = Math.max(2, Math.ceil(sub.minWidth / FT), Math.ceil(sub.minArea / (col.w * FT * FT)));
        let depth = clamp(Math.round(area / col.w), minD, Math.max(minD, 9));
        const free = col.y - by;
        if (free < minD) continue;
        depth = Math.min(depth, free);
        const room = K.makeRoom(it.sub, col.x, col.y - depth, col.w, depth, it.name);
        room._meta = { ...it, col };
        col.y -= depth;
        rooms.push(room);
        if (it.key) ownerCol[it.key] = col;
        return;
      }
      if (prio(it) >= 10) dropped.push(`${it.name} (squeezed out)`); else dropped.push(it.name);
    };
    order.forEach(place);
    if (!rooms.length) return null;
    const top = Math.min(...rooms.map((r) => r.y));
    const hall = K.makeRoom("hallway", cx, top, cw, by + bh - top, "Hallway");
    rooms.push(hall);
    K.addOpening(hall, "entrance", "bottom", 0, Math.min(3.5, cw * FT - 0.5));
    rooms.forEach((room, i) => {
      if (room === hall) return;
      const meta = room._meta;
      const owner = meta.attach && rooms.find((r) => r._meta && r._meta.key === meta.attach);
      if (owner && doorBetween(room, owner)) return;
      const cat = C.SUBTYPES[room.subtype].category;
      if (cat === "garage") centreDoor(room, "bottom", "garage-door", room.subtype === "double-garage" ? Math.min(16, room.w * FT - 2) : Math.min(9, room.w * FT - 2));
      const prev = rooms.slice(0, i).reverse().find((o) => o._meta && o._meta.col === meta.col);
      if (meta.open && prev && isPublic(prev.subtype) && doorBetween(room, prev, "opening", Math.min(6, room.w * FT - 1))) return;
      const s = K.sharedSpan(room, hall);
      if (s && s.len >= 3) K.addOpening(room, cat === "living" ? "opening" : "door", s.side, (s.a + s.b) / 2 - 1.5 - s.wallStart, cat === "living" ? Math.min(5, s.len - 0.5) : 3);
    });
    return { rooms, dropped, kind: "spine" };
  }

  /* Strategy C – "linear": one row of rooms for very shallow plots, connected room to room */
  function linearLayout(prog, f) {
    const { bx, by, bw, bh, style } = f;
    if (bh < 4) return null;
    const dropped = [];
    const depth = Math.min(bh, 9);
    const list = fitRow([...prog.front.filter((r) => !r.sub.includes("garage")), ...prog.back], bw, depth, style, dropped);
    let x = bx;
    const rooms = list.map((it) => { const r = K.makeRoom(it.sub, x, by + bh - depth, it.w, depth, it.name); r._meta = it; x += it.w; return r; });
    const entry = rooms.find((r) => isPublic(r.subtype)) || rooms[0];
    if (entry) centreDoor(entry, "bottom", "entrance", 3.5);
    rooms.forEach((r, i) => { if (i) doorBetween(r, rooms[i - 1], "door", 3); });
    return { rooms, dropped, kind: "linear" };
  }

  /* ===================== 3b. search: many layouts, scored ===================== */
  // Small seeded random generator so the same brief always gives the same layouts
  function rng(seedText) {
    let h = 2166136261;
    for (const ch of String(seedText)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
    return () => { h += 0x6d2b79f5; let t = h; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  function shuffle(list, rand) { const a = list.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
  // Re-order the room program; a master bedroom keeps its en-suite and closet beside it
  function permuteProgram(prog, variant, rand) {
    const blocks = [];
    prog.back.forEach((it) => { if (it.attach && blocks.length && blocks[blocks.length - 1].some((x) => x.key === it.attach || x.attach === it.attach)) blocks[blocks.length - 1].push(it); else blocks.push([it]); });
    let back;
    if (variant === "split") { const m = blocks.findIndex((b) => b.some((x) => x.key === "master")); const mb = m >= 0 ? blocks.splice(m, 1)[0] : []; back = [...shuffle(blocks, rand).flat(), ...mb]; }
    else back = shuffle(blocks, rand).flat();
    return { ...prog, back, front: shuffle(prog.front, rand) };
  }
  // Mirror the house left–right inside the buildable frame (doors and windows follow)
  function mirror(rooms, f) {
    rooms.forEach((r) => {
      r.x = f.bx + f.bw - (r.x - f.bx) - r.w;
      r.openings.forEach((o) => {
        if (o.side === "left" || o.side === "right") o.side = o.side === "left" ? "right" : "left";
        else o.offset = K.wallLength(r, o.side) - o.offset - o.width;
      });
    });
  }  // Mirror top–bottom inside the frame
  function mirrorY(rooms, f) {
    rooms.forEach((r) => {
      r.y = f.by + f.bh - (r.y - f.by) - r.h;
      r.openings.forEach((o) => {
        if (o.side === "top" || o.side === "bottom") o.side = o.side === "top" ? "bottom" : "top";
        else o.offset = K.wallLength(r, o.side) - o.offset - o.width;
      });
    });
  }
  // Swap x and y (reflect across the diagonal): the front door moves from the south wall to the east wall
  const TSIDE = { top: "left", left: "top", bottom: "right", right: "bottom" };
  function transpose(rooms) {
    rooms.forEach((r) => {
      [r.x, r.y] = [r.y, r.x]; [r.w, r.h] = [r.h, r.w];
      r.openings.forEach((o) => { o.side = TSIDE[o.side]; });
    });
  }
  // Layouts are always drawn with the front door at the bottom (south); these turn them to face any side
  const ORIENT = {
    south: [{}, { fx: true }],
    north: [{ fy: true }, { fy: true, fx: true }],
    east: [{ t: true }, { t: true, fy: true }],
    west: [{ t: true, fx: true }, { t: true, fx: true, fy: true }],
  };
  function canonicalFrame(real, tf) {
    if (!tf.t) return real;
    const sb = real.sb;
    return { bx: sb.top, by: sb.left, bw: real.bh, bh: real.bw, style: real.style, cols: real.rows, rows: real.cols, sb: { left: sb.top, right: sb.bottom, top: sb.left, bottom: sb.right } };
  }
  function orient(rooms, real, tf) {
    if (tf.t) transpose(rooms);
    if (tf.fx) mirror(rooms, real);
    if (tf.fy) mirrorY(rooms, real);
  }


  /* ---------- adjacency wishes ---------- */
  const CAT_WORD = { bedroom: "bedrooms", bathroom: "bathrooms", kitchen: "kitchen", living: "living room", dining: "dining room", work: "workspace", utility: "utility rooms", circulation: "hallway", leisure: "leisure room", outdoor: "outdoor space", garage: "garage" };
  const keyLabel = (key) => key === "entrance" ? "the entrance" : CAT_WORD[key] ? `the ${CAT_WORD[key]}` : C.SUBTYPES[key] ? `the ${C.SUBTYPES[key].label.toLowerCase()}` : `the ${key}`;
  const WANT_WORD = { "next-to": "next to", near: "near", "far-from": "away from" };
  const wishLabel = (w) => `${keyLabel(w.a).replace(/^the /, "").replace(/^./, (c) => c.toUpperCase())} ${WANT_WORD[w.want]} ${keyLabel(w.b)}`;
  function matchKey(room, key) {
    if (key === "entrance") return room.openings.some((o) => o.kind === "entrance");
    return room.subtype === key || C.categoryOf(room) === key;
  }
  // { status: "met" | "unmet" | "n/a", detail }
  function wishResult(rooms, w) {
    const A = rooms.filter((r) => matchKey(r, w.a)), B = rooms.filter((r) => matchKey(r, w.b));
    if (!A.length || !B.length) return { status: "n/a", detail: "not in this layout" };
    const touch = (a, b) => a === b || (K.sharedSpan(a, b)?.len || 0) >= 3;
    const dist = (a, b) => Math.hypot((a.x + a.w / 2 - b.x - b.w / 2) * FT, (a.y + a.h / 2 - b.y - b.h / 2) * FT);
    if (w.want === "far-from") {
      const clash = A.flatMap((a) => B.filter((b) => b !== a && touch(a, b)).map((b) => [a, b]))[0];
      return clash ? { status: "unmet", detail: `${clash[0].name} shares a wall with ${clash[1].name}` } : { status: "met" };
    }
    const ok = A.some((a) => B.some((b) => touch(a, b) || (w.want === "near" && dist(a, b) <= 20)));
    return ok ? { status: "met" } : { status: "unmet", detail: "they ended up apart" };
  }
  const allWishes = (brief) => {
    const list = [...(brief.adjacency || [])];
    const add = (a, b, want) => { if (!list.some((w) => w.a === a && w.b === b)) list.push({ a, b, want, source: "default" }); };
    add("kitchen", "dining", "next-to");
    add("bedroom", "kitchen", "far-from");
    return list;
  };

  /* ---------- one candidate layout ---------- */
  function buildCandidate(brief, prog, real, strategy, tf) {
    const frame = canonicalFrame(real, tf);
    const res = strategy(JSON.parse(JSON.stringify(prog)), frame);
    if (!res || !res.rooms.length) return null;
    const rooms = res.rooms;
    const notes = [];
    rooms.forEach((r) => { if (r._meta) delete r._meta.col; });
    if (!rooms.some((r) => r.openings.some((o) => o.kind === "entrance"))) K.ensureEntrance(rooms);
    const Wc = frame.cols, Dc = frame.rows;
    // Outdoor spaces open off a shared space (living, dining, leisure, kitchen or hall) – never only through a bedroom.
    const houseTop = Math.min(...rooms.map((r) => r.y));
    const OPEN_RANK = { living: 0, dining: 1, leisure: 2, kitchen: 3, circulation: 4, work: 5 };
    const placeOutdoor = (it) => {
      const sub = C.SUBTYPES[it.sub];
      const [sw, sh] = sub.size;
      const sizes = [[sw, sh], [sh, sw], [Math.max(4, sw - 2), Math.max(3, sh - 1)], [Math.max(3, sh - 1), Math.max(4, sw - 2)]];
      if (it.sub === "garden" && houseTop >= 3) sizes.unshift([Math.min(frame.bw, 12), Math.min(houseTop, 6)]);
      const RANK = ["utility-yard", "dry-balcony"].includes(it.sub) ? { kitchen: 0, utility: 1, dining: 2, circulation: 3 } : OPEN_RANK; // a wash area belongs off the kitchen
      const partners = rooms.filter((r) => !C.SUBTYPES[r.subtype].outdoor && C.SUBTYPES[r.subtype].category in RANK);
      let best = null;
      sizes.filter(([w, h]) => w * h * K.CELL_AREA >= sub.minArea && Math.min(w, h) * FT >= sub.minWidth).forEach(([w, h]) => {
        for (let y = 0; y + h <= Dc; y++) {
          for (let x = 0; x + w <= Wc; x++) {
            const c = { id: "_", x, y, w, h };
            if (rooms.some((r) => K.overlaps(c, r))) continue;
            partners.forEach((r) => {
              const sp = K.sharedSpan(c, r);
              if (!sp || sp.len < 4) return;
              const score = RANK[C.SUBTYPES[r.subtype].category] * 10 + (y + h <= houseTop ? 0 : 30) - Math.min(sp.len, 12) - (w * h) / 8;
              if (!best || score < best.score) best = { score, x, y, w, h, partner: r };
            });
          }
        }
      });
      return best;
    };
    prog.outdoorBack.forEach((it) => {
      let spot = placeOutdoor(it);
      if (!spot && it.sub === "utility-yard") { it = { ...it, sub: "dry-balcony" }; spot = placeOutdoor(it); }
      if (!spot) { if (!it.improv) notes.push(`There was no free spot next to a living space for the ${C.SUBTYPES[it.sub].label.toLowerCase()}.`); return; }
      const room = K.makeRoom(it.sub, spot.x, spot.y, spot.w, spot.h, it.name);
      rooms.push(room);
      K.doorBetween(spot.partner, room, "door", 3);
    });
    const frontEdge = frame.by + frame.bh;
    if (prog.porch && frame.sb.bottom >= 2) {
      const entry = rooms.find((r) => r.openings.some((o) => o.kind === "entrance" && o.side === "bottom") && r.y + r.h === frontEdge);
      if (entry) {
        const w = clamp(entry.w + 2, 3, frame.bw);
        rooms.push(K.makeRoom("porch", clamp(entry.x - 1, frame.bx, frame.bx + frame.bw - w), frontEdge, w, Math.min(3, frame.sb.bottom), "Front porch"));
      }
    } else if (prog.porch) notes.push("A porch needs a south setback of at least 4 ft.");
    orient(rooms, real, tf);
    K.addMissingWindows(rooms);
    K.connectUnreachable(rooms);
    rooms.forEach((r) => delete r._meta);
    return { rooms, dropped: res.dropped, kind: res.kind, notes };
  }

  // Score = the six checks first, then what the person asked for, then rooms kept, wishes and good proportions
  function scoreCandidate(cand, brief, wishes) {
    const project = { requirements: { width: brief.width, length: brief.length }, plot: K.plotDefaults({ setbacks: brief.setbacks }), rooms: cand.rooms, furniture: [] };
    const rules = K.validate(project);
    const fails = rules.filter((r) => r.status !== "pass").length;
    const droppedCost = cand.dropped.reduce((s, d) => s + (/squeezed out/.test(d) ? 6 : /instead/.test(d) ? 0.5 : 1), 0);
    const results = wishes.map((w) => ({ w, ...wishResult(cand.rooms, w) }));
    const wishScore = results.reduce((s, r) => s + (r.status === "met" ? 1 : r.status === "unmet" ? -1 : 0) * (r.w.source === "default" ? 6 : 0), 0);
    const checklist = checkBrief(cand.rooms, brief);
    const askScore = checklist.reduce((s, c) => s + (c.status === "met" ? 0 : c.status === "partly" ? -14 : -48), 0);
    const skinny = cand.rooms.filter((r) => !["circulation", "garage", "outdoor"].includes(C.categoryOf(r)) && Math.max(r.w, r.h) / Math.min(r.w, r.h) > 2.2).length;
    return { total: -1000 * fails + askScore - 40 * droppedCost + wishScore - 6 * skinny, fails, rules, results, checklist };
  }

  function solve(brief, variant, { tries = 10 } = {}) {
    const cols = Math.floor(brief.width / FT), rows = Math.floor(brief.length / FT);
    const sb = K.setbackCells({ setbacks: brief.setbacks });
    const frame = { bx: sb.left, by: sb.top, bw: cols - sb.left - sb.right, bh: rows - sb.top - sb.bottom, style: brief.style, cols, rows, sb };
    if (frame.bw < 6 || frame.bh < 4) return { error: "The buildable area is too small for a home – try a bigger plot or smaller setbacks." };
    const base = program(brief, variant);
    const rand = rng(`${variant}|${brief.width}x${brief.length}|${brief.bedrooms}|${brief.bathrooms}|${[...brief.features].sort()}|${JSON.stringify(brief.adjacency || [])}|${JSON.stringify(brief.sizes || {})}|${JSON.stringify(brief.zones || [])}|${brief.entranceSide}|${brief.strict}`);
    // A wish that ties a shared room (office, laundry…) to the entrance or a front room may move it to the front row
    const alt = { ...base, back: [...base.back], front: [...base.front] };
    (brief.adjacency || []).filter((w) => w.want !== "far-from").forEach((w) => {
      const frontish = (k) => k === "entrance" || alt.front.some((it) => it.sub === k || C.SUBTYPES[it.sub].category === k);
      [[w.a, w.b], [w.b, w.a]].forEach(([mine, other]) => {
        if (!frontish(other)) return;
        const i = alt.back.findIndex((it) => (it.sub === mine || C.SUBTYPES[it.sub].category === mine) && !C.PRIVATE_CATEGORIES.includes(C.SUBTYPES[it.sub].category) && !it.attach);
        if (i >= 0) alt.front.push(alt.back.splice(i, 1)[0]);
      });
    });
    const bases = alt.front.length !== base.front.length ? [base, alt] : [base];
    // which ways the house may face: the side asked for, or – when rooms must sit in given directions – every side
    const orients = brief.entranceSide ? ORIENT[brief.entranceSide] : (brief.zones || []).length ? [...ORIENT.south, ...ORIENT.north, ...ORIENT.east, ...ORIENT.west] : ORIENT.south;
    const perOrient = orients.length > 2 ? Math.max(4, Math.ceil(tries / 2)) : tries;
    const programs = bases.flatMap((b) => [b, ...Array.from({ length: Math.ceil(perOrient / bases.length) - 1 }, () => permuteProgram(b, variant, rand))]);
    const wishes = allWishes(brief);
    let best = null, tried = 0;
    programs.forEach((prog) => [rowLayout, spineLayout, linearLayout].forEach((strategy) => orients.forEach((tf) => {
      const cand = buildCandidate(brief, prog, frame, strategy, tf);
      if (!cand) return;
      tried++;
      const s = scoreCandidate(cand, brief, wishes);
      if (!best || s.total > best.score.total) best = { cand, score: s };
    })));
    if (!best) return { error: "The buildable area is too small for a home – try a bigger plot or smaller setbacks." };
    const { cand } = best;
    let score = best.score;
    const notes0 = [];
    if (score.fails) { // safety net: let the repair loop fix what the search couldn't
      const plan = { requirements: { width: brief.width, length: brief.length }, plot: K.plotDefaults({ setbacks: brief.setbacks }), rooms: cand.rooms, furniture: [] };
      const fix = K.repairPlan(plan);
      cand.rooms = plan.rooms;
      if (fix.steps.length) notes0.push(`The engine then fixed: ${fix.steps.join("; ")}.`);
      score = scoreCandidate(cand, brief, wishes);
    }
    const furniture = cand.rooms.flatMap((r) => K.furnishRoom(r, cand.rooms));
    const notes = [...cand.notes, ...notes0];
    const droppedImprov = new Set(base.improv.map((i) => i.name));
    const droppedAsked = cand.dropped.filter((d) => !droppedImprov.has(d.replace(/ \(.*$/, "")));
    if (droppedAsked.length) notes.push(`Left out to fit the plot: ${droppedAsked.join(", ")}.`);
    const why = score.results.filter((r) => r.status !== "n/a" && r.w.source === "default").map((r) => ({ met: r.status === "met", yours: false, text: wishLabel(r.w) + (r.status === "unmet" && r.detail ? ` – ${r.detail}` : "") }));
    const present = (name) => cand.rooms.some((r) => r.name === name || r.name.startsWith(name));
    const improv = base.improv.filter((i) => i.name === "En-suite bathroom" ? cand.rooms.some((r) => r.subtype === "ensuite") : present(i.name) || (i.name === "Island kitchen" && cand.rooms.some((r) => r.subtype === "island-kitchen")));
    return { rooms: cand.rooms, furniture, notes, kind: cand.kind, why, tried, checklist: score.checklist, improv };
  }

  const VARIANTS = [
    { id: "classic", name: "Classic", blurb: "Separate living, dining and kitchen, with bedrooms grouped at the back." },
    { id: "open", name: "Open plan", blurb: "One big great room with the kitchen open to it – bright and social." },
    { id: "split", name: "Split bedrooms", blurb: "Master suite at one end for privacy, other bedrooms at the other." },
  ];

  function generate(brief, count = 3) {
    const list = VARIANTS.slice(0, count).map((v) => {
      const res = solve(brief, v.id);
      if (res.error) return { ...v, error: res.error };
      const project = {
        requirements: { width: brief.width, length: brief.length, bedrooms: clamp(brief.bedrooms, 0, 6), bathrooms: clamp(brief.bathrooms, 1, 6), parking: brief.garage > 0 || brief.carport, balcony: brief.features.has("balcony") },
        plot: K.plotDefaults({ setbacks: brief.setbacks }),
        rooms: res.rooms, furniture: res.furniture,
      };
      const rules = K.validate(project);
      const met = res.checklist.filter((c) => c.status === "met").length;
      return { ...v, project, notes: res.notes, why: res.why, tried: res.tried, kind: res.kind, checklist: res.checklist, improv: res.improv, met, asked: res.checklist.length,
        score: rules.filter((r) => r.status === "pass").length, total: rules.length, failing: rules.filter((r) => r.status !== "pass").map((r) => `${r.id} ${r.name.toLowerCase()}`), area: K.areas(project) };
    });
    // mark the closest match to what was asked
    const ok = list.filter((o) => !o.error);
    if (ok.length) {
      const key = (o) => o.score * 1000 + o.met * 10 - o.improv.length;
      ok.reduce((a, b) => (key(b) > key(a) ? b : a)).best = true;
    }
    return list;
  }

  /* ===================== 4. chat commands ===================== */
  const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\b(the|a|an|my|our|room)\b/g, " ").replace(/\s+/g, " ").trim();
  const ORD = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, main: 1, primary: 1, master: 1 };

  function findSubtype(phrase) {
    const p = norm(phrase).replace(/\bbath\b/, "bathroom");
    if (!p) return null;
    const all = Object.values(C.SUBTYPES);
    const synonyms = { office: "home-office", "work room": "home-office", toilet: "half-bath", wc: "half-bath", powder: "half-bath", lounge: "living-room", living: "living-room",
      closet: "walk-in-closet", "walk in closet": "walk-in-closet", gym: "home-gym", theater: "media-room", cinema: "media-room", garage: "single-garage", "double garage": "double-garage",
      "two car garage": "double-garage", carport: "carport", parking: "carport", entry: "foyer", hall: "hallway", corridor: "hallway", stairs: "staircase", yard: "garden", veranda: "porch",
      bathroom: "full-bath", bedroom: "bedroom", kitchen: "kitchen", dining: "dining-room", laundry: "laundry", utility: "laundry", ensuite: "ensuite", "en suite": "ensuite", nook: "breakfast-nook" };
    let best = all.find((s) => norm(s.label) === p) || all.find((s) => s.id.replace(/-/g, " ") === p);
    if (!best) { const key = Object.keys(synonyms).sort((a, b) => b.length - a.length).find((k) => p.includes(k)); if (key) best = C.SUBTYPES[synonyms[key]]; }
    if (!best) best = all.find((s) => p.includes(norm(s.label)) || norm(s.label).includes(p));
    return best || null;
  }

  function findRoom(rooms, phrase, last) {
    const p = norm(phrase);
    if (!p) return null;
    if (/^(it|that|this|that one|this one)$/.test(p) && last) return rooms.find((r) => r.id === last) || null;
    let r = rooms.find((x) => norm(x.name) === p);
    if (r) return r;
    const ord = p.match(/\b(first|second|third|fourth|fifth|main|primary|master)\b/);
    const n = p.match(/\b(\d)\b/);
    const sub = findSubtype(p.replace(/\b(first|second|third|fourth|fifth|main|primary|\d)\b/g, ""));
    if (sub) {
      const same = rooms.filter((x) => x.subtype === sub.id);
      const cat = rooms.filter((x) => C.categoryOf(x) === sub.category);
      const pool = same.length ? same : cat;
      if (ord && ORD[ord[1]] === 1 && /master|main|primary/.test(ord[1])) return cat.find((x) => x.subtype.startsWith("master")) || pool[0] || null;
      const index = n ? Number(n[1]) : ord ? ORD[ord[1]] : 1;
      const byName = pool.find((x) => norm(x.name).endsWith(` ${index}`));
      if (byName) return byName;
      return pool[index - 1] || pool[0] || null;
    }
    return rooms.find((x) => norm(x.name).includes(p) || p.includes(norm(x.name))) || null;
  }

  // Runs one or more plain-English commands. api = editor helpers.
  function runCommands(text, api) {
    const replies = [];
    let changed = false;
    let last = api.lastRoomId || null;
    const parts = String(text).split(/\s*(?:;|\.(?:\s|$)|,?\s+then\s+|\s+and then\s+|\s+and also\s+|\s+also\s+)\s*/i).flatMap((p) => p.split(/\s+and\s+(?=(?:add|remove|delete|make|move|rename|rotate|swap|furnish|lock|unlock|put|turn|shrink|enlarge)\b)/i)).filter(Boolean);
    const project = api.project;
    const say = (s) => replies.push(s);
    for (const raw of parts) {
      const t = raw.trim().replace(/[!?]+$/, "");
      const lower = t.toLowerCase();
      let m;
      if (/^(help|what can you do|commands)\b/.test(lower)) {
        say("Try: “add a home office next to the living room”, “make the kitchen bigger”, “move bedroom 2 left 4 ft”, “swap the kitchen and dining room”, “furnish everything”, “add a window to the study”, “rotate the garage”, “rename bedroom 2 to Guest room”, “fix all problems”, or “how much will it cost?”.");
        continue;
      }
      if (/\b(cost|price|budget|how much)\b/.test(lower)) {
        const est = estimateCost(project);
        say(`A rough estimate is ${est.fmt(est.low)} – ${est.fmt(est.high)} for ${est.builtUp.toLocaleString()} sq ft built-up (${est.qualityLabel}, ${est.rateLabel}). See the Plot tab for the breakdown.`);
        continue;
      }
      if (/^(check|what'?s wrong|any problems|validate|review)/.test(lower)) {
        const bad = K.validate(project).filter((r) => r.status !== "pass");
        say(bad.length ? `${bad.length} thing${bad.length > 1 ? "s" : ""} to look at: ${bad.map((r) => r.name.toLowerCase()).join(", ")}. Say “fix all problems” and I’ll sort them out.` : "Everything passes – your plan looks good!");
        continue;
      }
      if (/^(fix|solve|repair|clean up|sort out)\b/.test(lower)) {
        let fixed = 0;
        for (let pass = 0; pass < 3; pass++) {
          K.validate(project).filter((r) => r.status !== "pass").forEach((r) => { K.applyFix(r.action, project, { addRoom: (sub) => api.addRoom(sub, null, true) }); fixed++; });
        }
        const left = K.validate(project).filter((r) => r.status !== "pass");
        changed = true;
        say(left.length ? `I fixed what I could. Still open: ${left.map((r) => r.name.toLowerCase()).join(", ")}.` : "Done – all checks pass now.");
        continue;
      }
      if ((m = lower.match(/^(?:furnish|add furniture (?:to|in)|decorate)\s+(.+)$/))) {
        const target = m[1];
        if (/\b(all|everything|every room|house|home|plan|whole)\b/.test(target)) { api.furnish(null); say("Furnished every room."); changed = true; continue; }
        const room = findRoom(project.rooms, target, last);
        if (!room) { say(`I couldn’t find “${target}”.`); continue; }
        api.furnish(room); last = room.id; changed = true; say(`Furnished the ${room.name.toLowerCase()}.`);
        continue;
      }
      if ((m = lower.match(/^(?:clear|remove|delete) (?:all )?furniture(?: (?:from|in) (.+))?$/))) {
        const room = m[1] ? findRoom(project.rooms, m[1], last) : null;
        project.furniture = (project.furniture || []).filter((f) => room && K.roomContaining([room], f) === null);
        changed = true; say(room ? `Cleared the furniture in the ${room.name.toLowerCase()}.` : "Cleared all furniture.");
        continue;
      }
      if ((m = lower.match(/^add (?:an? )?(window|door|main entrance|entrance|archway|opening|french[- ]door|pocket[- ]door|bi[- ]fold[- ]door|ventilator|corner[- ]window|service[- ]door)s? (?:to|in|on) (.+?)(?: (?:on|facing) (?:the )?(north|south|east|west|top|bottom|left|right)(?: side| wall)?)?$/))) {
        const room = findRoom(project.rooms, m[2], last);
        if (!room) { say(`I couldn’t find “${m[2]}”.`); continue; }
        const kind = { window: "window", door: "door", "main entrance": "entrance", entrance: "entrance", archway: "opening", opening: "opening" }[m[1]] || m[1].replaceAll(" ", "-");
        const sideWord = m[3];
        const side = sideWord ? ({ north: "top", south: "bottom", east: "right", west: "left" }[sideWord] || sideWord) : null;
        const o = K.placeOpening(project.rooms, room, kind, side); // only on a valid wall section
        if (!o) { say(`There’s no ${K.isWindow(kind) || kind === "entrance" ? "outside " : ""}wall section on the ${room.name.toLowerCase()}${side ? ` ${{ top: "north", bottom: "south", left: "west", right: "east" }[side]} side` : ""} long enough for that.`); continue; }
        if (kind === "entrance") project.rooms.forEach((r) => { r.openings = r.openings.filter((x) => x.kind !== "entrance" || x === o); });
        last = room.id; changed = true; say(`Added a ${C.OPENING_TYPES[kind].label.toLowerCase()} to the ${room.name.toLowerCase()} on the ${{ top: "north", bottom: "south", left: "west", right: "east" }[o.side]} wall.`);
        continue;
      }
      if ((m = lower.match(/^add (?:a )?door (?:between|from) (.+?) (?:and|to) (.+)$/))) {
        const a = findRoom(project.rooms, m[1], last), b = findRoom(project.rooms, m[2], last);
        if (!a || !b || !K.doorBetween(a, b, "door", 3)) { say("Those rooms don’t share a wall long enough for a door."); continue; }
        changed = true; say(`Added a door between the ${a.name.toLowerCase()} and the ${b.name.toLowerCase()}.`);
        continue;
      }
      if ((m = lower.match(/^(?:add|insert|create|put|include|i (?:want|need)|we need|give me)\s+(?:(\d|one|two|three)\s+)?(?:a |an |another |one more |more )?(.+?)(?:\s+(?:next to|beside|near|by|behind|in front of)\s+(.+))?$/))) {
        const count = clamp(num(m[1]) || 1, 1, 4);
        const sub = findSubtype(m[2].replace(/s$/, ""));
        if (!sub) { say(`I don’t know a room called “${m[2]}”. Try “help” for ideas.`); continue; }
        const near = m[3] ? findRoom(project.rooms, m[3], last) : null;
        for (let i = 0; i < count; i++) {
          const room = api.addRoom(sub.id, near, true);
          if (!room) { say(`There’s no free space for a ${sub.label.toLowerCase()}. Try making the plot bigger or removing a room.`); break; }
          last = room.id; changed = true;
          say(`Added ${room.name}${near ? ` near the ${near.name.toLowerCase()}` : ""}.`);
        }
        continue;
      }
      if ((m = lower.match(/^(?:remove|delete|drop|get rid of)\s+(.+)$/))) {
        const room = findRoom(project.rooms, m[1], last);
        if (!room) { say(`I couldn’t find “${m[1]}”.`); continue; }
        api.removeRoom(room); changed = true; say(`Removed the ${room.name.toLowerCase()}.`);
        continue;
      }
      if ((m = lower.match(/^(?:make\s+)?(.+?)\s+(bigger|larger|smaller|wider|narrower|longer|shorter|deeper)(?:\s+by\s+(\d+)\s*(?:ft|feet|foot|')?)?$/)) || (m = lower.match(/^(enlarge|expand|grow|shrink|reduce)\s+(.+?)(?:\s+by\s+(\d+)\s*(?:ft|feet|')?)?$/))) {
        let phrase = m[1], how = m[2];
        if (/^(enlarge|expand|grow|shrink|reduce)$/.test(m[1])) { phrase = m[2]; how = /shrink|reduce/.test(m[1]) ? "smaller" : "bigger"; }
        const room = findRoom(project.rooms, phrase, last);
        if (!room) { say(`I couldn’t find “${phrase}”.`); continue; }
        const cells = Math.max(1, Math.round((Number(m[3]) || 4) / FT));
        const res = api.resizeRoom(room, how, cells);
        last = room.id;
        if (res) { changed = true; say(`Made the ${room.name.toLowerCase()} ${how} – now ${room.w * FT}' × ${room.h * FT}'.`); }
        else say(`The ${room.name.toLowerCase()} can’t get ${how} there without hitting the plot edge or another room.`);
        continue;
      }
      if ((m = lower.match(/^move\s+(.+?)\s+(?:to the\s+)?(left|right|up|down|north|south|east|west)(?:\s+(?:by\s+)?(\d+)\s*(?:ft|feet|foot|')?)?$/))) {
        const room = findRoom(project.rooms, m[1], last);
        if (!room) { say(`I couldn’t find “${m[1]}”.`); continue; }
        const dir = { left: [-1, 0], west: [-1, 0], right: [1, 0], east: [1, 0], up: [0, -1], north: [0, -1], down: [0, 1], south: [0, 1] }[m[2]];
        const cells = Math.max(1, Math.round((Number(m[3]) || 4) / FT));
        api.moveRoomBy(room, dir[0] * cells, dir[1] * cells);
        last = room.id; changed = true; say(`Moved the ${room.name.toLowerCase()} ${m[2]}.`);
        continue;
      }
      if ((m = lower.match(/^move\s+(.+?)\s+(?:next to|beside|near)\s+(.+)$/))) {
        const room = findRoom(project.rooms, m[1], last), target = findRoom(project.rooms, m[2], last);
        if (!room || !target) { say("I couldn’t find one of those rooms."); continue; }
        if (api.placeNear(room, target)) { changed = true; say(`Moved the ${room.name.toLowerCase()} next to the ${target.name.toLowerCase()}.`); }
        else say(`There’s no free space next to the ${target.name.toLowerCase()}.`);
        last = room.id;
        continue;
      }
      if ((m = lower.match(/^swap\s+(.+?)\s+(?:and|with)\s+(.+)$/))) {
        const a = findRoom(project.rooms, m[1], last), b = findRoom(project.rooms, m[2], last);
        if (!a || !b || a === b) { say("I couldn’t find both rooms to swap."); continue; }
        api.swapRooms(a, b); changed = true; say(`Swapped the ${a.name.toLowerCase()} and the ${b.name.toLowerCase()}.`);
        continue;
      }
      if ((m = lower.match(/^rename\s+(.+?)\s+(?:to|as)\s+(.+)$/))) {
        const room = findRoom(project.rooms, m[1], last);
        if (!room) { say(`I couldn’t find “${m[1]}”.`); continue; }
        const name = t.slice(t.toLowerCase().lastIndexOf(m[2])).trim().slice(0, 40);
        room.name = name.charAt(0).toUpperCase() + name.slice(1);
        last = room.id; changed = true; say(`Renamed it to ${room.name}.`);
        continue;
      }
      if ((m = lower.match(/^(?:rotate|turn)\s+(.+)$/))) {
        const room = findRoom(project.rooms, m[1].replace(/\b(90|degrees?|around)\b/g, ""), last);
        if (!room) { say(`I couldn’t find “${m[1]}”.`); continue; }
        api.rotateRoom(room); last = room.id; changed = true; say(`Rotated the ${room.name.toLowerCase()}.`);
        continue;
      }
      if ((m = lower.match(/^(lock|unlock)\s+(.+)$/))) {
        const room = findRoom(project.rooms, m[2], last);
        if (!room) { say(`I couldn’t find “${m[2]}”.`); continue; }
        room.locked = m[1] === "lock"; changed = true; say(`${m[1] === "lock" ? "Locked" : "Unlocked"} the ${room.name.toLowerCase()}.`);
        continue;
      }
      say(`Sorry, I didn’t understand “${t}”. Type “help” to see what I can do.`);
    }
    return { reply: replies.join(" "), changed, lastRoomId: last };
  }

  /* ===================== 5. explain a failed check ===================== */
  const DIR = (dx, dy) => [dx ? `${Math.abs(dx)} ft ${dx > 0 ? "east" : "west"}` : "", dy ? `${Math.abs(dy)} ft ${dy > 0 ? "south" : "north"}` : ""].filter(Boolean).join(" and ");
  function explain(rule, project) {
    const why = {
      A: "Rooms are measured in whole grid cells (2 ft × 2 ft = 4 sq ft each), so every size and area in the plan can be counted exactly.",
      B: "Two rooms can’t use the same floor space – in a real building one room’s wall would cut through the other.",
      C: "Below the minimum set for its type, a room is hard to furnish and use. These minimums are this app’s sample values, not building-code rules.",
      D: "A room with no door, entrance or archway can’t be entered at all – a window doesn’t count as a way in.",
      E: "Anything past the plot edge would be built on land outside your plot.",
      F: "People should be able to walk from the front door to every room without going through someone’s bedroom or a bathroom.",
    }[rule.id] || "";
    // Simulate the fix on a copy and describe what it would change
    const copy = JSON.parse(JSON.stringify(project));
    const added = [];
    K.applyFix(rule.action, copy, { addRoom: (sub) => {
      const s = C.SUBTYPES[sub];
      const cols = Math.floor(copy.requirements.width / FT), rows = Math.floor(copy.requirements.length / FT);
      const spot = K.findOpenSpot(copy.rooms, s.size[0], s.size[1], K.buildableRect(copy.plot, cols, rows));
      if (!spot) return null;
      const r = K.makeRoom(sub, spot.x, spot.y);
      copy.rooms.push(r); added.push(r.name); return r;
    } });
    const changes = [];
    copy.rooms.forEach((r) => {
      const o = project.rooms.find((x) => x.id === r.id);
      if (!o) return;
      if (o.x !== r.x || o.y !== r.y) changes.push(`move the ${r.name.toLowerCase()} ${DIR((r.x - o.x) * FT, (r.y - o.y) * FT)}`);
      if (o.w !== r.w || o.h !== r.h) changes.push(`resize the ${r.name.toLowerCase()} to ${r.w * FT}' × ${r.h * FT}'`);
      const newOps = r.openings.filter((op) => !o.openings.some((p) => p.id === op.id));
      newOps.forEach((op) => changes.push(`add a ${C.OPENING_TYPES[op.kind].label.toLowerCase()} on the ${{ top: "north", bottom: "south", left: "west", right: "east" }[op.side]} wall of the ${r.name.toLowerCase()}`));
      const gone = o.openings.filter((op) => !r.openings.some((p) => p.id === op.id));
      gone.forEach((op) => changes.push(`remove the ${C.OPENING_TYPES[op.kind].label.toLowerCase()} from the ${r.name.toLowerCase()}`));
    });
    added.forEach((n) => changes.push(`add a ${n.toLowerCase()}`));
    const suggestion = changes.length ? `Suggested fix: ${changes.slice(0, 4).join("; ")}${changes.length > 4 ? `; plus ${changes.length - 4} more change${changes.length - 4 > 1 ? "s" : ""}` : ""}.` : "I couldn’t find an automatic fix – try moving or resizing the rooms by hand.";
    return { text: `${rule.detail} ${why}`, suggestion, canFix: changes.length > 0, source: "built-in" };
  }

  /* ===================== 6. cost estimate ===================== */
  // Sample rates per sq ft – placeholders to edit for your area, not real quotes.
  const RATES = {
    USD: { symbol: "$", basic: 150, standard: 220, premium: 350 },
    EUR: { symbol: "€", basic: 140, standard: 200, premium: 320 },
    GBP: { symbol: "£", basic: 130, standard: 190, premium: 300 },
    INR: { symbol: "₹", basic: 1800, standard: 2500, premium: 3800 },
    AUD: { symbol: "A$", basic: 220, standard: 320, premium: 480 },
  };
  function estimateCost(project) {
    const plot = K.plotDefaults(project.plot);
    const cur = RATES[plot.currency] || RATES.USD;
    const rate = Number(plot.rate) > 0 ? Number(plot.rate) : cur[plot.quality] || cur.standard;
    const a = K.areas(project);
    const kitchens = project.rooms.filter((r) => C.categoryOf(r) === "kitchen").length;
    const fullBaths = project.rooms.filter((r) => C.categoryOf(r) === "bathroom" && r.subtype !== "half-bath").length;
    const halfBaths = project.rooms.filter((r) => r.subtype === "half-bath").length;
    const lines = [
      { label: "Living spaces", value: a.living * rate },
      { label: "Garage", value: a.garage * rate * 0.6 },
      { label: "Outdoor areas", value: a.outdoor * rate * 0.35 },
      { label: "Kitchen fit-out", value: kitchens * rate * 60 },
      { label: "Bathroom fit-out", value: fullBaths * rate * 35 + halfBaths * rate * 18 },
    ].filter((l) => l.value > 0);
    const total = lines.reduce((s, l) => s + l.value, 0);
    const fmt = (v) => cur.symbol + Math.round(v).toLocaleString(plot.currency === "INR" ? "en-IN" : "en-US");
    return {
      lines, total, low: total * 0.88, high: total * 1.12, rate, builtUp: a.builtUp, fmt,
      shares: [["Structure & shell", 0.42], ["Finishes", 0.25], ["Plumbing, electrical & HVAC", 0.2], ["Fees & contingency", 0.13]].map(([l, p]) => ({ label: l, value: total * p })),
      qualityLabel: `${plot.quality} quality`, rateLabel: `${fmt(rate)}/sq ft`,
    };
  }

  /* ===================== 7. optional real AI model ===================== */
  const endpoint = () => (window.BP_CONFIG && window.BP_CONFIG.aiEndpoint) || "";
  // Qwen is required for every AI request.
  const qwenOnly = () => true;
  const status = { lastError: null, lastOk: null };
  async function remote(task, payload) {
    await window.BPBackend?.ready;
    if (window.navigator?.onLine === false) { status.lastError = { code: "offline", message: "You’re offline." }; return null; }
    if (!endpoint()) { status.lastError = { code: "off", message: window.BP_CONFIG?.aiDiagnostic || "Qwen isn't connected on this site. Check /api/config on the Render Node web service and refresh." }; return null; }
    try {
      const headers = { "Content-Type": "application/json" };
      const token = await window.BPBackend?.accessToken?.().catch(() => null);
      if (token) headers.Authorization = `Bearer ${token}`; // lets the server check the login and daily allowance
      const res = await fetch(endpoint(), { signal: AbortSignal.timeout(60000), method: "POST", headers, body: JSON.stringify({ task, ...payload }) });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        status.lastError = { code: body.code || `http-${res.status}`, message: body.error || `The AI server answered HTTP ${res.status}.`, http: res.status };
        return null;
      }
      const out = await res.json().catch(() => null);
      if (!out || typeof out !== "object" || out.source !== "Qwen") {
        status.lastError = { code: "invalid-response", message: "The AI server did not return a valid Qwen response. Check the Render API route and deployed commit." };
        return null;
      }
      status.lastOk = { at: Date.now(), task, model: out.model };
      status.lastError = null;
      return out;
    } catch (err) {
      status.lastError = { code: err?.name === "TimeoutError" ? "timeout" : "network", message: err?.name === "TimeoutError" ? "Qwen took too long to answer." : "Couldn’t reach the AI server." };
      return null;
    }
  }
  // Reads the description with the built-in parser, then adds what Qwen understood – but only the items the server
  // could match to the user's own words (each comes with a quote). Only the typed text is sent.
  async function understand(text, defaults = {}) {
    const local = parseBrief(text, defaults);
    const out = await remote("brief", { text: String(text).slice(0, 1200) });
    if (!out || typeof out !== "object") return { brief: local, source: "error", error: status.lastError?.message || "Qwen didn’t answer." };
    const added = mergeQwen(local, out);
    local.source = "Qwen";
    return { brief: local, source: "Qwen", model: out.model, added, dropped: Array.isArray(out.dropped) ? out.dropped.slice(0, 8) : [], unclear: Array.isArray(out.unclear) ? out.unclear : [] };
  }
  /* The model chooses actions from a fixed list (a JSON schema, like function calling). Each action is turned
   * into one of the editor's own commands, run by the built-in command engine, and the editor then checks
   * the result with the plan engine before keeping it. Only room names, types and sizes are sent. */
  const clean = (v) => String(v ?? "").replace(/[.;\n]+/g, " ").trim().slice(0, 40);
  function actionToCommand(a) {
    if (!a || typeof a !== "object") return null;
    const room = clean(a.room), target = clean(a.target), amount = Number.isFinite(a.amountFt) ? Math.round(clamp(a.amountFt, 1, 60)) : 4;
    switch (a.action) {
      case "add_room": return a.roomType ? `add a ${clean(a.roomType)}${target ? ` next to ${target}` : ""}` : null;
      case "remove_room": return room && `remove ${room}`;
      case "resize_room": return room && ["bigger", "smaller", "wider", "narrower", "longer", "shorter"].includes(a.direction) && `make ${room} ${a.direction} by ${amount} ft`;
      case "move_room": return room && ["north", "south", "east", "west"].includes(a.direction) && `move ${room} ${a.direction} ${amount} ft`;
      case "move_next_to": return room && target && `move ${room} next to ${target}`;
      case "swap_rooms": return room && target && `swap ${room} and ${target}`;
      case "rename_room": return room && a.newName && `rename ${room} to ${clean(a.newName)}`;
      case "rotate_room": return room && `rotate ${room}`;
      case "furnish": return `furnish ${room || "everything"}`;
      case "add_opening": return room && (["archway", "main entrance"].includes(a.openingKind) || Object.hasOwn(C.OPENING_TYPES, a.openingKind)) && `add a ${a.openingKind} to ${room}${["north", "south", "east", "west"].includes(a.side) ? ` on the ${a.side} side` : ""}`;
      case "add_door_between": return room && target && `add a door between ${room} and ${target}`;
      case "lock_room": return room && `lock ${room}`;
      case "fix_all": return "fix all problems";
      case "check": return "check";
      case "cost": return "how much will it cost";
      default: return null;
    }
  }
  const planSummary = (project) => project.rooms.map((r) => ({ name: r.name, type: C.subtypeOf(r).label, x: r.x * FT, y: r.y * FT, w: r.w * FT, h: r.h * FT }));
function planAnswer(kind, subject, project) {
    const rooms = project.rooms;
    const match = rooms.filter(r => subject && r.name.toLowerCase() === subject.toLowerCase());
    const measurements = r => r.name + " measures " + (r.w*FT) + " × " + (r.h*FT) + " ft (" + (r.w*r.h*FT*FT) + " sq ft).";
    if (subject && match.length !== 1) return "Which room do you mean? Choose its exact name from the plan.";
    switch (kind) {
      case "rooms": return rooms.length ? "The plan contains " + rooms.length + " spaces: " + rooms.map(r=>r.name).join(", ") + "." : "The plan is empty.";
      case "dimensions": return match.length ? measurements(match[0]) : "Which room would you like measured?";
      case "plot": return "The current plot measures " + project.requirements.width + " × " + project.requirements.length + " ft.";
      case "checks": return K.validate(project).map(rule=>rule.id+" · "+rule.name+": "+rule.status).join(". ");
      case "cost": {
        const estimate=estimateCost(project);
        return "Planning estimate: "+estimate.fmt(estimate.low)+" to "+estimate.fmt(estimate.high)+" using "+estimate.rateLabel+". Actual contractor quotes may differ.";
      }
      case "furniture": {
        const items=(project.furniture || []).filter(f=>!match.length || K.roomContaining([match[0]],f));
        const counts=new Map();
        for (const f of items) { const name=C.FURNITURE_BY_ID[f.kind]?.label || f.kind; counts.set(name,(counts.get(name)||0)+1); }
        return items.length ? Array.from(counts,([n,c])=>n+" × "+c).join(", ")+ "." : "There are no placed furnishings in this space.";
      }
      case "study": {
        const room=rooms.find(r=>["study","home-office","library"].includes(r.subtype));
        return room ? "Consider the "+room.name+" because it is already designated for work or study. "+measurements(room)+" Noise levels require an on-site check." : "There is no dedicated study in this plan. Select a candidate room and ask for its dimensions to check desk placement.";
      }
      case "clarify": return "Which room and change do you have in mind? Use the room name shown on the canvas.";
      default: return "I can verify room sizes, plot dimensions, furnishings and design checks from this plan. I don’t have enough information to verify that request.";
    }
  }
  async function command(text, api) {
    const plan=api.project;
    const initialPlan = JSON.stringify({ requirements: plan.requirements, plot: plan.plot, rooms: plan.rooms, furniture: plan.furniture });
    const answer=(reply,source="plan")=>({reply,source,changed:false,lastRoomId:api.lastRoomId,commands:[]});
    const out=await remote("command",{text:String(text).slice(0,800),plot:plan.requirements,plan:planSummary(plan)});
    if (!out) return {reply:status.lastError?.message || "Qwen didn’t answer.",source:"error",changed:false,lastRoomId:api.lastRoomId,commands:[]};
    if (initialPlan !== JSON.stringify({ requirements: plan.requirements, plot: plan.plot, rooms: plan.rooms, furniture: plan.furniture })) {
      return answer("The plan changed while Qwen was responding. Please send the request again.", "error");
    }
    const actions=Array.isArray(out.actions)?out.actions:[];
    if (Array.isArray(out.dropped) && out.dropped.length) {
      return answer("I couldn't interpret every part of that request. Please use exact room names and try one change at a time.", "Qwen");
    }
    if (out.answerKind !== "edit" && actions.length) return answer(planAnswer(out.answerKind,out.subject,plan), "Qwen");
    if (!actions.length) {
      if (out.answerKind === "advice" && typeof out.advice === "string" && out.advice.trim()) {
        return answer(out.advice.trim(), "Qwen");
      }
      if (out.subject && !String(text).toLowerCase().includes(out.subject.toLowerCase())) {
        return answer("Which room do you mean? Please use its name from the plan.", "Qwen");
      }
      return answer(planAnswer(out.answerKind,out.subject,plan), "Qwen");
    }
    const editRequest=/^\s*(?:(?:please|kindly)\s+|(?:can|could|would)\s+you\s+(?:please\s+)?|i(?:'d like| want)(?: you)? to\s+)*(add|place|create|remove|delete|move|shift|resize|enlarge|shrink|expand|make|swap|rename|rotate|furnish|decorate|lock|fix|repair|turn|change|put|increase|decrease)\b/i;
    if (!editRequest.test(text) || /\b(do not|don't|don't ever|never|without|what if|hypothetical)\b/i.test(text)) return answer(planAnswer(out.answerKind,out.subject,plan));
    const names=plan.rooms.map(r=>r.name.toLowerCase());
    const exact=name=> names.filter(n=>n===name.toLowerCase()).length===1;
    const types=Object.values(C.SUBTYPES).flatMap(r=>[r.id,r.label].map(x=>x.toLowerCase().replace(/-/g," ")));
    const commands=[];
    const requestText = text.toLowerCase().replace(/[^a-z0-9.]+/g, " ").trim();
    const included = value => requestText.includes(String(value).toLowerCase().replace(/[^a-z0-9.]+/g, " ").trim());
    const intent = {
      add_room: /\b(add|place|create)\b/, remove_room: /\b(remove|delete)\b/,
      resize_room: /\b(resize|enlarge|shrink|expand|make|increase|decrease)\b/,
      move_room: /\b(move|shift)\b/, move_next_to: /\b(move|shift|place)\b/,
      swap_rooms: /\b(swap)\b/, rename_room: /\b(rename|change)\b/,
      rotate_room: /\b(rotate|turn)\b/, furnish: /\b(furnish|decorate)\b/,
      add_opening: /\b(add|place|create)\b/, add_door_between: /\b(add|place|create)\b/,
      lock_room: /\b(lock)\b/, fix_all: /\b(fix|repair)\b/,
    };
    for (const action of actions) {
      if (intent[action.action] && !intent[action.action].test(requestText)) return answer("Please state the exact change you want.", "Qwen");
      if ([action.room, action.target].filter(Boolean).some(name=>!exact(name))) return answer(planAnswer("clarify",null,plan));
      if ([action.room, action.target, action.newName].filter(Boolean).some(name=>!included(name))) return answer("Please state the exact room names and the requested change.", "Qwen");
      if (action.amountFt != null && !included(action.amountFt)) return answer("Please specify the distance or size you want in feet.", "Qwen");
      if (["move_room", "resize_room"].includes(action.action) && action.amountFt == null) return answer("Please specify the change in feet.", "Qwen");
      if (action.action === "add_room" && action.roomType && !included(action.roomType)) return answer("Please specify the type of room to add.", "Qwen");
      if (action.action === "resize_room" && action.direction && !included(action.direction)) return answer("Please confirm how the room should be resized.", "Qwen");
      if (action.action === "furnish" && !action.room && !/\b(all|everything|entire|whole)\b/.test(requestText)) return answer("Which room should I furnish?", "Qwen");
      if (action.action === "fix_all" && !/\b(all|everything|entire|whole)\b/.test(requestText)) return answer("Please specify whether you want to fix all checks.", "Qwen");
      const directions = { north: /\b(north|up)\b/, south: /\b(south|down)\b/, east: /\b(east|right)\b/, west: /\b(west|left)\b/ };
      for (const direction of [action.direction, action.side]) {
        if (directions[direction] && !directions[direction].test(requestText)) return answer("Please confirm the direction.", "Qwen");
      }
      if (action.action==="add_room" && !types.includes(String(action.roomType).toLowerCase().replace(/-/g," "))) return answer("Choose a room type from the Add items palette.");
      if (action.action==="remove_room" && !/\b(remove|delete)\b/i.test(text)) return answer("Please explicitly request removal and name the room.");
      const cmd=actionToCommand(action);
      if (!cmd) return answer(planAnswer("clarify",null,plan));
      commands.push(cmd);
    }
    const result=runCommands(commands.join(". "),api);
    return {...result,source:"Qwen",commands};
  }

  // Ask the model for repair ideas; each idea comes back as editor commands for the editor to test
  async function repairIdeas(failing, project) {
    const out = await remote("repair", {
      rule: failing.map((r) => ({ id: r.id, name: r.name, detail: r.detail, items: (r.items || []).slice(0, 6).map((i) => i.text) })),
      rooms: planSummary(project), plot: { width: project.requirements.width, length: project.requirements.length },
    });
    if (!Array.isArray(out?.ideas)) return [];
    return out.ideas.slice(0, 3).map((i) => ({ why: String(i?.why || "").slice(0, 200), commands: (Array.isArray(i?.actions) ? i.actions : []).slice(0, 6).map(actionToCommand).filter(Boolean) })).filter((i) => i.commands.length);
  }
  async function explainRemote(rule, project) {
    const out = await remote("explain", {
      rule: { id: rule.id, name: rule.name, detail: rule.detail, threshold: rule.threshold },
      rooms: planSummary(project),
    });
    if (!out?.text) return { text: status.lastError?.message || "Qwen could not explain this check.", source: "error" };
    return { text: out.text, source: "Qwen" };
  }

  window.BPAI = { status, qwenOnly, checkBrief, mergeQwen, KEYDEF, parseWishes, wishResult, wishLabel, actionToCommand, repairIdeas, parseBrief, understand, generate, solve, runCommands, command, findRoom, findSubtype, explain: explainRemote, explainLocal: explain, estimateCost, RATES, hasRemote: () => Boolean(endpoint()) && window.BP_CONFIG?.aiEnabled !== false, VARIANTS };
})();
