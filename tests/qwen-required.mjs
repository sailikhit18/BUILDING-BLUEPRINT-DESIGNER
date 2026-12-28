import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

let reply = {};
let status = 200;
let release;
let delay = false;
const context = vm.createContext({
  window: { BP_CONFIG: { aiEndpoint: "/api/ai" } },
  AbortSignal,
  fetch: async () => {
    if (delay) await new Promise(resolve => { release = resolve; });
    return { ok: status === 200, status, json: async () => status === 200 ? { source: "Qwen", ...reply } : reply };
  },
});
for (const name of ["catalog", "plan-core", "iso-icons", "template-layouts", "templates", "ai"]) {
  vm.runInContext(fs.readFileSync(new URL(`../frontend/js/${name}.js`, import.meta.url), "utf8"), context);
}
const { BPAI: AI, BPTemplates: templates } = context.window;
const template = templates.TEMPLATES[0];
const { project } = templates.instantiate(template, templates.footprintFt(template), {});
const originalName = project.rooms[0].name;
const api = { project };

status = 503;
reply = { error: "Qwen is unavailable" };
let result = await AI.command(`Rename ${originalName} to Family Room`, api);
assert.equal(result.source, "error");
assert.equal(project.rooms[0].name, originalName);
result = await AI.understand("A house with three bedrooms", {});
assert.equal(result.source, "error");
result = await AI.explain({ id: "D", name: "Door", detail: "No door" }, project);
assert.equal(result.source, "error");

status = 200;
reply = { answerKind: "dimensions", subject: originalName, actions: [] };
result = await AI.command(`What size is ${originalName}?`, api);
assert.equal(result.source, "Qwen");
assert.match(result.reply, /measures/);
result = await AI.command("What size is the ballroom?", api);
assert.match(result.reply, /Which room/);

reply = { answerKind: "advice", advice: "Consider a flexible seating arrangement.", actions: [] };
result = await AI.command("Suggest a design idea", api);
assert.equal(result.reply, reply.advice);
assert.equal(result.source, "Qwen");

reply = { answerKind: "edit", actions: [{ action: "rename_room", room: originalName, newName: "Family Room" }] };
result = await AI.command(`Rename ${originalName} to Family Room`, api);
assert.equal(result.source, "Qwen");
assert.equal(result.changed, true);
assert.equal(project.rooms[0].name, "Family Room");
project.rooms[0].name = originalName;
reply = { answerKind: "edit", actions: [{ action: "rename_room", room: originalName, newName: "Invented Room" }] };
result = await AI.command(`Rename ${originalName} to Family Room`, api);
assert.equal(result.changed, false);
assert.equal(project.rooms[0].name, originalName);
reply = { answerKind: "edit", actions: [{ action: "rename_room", room: originalName, newName: "Family Room" }], dropped: ["An unknown room"] };
result = await AI.command(`Rename ${originalName} to Family Room and move the Ballroom`, api);
assert.equal(result.changed, false);
assert.equal(project.rooms[0].name, originalName);
reply = { answerKind: "edit", actions: [{ action: "rename_room", room: originalName, newName: "Family Room" }] };
delay = true;
const pending = AI.command(`Rename ${originalName} to Family Room`, api);
await new Promise(resolve => setImmediate(resolve));
project.requirements.width += 2;
release();
result = await pending;
assert.equal(result.source, "error");
assert.match(result.reply, /changed/);
assert.equal(project.rooms[0].name, originalName);
console.log("Qwen-required checks passed: failures, grounded answers, advice and stale-plan protection.");
