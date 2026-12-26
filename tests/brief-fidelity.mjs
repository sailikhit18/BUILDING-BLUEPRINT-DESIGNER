/* Does the AI read a description correctly and stick to it? Run: node tests/brief-fidelity.mjs */
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
const same = (a, b, m) => assert.equal(JSON.stringify(a), JSON.stringify(b), m);
const ctx = vm.createContext({ window: { BP_CONFIG: {} }, localStorage: { getItem: () => null } });
for (const n of ["catalog", "plan-core", "iso-icons", "template-layouts", "templates", "ai"]) vm.runInContext(fs.readFileSync(new URL(`../frontend/js/${n}.js`, import.meta.url), "utf8"), ctx);
const AI = ctx.window.BPAI;
const P = (t) => AI.parseBrief(t, { width: 40, length: 60 });
let b;
b = P("30x40 east facing plot, 2BHK with attached bathrooms, pooja room in the north-east, kitchen 10x12 in the south-east, no dining room, car parking");
assert.equal(b.width, 30); assert.equal(b.length, 40);
assert.equal(b.bedrooms, 2); assert.equal(b.bathrooms, 2); assert.equal(b.ensuiteAll, true);
assert.equal(b.entranceSide, "east"); assert(b.exclude.has("dining")); assert(b.carport);
same([...b.sizes.kitchen], [10, 12]);
same(b.zones.map((z) => z.key + ":" + z.zone).sort(), ["kitchen:south-east", "puja:north-east"]);
// "no garage" must never add a garage; the kitchen size is never taken as the plot
b = P("kitchen 10x12, no garage, 3 bedrooms");
assert.equal(b.garage, 0); assert.equal(b.width, 40); assert(b.assumed.some((a) => /plot/.test(a)));
b = P("plot 30 by 50, master bedroom 14 x 16, two balconies, without a patio");
assert.equal(b.width, 30); assert.equal(b.length, 50); same([...b.sizes["master-bedroom"]], [14, 16]); assert.equal(b.counts.balcony, 2); assert(b.exclude.has("patio"));
// nothing invented: a bare description gets defaults that are reported as assumptions
b = P("a nice house");
assert.equal(b.asked.length, 0); assert(b.assumed.length >= 1);
// "for my kids" is not a request for a kids' room; "double bed" is not 2 bedrooms
b = P("3 bedrooms for my kids and me, with a double bed in the master");
assert(!b.features.has("kids")); assert.equal(b.bedrooms, 3);
// strict mode adds nothing extra
b = AI.parseBrief("30x50, 2 bedrooms, 2 bathrooms, kitchen", { strict: true });
for (const o of AI.generate(b, 3)) { assert.equal(o.improv.length, 0, o.name); assert(!o.project.rooms.some((r) => ["dining-room", "patio", "foyer"].includes(r.subtype)), o.name); }
// every layout's checklist matches the plan engine, and excluded rooms are absent
b = P("35x50 north facing, 3 bhk, all bedrooms with attached bathrooms, no dining, no garage, utility area");
for (const o of AI.generate(b, 3)) {
  assert.equal(o.score, o.total, o.name + " passes the six checks");
  assert(!o.project.rooms.some((r) => r.subtype === "dining-room" || r.subtype.includes("garage")));
  const e = ctx.window.BPCore.mainEntrances(o.project.rooms)[0];
  assert.equal(e.o.side, "top", o.name + " entrance faces north");
}
// Qwen items are merged only as given; the merged brief records who understood what
b = P("2 bedrooms, a little shrine corner near the living room");
const added = AI.mergeQwen(b, { rooms: [{ type: "puja-room", evidence: "shrine corner" }], entranceSide: { side: "north", evidence: "north" } });
assert(added.includes("puja") && b.asked.find((a) => a.id === "room-puja").by === "Qwen");
console.log("Brief fidelity test passed: plot vs room sizes, counts, attached baths, directions, entrance side, exclusions, strict mode, Qwen merge.");
