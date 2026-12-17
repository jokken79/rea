import { createMachine } from "./machine.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
const read = (name) => readFile(new URL(name, import.meta.url), "utf8");
const model = JSON.parse(await read("model.json"));
const graph = JSON.parse(await read("graph.json"));
const machine = createMachine(graph);
const checks = JSON.parse(await read("checks.json"));
test("記録された画面と遷移", async () => {
  assert.equal(model.states.length, checks.length);
  assert.equal(
    model.transitions.length,
    model.states.length - model.sources.length,
  );
  const edges = new Map(model.transitions.map((edge) => [edge.from, edge]));
  for (const [i, state] of model.states.entries()) {
    const html = await read(
      "site/" + (i === 0 ? "index" : "state-" + i) + ".html",
    );
    assert.equal(checks[i].step, state.id);
    assert.equal(
      createHash("sha256").update(html).digest("hex"),
      checks[i].sha256,
    );
    assert.doesNotMatch(html, /<(?:script|iframe|object|embed|form)\b/iu);
    if (i + 1 === checks.length || state.trace !== model.states[i + 1].trace) {
      assert.equal(edges.has(i), false);
      continue;
    }
    const transition = edges.get(i);
    const decision = machine.advance(state.identity, state.clickIndex);
    if (state.linked)
      assert.deepEqual(decision, {
        status: "observed",
        target: model.states[i + 1].identity,
      });
    else
      assert.equal(
        ["unknown", "ambiguous", "contradicted"].includes(transition.binding),
        true,
      );
    assert.equal(transition.from, i);
    assert.equal(transition.to, i + 1);
    assert.equal(transition.action, model.states[i + 1].action);
    const next = 'href="state-' + (i + 1) + '.html"';
    assert.equal(html.split(next).length - 1, state.linked ? 2 : 1);
    const before = new Map(state.counters),
      after = new Map(model.states[i + 1].counters);
    for (const change of transition.observedNumericChanges) {
      assert.equal(before.get(change.id), change.before);
      assert.equal(after.get(change.id), change.after);
      assert.equal(
        BigInt(change.after) - BigInt(change.before),
        BigInt(change.delta),
      );
    }
  }
});
