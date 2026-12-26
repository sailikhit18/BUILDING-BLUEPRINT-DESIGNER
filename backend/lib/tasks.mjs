/* What Qwen is allowed to do, and how its replies are checked before the browser sees them.
 *
 * Anti-hallucination rules (enforced here, not just asked for in the prompt):
 *  1. Fixed JSON shapes. Unknown fields are dropped, values outside the allowed lists are dropped.
 *  2. Evidence. Every requirement Qwen extracts from a description must quote the user's own words.
 *     If the quote isn't really in the description, the item is thrown away.
 *  3. Numbers must be in the quote. "3 bedrooms" needs a 3 (or "three", or "3BHK") in the quoted words;
 *     a 12 × 14 kitchen needs 12 and 14 in the quote. Qwen cannot invent sizes or counts.
 *  4. Qwen never draws the plan. The browser's plan engine builds every layout, checks it, and shows a
 *     requirement-by-requirement checklist, so nothing is claimed that the engine didn't verify.
 */

/* ---------- vocabularies (the browser maps these onto its room catalogue) ---------- */
export const ROOM_TYPES = [
  "bedroom", "master-bedroom", "guest-bedroom", "kids-bedroom", "nursery", "bathroom", "ensuite", "powder-room",
  "kitchen", "dining", "living", "drawing-room", "family-room", "puja-room", "study", "home-office", "library",
  "laundry", "utility", "store-room", "pantry", "walk-in-closet", "servant-room", "staircase", "foyer", "home-gym",
  "media-room", "playroom", "balcony", "verandah", "porch", "patio", "deck", "garden", "terrace", "courtyard",
  "garage", "carport", "sunroom", "breakfast-nook",
];
export const WISH_KEYS = ["entrance", "foyer", "master-bedroom", "guest-bedroom", "kids-bedroom", "bedroom", "ensuite", "bathroom", "kitchen",
  "dining", "living", "home-office", "study", "library", "laundry", "pantry", "garage", "home-gym", "media-room", "playroom", "outdoor",
  "circulation", "puja-room", "drawing-room", "staircase", "utility"];
export const ZONES = ["north", "south", "east", "west", "north-east", "north-west", "south-east", "south-west", "centre"];
const SIDES = ["north", "south", "east", "west"];

/* ---------- schema helpers ---------- */
const S = (type, extra = {}) => ({ type, ...extra });
const EVIDENCE = S("string", { description: "the user's exact words this comes from, copied character for character" });
const obj = (properties, required = []) => S("object", { properties, required });

export const BRIEF_SCHEMA = obj({
  plot: obj({ width: S("number"), length: S("number"), evidence: EVIDENCE }, ["width", "length", "evidence"]),
  bedrooms: obj({ count: S("integer"), evidence: EVIDENCE }, ["count", "evidence"]),
  bathrooms: obj({ count: S("number"), evidence: EVIDENCE }, ["count", "evidence"]),
  rooms: S("array", { items: obj({
    type: S("string", { enum: ROOM_TYPES }),
    count: S("integer"),
    widthFt: S("number"), lengthFt: S("number"),
    zone: S("string", { enum: ZONES }),
    attachedTo: S("string", { enum: ["master-bedroom", "every-bedroom"] }),
    evidence: EVIDENCE,
  }, ["type", "evidence"]) }),
  exclude: S("array", { items: obj({ type: S("string", { enum: ROOM_TYPES }), evidence: EVIDENCE }, ["type", "evidence"]) }),
  entranceSide: obj({ side: S("string", { enum: SIDES }), evidence: EVIDENCE }, ["side", "evidence"]),
  adjacency: S("array", { items: obj({
    a: S("string", { enum: WISH_KEYS }), b: S("string", { enum: WISH_KEYS }),
    want: S("string", { enum: ["next-to", "near", "far-from"] }), evidence: EVIDENCE,
  }, ["a", "b", "want", "evidence"]) }),
  style: obj({ value: S("string", { enum: ["compact", "standard", "spacious"] }), evidence: EVIDENCE }, ["value", "evidence"]),
  openPlan: obj({ value: S("boolean"), evidence: EVIDENCE }, ["value", "evidence"]),
  setbacks: obj({ north: S("number"), south: S("number"), east: S("number"), west: S("number"), evidence: EVIDENCE }, ["evidence"]),
  unclear: S("array", { items: S("string"), description: "parts of the description you could not map to the fields above, quoted" }),
});

const ACTION = obj({
  action: S("string", { enum: ["add_room", "remove_room", "resize_room", "move_room", "move_next_to", "swap_rooms", "rename_room", "rotate_room",
    "furnish", "add_opening", "add_door_between", "lock_room", "fix_all", "check", "cost"] }),
  room: S("string"), target: S("string"), roomType: S("string"),
  direction: S("string", { enum: ["bigger", "smaller", "wider", "narrower", "longer", "shorter", "north", "south", "east", "west"] }),
  amountFt: S("number"),
  openingKind: S("string", { enum: ["door", "window", "archway", "main entrance", "french-door", "pocket-door", "bi-fold-door", "ventilator", "corner-window", "service-door"] }),
  side: S("string", { enum: SIDES }), newName: S("string"),
}, ["action"]);
export const COMMAND_SCHEMA = obj({
  answerKind: S("string", { enum: ["rooms", "dimensions", "plot", "checks", "furniture", "study", "cost", "clarify", "unknown", "edit", "advice"] }),
  subject: S("string"),
  advice: S("string"),
  actions: S("array", { items: ACTION }),
}, ["actions", "answerKind"]);
export const REPAIR_SCHEMA = obj({ ideas: S("array", { items: obj({ why: S("string"), actions: S("array", { items: ACTION }) }, ["why", "actions"]) }) }, ["ideas"]);
export const EXPLAIN_SCHEMA = obj({ text: S("string") }, ["text"]);

/* Keeps only what fits the schema: unknown keys, wrong types and out-of-list values are dropped (not guessed). */
export function coerce(value, schema) {
  if (schema.enum && !schema.enum.includes(value)) return undefined;
  switch (schema.type) {
    case "object": {
      if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
      const out = {};
      for (const [k, sub] of Object.entries(schema.properties || {})) {
        if (!Object.hasOwn(value, k) || value[k] === null) continue;
        const v = coerce(value[k], sub);
        if (v !== undefined) out[k] = v;
      }
      return (schema.required || []).every((k) => k in out) ? out : undefined;
    }
    case "array": return Array.isArray(value) ? value.map((v) => coerce(v, schema.items)).filter((v) => v !== undefined).slice(0, 40) : undefined;
    case "integer": { const n = typeof value === "string" ? Number(value) : value; return Number.isInteger(n) ? n : undefined; }
    case "number": { const n = typeof value === "string" ? Number(value) : value; return Number.isFinite(n) ? n : undefined; }
    case "boolean": return typeof value === "boolean" ? value : undefined;
    case "string": return typeof value === "string" ? value.slice(0, 200) : undefined;
    default: return undefined;
  }
}

/* ---------- grounding: is it really in the user's words? ---------- */
const WORDNUM = { zero: 0, a: 1, an: 1, one: 1, single: 1, two: 2, double: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12 };
export const normText = (s) => String(s || "").toLowerCase()
  .replace(/[×✕*]/g, "x").replace(/[‘’'`"“”]/g, "").replace(/[-–—_]/g, " ")
  .replace(/(\d)\s*(?:ft|feet|foot)\b/g, "$1").replace(/(\d)\s*x\s*(\d)/g, "$1 x $2")
  .replace(/(\d)([a-z])/g, "$1 $2").replace(/[^a-z0-9.x ]+/g, " ").replace(/\s+/g, " ").trim();
function numbersIn(evidence) {
  const n = normText(evidence);
  const out = new Set((n.match(/\d+(?:\.\d+)?/g) || []).map(Number));
  n.split(" ").forEach((w) => { if (w in WORDNUM) out.add(WORDNUM[w]); });
  return out;
}

/** Returns { brief, dropped[] } – only items whose evidence is in the text and whose numbers are in the evidence survive. */
export function groundBrief(raw, text) {
  const hay = normText(text);
  const dropped = [];
  const quoted = (ev) => { const e = normText(ev); return e.length >= 2 && e.length <= 160 && hay.includes(e); };
  const keep = (label, item, numbers = []) => {
    if (!item) return false;
    if (!quoted(item.evidence)) { dropped.push(`${label} – “${String(item.evidence || "").slice(0, 60)}” is not in your description`); return false; }
    const have = numbersIn(item.evidence);
    const missing = numbers.filter((n) => Number.isFinite(n) && !have.has(n));
    if (missing.length) { dropped.push(`${label} – the number ${missing.join(", ")} isn’t in “${item.evidence}”`); return false; }
    return true;
  };
  const b = {};
  if (raw.plot && keep("plot size", raw.plot, [raw.plot.width, raw.plot.length]) && raw.plot.width >= 15 && raw.plot.length >= 15 && raw.plot.width <= 300 && raw.plot.length <= 300) b.plot = raw.plot;
  if (raw.bedrooms && raw.bedrooms.count >= 0 && raw.bedrooms.count <= 8) {
    // "3BHK" counts as saying 3 bedrooms; "a bedroom" counts as 1
    if (keep("bedrooms", raw.bedrooms, raw.bedrooms.count > 1 ? [raw.bedrooms.count] : [])) b.bedrooms = raw.bedrooms;
  }
  if (raw.bathrooms && raw.bathrooms.count > 0 && raw.bathrooms.count <= 6) {
    if (keep("bathrooms", raw.bathrooms, raw.bathrooms.count > 1 ? [Math.floor(raw.bathrooms.count)] : [])) b.bathrooms = raw.bathrooms;
  }
  b.rooms = (raw.rooms || []).filter((r) => {
    const nums = [];
    if (r.count > 1) nums.push(r.count);
    if (r.widthFt) nums.push(r.widthFt);
    if (r.lengthFt) nums.push(r.lengthFt);
    if ((r.widthFt && !(r.widthFt >= 3 && r.widthFt <= 80)) || (r.lengthFt && !(r.lengthFt >= 3 && r.lengthFt <= 80))) { dropped.push(`${r.type} size out of range`); return false; }
    if (r.attachedTo === "every-bedroom" && !/\b(all|every|each)\b/.test(normText(r.evidence))) {
      dropped.push("Every-bedroom attachment was not stated");
      delete r.attachedTo;
    }
    if (r.zone && !normText(r.evidence).match(/north|south|east|west|centre|center|middle|ne|nw|se|sw/)) { dropped.push(`${r.type} position – no direction in “${r.evidence}”`); delete r.zone; }
    return keep(r.type, r, nums);
  }).slice(0, 30);
  b.exclude = (raw.exclude || []).filter((x) => keep(`no ${x.type}`, x) && /\b(no|not|without|dont|don t|do not|skip|exclude|avoid|except|nothing)\b/.test(normText(x.evidence)));
  if (raw.entranceSide && keep("entrance side", raw.entranceSide)) {
    if (normText(raw.entranceSide.evidence).includes(raw.entranceSide.side)) b.entranceSide = raw.entranceSide;
    else dropped.push(`entrance on the ${raw.entranceSide.side} – “${raw.entranceSide.evidence}” doesn’t say ${raw.entranceSide.side}`);
  }
  b.adjacency = (raw.adjacency || []).filter((w) => w.a !== w.b && keep(`${w.a} ${w.want} ${w.b}`, w));
  if (raw.style && keep("style", raw.style)) b.style = raw.style;
  if (raw.openPlan && keep("open plan", raw.openPlan)) b.openPlan = raw.openPlan;
  if (raw.setbacks && keep("setbacks", raw.setbacks, ["north", "south", "east", "west"].map((k) => raw.setbacks[k]).filter((v) => v !== undefined))) b.setbacks = raw.setbacks;
  b.unclear = (raw.unclear || []).filter((u) => typeof u === "string").slice(0, 6).map((u) => u.slice(0, 100));
  return { brief: b, dropped };
}

/* ---------- prompts ---------- */
const CHECKS = `The tool runs six geometric checks: A rooms use the application's drawing grid, B no overlapping rooms,
C minimum room size (area and width; NBC 2016 values for habitable rooms, kitchens, bathrooms and WCs, app defaults otherwise),
D every room has a door/entrance/archway (windows don't count), E rooms stay inside the plot,
F every room is reachable from the main entrance without passing through a bedroom or bathroom (en-suites and walk-in closets may open off their bedroom).`;

const BRIEF_RULES = `You read a home description and fill in a JSON form for a floor-plan tool. You are an extractor, not a designer.
RULES
- Only record what the user actually wrote. If something is not mentioned, LEAVE IT OUT. Never guess counts, sizes, rooms or directions.
- Every item needs "evidence": the user's exact words, copied character for character from the description (a short phrase).
- Numbers you output must appear in that evidence. Sizes are in feet; if the user gives metres, leave the size out.
- Synonyms: pooja / puja / mandir / prayer room → puja-room. hall / living hall / lounge → living. sit-out / sitout / veranda → verandah.
  wash area / utility area → utility. store / store room → store-room. car parking / parking → carport (garage only if they say garage).
  attached bathroom / attached bath / en-suite → ensuite (attachedTo "every-bedroom" when they say all/every/each bedroom, otherwise "master-bedroom").
  "N BHK" means bedrooms.count = N (the hall and kitchen go in rooms only if they describe them further).
  common bathroom / common toilet → bathroom. powder room / guest toilet / WC → powder-room. master / main / primary bedroom → master-bedroom.
- Directions: north is the top of the plot. "kitchen in the south-east / SE corner" → zone "south-east". "east facing house / entrance facing east / main door on the east" → entranceSide "east".
- "no dining", "without garage", "don't need a balcony" → exclude (evidence must contain the negative words).
- "office next to the entrance", "bedrooms away from the kitchen", "laundry near the garage" → adjacency. "quiet bedrooms" → bedroom far-from living.
- Put anything you could not map into "unclear" (quoted). Do not invent anything to fill gaps.
Return only JSON in this shape: ${JSON.stringify(BRIEF_SCHEMA)}`;

export const TASKS = {
  brief: {
    schema: BRIEF_SCHEMA,
    system: BRIEF_RULES,
    user: (b) => `Description:\n"""${b.text}"""`,
    maxTokens: 1500,
  },
  command: {
    schema: COMMAND_SCHEMA,
    system: `You turn a request about a home floor plan into actions from a fixed list. You never answer facts yourself – the app computes every number it shows.
- Use room names EXACTLY as they appear in the current plan. If the user names a room that is not in the plan, or it is ambiguous, return answerKind "clarify" and no actions.
- Only emit edit actions for an explicit request to change the plan (answerKind "edit"). For questions return no actions and pick the answerKind for the information asked (rooms, dimensions, plot, checks, furniture, cost, study).
- answerKind "unknown" for legal approval, structural safety, prices of materials, real-world conditions or anything outside the plan.
- For a request for general home-design ideas, choose "advice" and provide one or two brief, tentative suggestions in advice. Do not claim that the current plan has features or conditions you cannot verify. Do not include numerical dimensions, costs, legal requirements, compliance or safety guarantees.
- Directions: north = up, south = down, east = right, west = left. Distances in feet. Split a request into several actions if needed.
Return only JSON in this shape: ${JSON.stringify(COMMAND_SCHEMA)}`,
    user: (b) => `Plot in feet: ${JSON.stringify(b.plot)}\nCurrent rooms (x, y = top-left in feet): ${JSON.stringify(b.plan).slice(0, 5000)}\nRequest: """${b.text}"""`,
    maxTokens: 900,
  },
  repair: {
    schema: REPAIR_SCHEMA,
    system: `${CHECKS}\nSuggest up to 3 different small fixes for the failing checks, each a short reason plus a few actions from the fixed list, using room names exactly as given. The tool tests every idea and discards any that create new problems.\nReturn only JSON in this shape: ${JSON.stringify(REPAIR_SCHEMA)}`,
    user: (b) => `Failing checks: ${JSON.stringify(b.rule).slice(0, 2000)}\nRooms (x, y = top-left in feet, w, h in feet): ${JSON.stringify(b.rooms).slice(0, 4000)}\nPlot: ${JSON.stringify(b.plot || {})}`,
    maxTokens: 900,
  },
  explain: {
    schema: EXPLAIN_SCHEMA,
    system: `${CHECKS}\nIn 2–3 friendly sentences for a non-expert, explain why the failed check matters and what to change. Only mention rooms that are in the list. Never say the plan is approved, legal, safe or code-compliant.\nReturn only JSON: {"text": "..."}`,
    user: (b) => `Failed check: ${JSON.stringify(b.rule).slice(0, 1500)}\nRooms: ${JSON.stringify(b.rooms).slice(0, 3000)}`,
    maxTokens: 300,
  },
};

const str = (v, n = 80) => (typeof v === "string" ? v.slice(0, n) : undefined);
export const cleanAction = (a) => (a && typeof a === "object" ? Object.fromEntries(Object.entries({
  action: str(a.action, 30), room: str(a.room, 40), target: str(a.target, 40), roomType: str(a.roomType, 40), direction: str(a.direction, 12),
  amountFt: Number.isFinite(a.amountFt) ? Math.max(0, Math.min(60, a.amountFt)) : undefined, openingKind: str(a.openingKind, 20), side: str(a.side, 8), newName: str(a.newName, 40),
}).filter(([, v]) => v !== undefined)) : null);

/** Room names the model used must be in the plan; anything else is dropped. */
export function groundActions(actions, names) {
  const known = new Set(names.map((n) => String(n).toLowerCase()));
  const dropped = [];
  const kept = actions.map(cleanAction).filter(Boolean).filter((a) => {
    const needsRoom = !["add_room", "fix_all", "check", "cost", "furnish"].includes(a.action);
    for (const k of ["room", "target"]) {
      if (a[k] && !known.has(a[k].toLowerCase())) { dropped.push(`${a.action}: “${a[k]}” isn’t a room in this plan`); return false; }
    }
    if (needsRoom && !a.room) { dropped.push(`${a.action} without a room`); return false; }
    return true;
  });
  return { actions: kept.slice(0, 8), dropped };
}
