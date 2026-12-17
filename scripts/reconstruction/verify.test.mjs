import { createMachine } from "./machine.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { deflateSync } from "node:zlib";
import {
  scenarioCaptureFixture,
  SCENARIO_ORIGIN,
} from "../../tests/fixtures/browserScenarioCapture.ts";
import { pngFromIdat } from "../../tests/fixtures/pngChunk.ts";
import { createBrowserScenarioEvidence } from "../../dist/application/BrowserScenarioEvidence.js";
import { browserScenarioSchema } from "../../dist/domain/browserScenario.js";
import { createWebScreenshotArtifact } from "../../dist/domain/webScreenshot.js";
import { screen, transitions } from "./screen.mjs";
import { reconstruct } from "./run.mjs";
import { build, repair } from "./project.mjs";

function fixture(score, missing = false, initial = 0) {
  const capture = scenarioCaptureFixture([]);
  const scenario = browserScenarioSchema.parse({
    browser: { mode: "launch", executable_path: process.execPath },
    start_url: { url: SCENARIO_ORIGIN + "/", query: [] },
    actions: [
      {
        step_id: "browse",
        action: "click",
        locator: { kind: "css", selector: "#add" },
      },
    ],
  });
  capture.steps[1].action = "click";
  for (const [i, step] of capture.steps.entries()) {
    const value = i ? score : initial;
    const text =
      '<main><output id="points">' +
      value +
      '</output><button id="add" style="color:#fff;background:url(https://invalid.test)" onclick="bad()">追加</button><script>bad()</script><input value="do-not-copy"><span>&lt;img src=x&gt;</span></main>';
    step.artifacts.dom = {
      state: "captured",
      value: {
        text,
        bytes: Buffer.byteLength(text),
        sha256: createHash("sha256").update(text).digest("hex"),
      },
    };
    if (!missing)
      step.artifacts.screenshot = {
        state: "captured",
        value: createWebScreenshotArtifact(
          pngFromIdat(1, 1, 6, deflateSync(Buffer.from([0, value, 0, 0, 255]))),
        ),
      };
  }
  return createBrowserScenarioEvidence(
    scenario,
    { source: capture, facts: capture },
    { id: "fixture", name: "fixture", version: "1" },
  );
}
async function setup(t) {
  const folder = await mkdtemp(join(tmpdir(), "rea-model-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const save = async (name, value) => {
    const path = join(folder, name);
    await writeFile(path, JSON.stringify(value));
    return path;
  };
  return { save, out: join(folder, "project") };
}
const json = async (out, file) =>
  JSON.parse(await readFile(join(out, file), "utf8"));
test("projects only inert components, records score changes, compares pixels and detects drift", async (t) => {
  const { save, out } = await setup(t);
  const first = fixture(3);
  const input = await save("input.json", first);
  const result = await reconstruct(
    input,
    out,
    await save("candidate.json", fixture(4)),
  );
  assert.equal(result.click_bindings, 1);
  assert.equal(result.visual_status, "different");
  const model = await json(out, "model.json");
  assert.equal(model.source.evidence_id, first.evidence_id);
  assert.deepEqual(model.transitions[0].observedNumericChanges, [
    { id: "points", before: 0, after: 3, delta: "3" },
  ]);
  const page = join(out, "site/index.html");
  const html = await readFile(page, "utf8");
  assert.match(
    html,
    /href="state-1.html" class="control" style="color:#fff">追加/u,
  );
  assert.match(html, /&lt;img src=x&gt;/u);
  assert.doesNotMatch(html, /bad\(\)|<script|invalid\.test|do-not-copy/u);
  const report = await json(out, "comparison.json");
  assert.equal(report.pixels[0].diff.status, "identical");
  assert.equal(report.pixels[1].diff.changed_pixels, 1);
  const image = report.pixels[1].diff.image;
  assert.equal(
    createHash("sha256")
      .update(await readFile(join(out, image.file)))
      .digest("hex"),
    image.sha256,
  );
  await build(out, model, true);
  await writeFile(page, "edited");
  await assert.rejects(build(out, model, true));
  const recovered = await repair(out, model);
  assert.equal(recovered.status, "recovered");
  assert.equal(
    await readFile(join(recovered.destination, "site/index.html"), "utf8"),
    html,
  );
  await assert.rejects(reconstruct(input, out), { code: "EEXIST" });
  assert.equal(await readFile(page, "utf8"), "edited");
});
test("missing images remain unknown and tampered Evidence never publishes", async (t) => {
  const { save, out } = await setup(t);
  const bad = JSON.parse(JSON.stringify(fixture(3)));
  bad.normalized_result.duration_ms++;
  await assert.rejects(
    reconstruct(await save("tampered.json", bad), out),
    /Evidence/u,
  );
  await reconstruct(
    await save("original.json", fixture(3)),
    out,
    await save("missing.json", fixture(3, true)),
  );
  assert.equal(
    (await json(out, "comparison.json")).pixels[0].diff.status,
    "unknown",
  );
});

test("ambiguous targets and failed steps never become active bindings", () => {
  const record = fixture(1);
  const [initial, next] = record.normalized_result.steps;
  const action = record.parameters.actions[0];
  const duplicate = structuredClone(initial);
  duplicate.artifacts.dom.value.text += '<button id="add">duplicate</button>';
  assert.equal(screen(duplicate, next, action).clickIndex, null);
  const failed = { ...next, status: "failed" };
  const states = [screen(initial, failed, action), screen(failed)];
  assert.equal(states[0].clickIndex, null);
  assert.deepEqual(transitions(states)[0].observedNumericChanges, []);
  const truncated = {
    state: "truncated",
    observed: 123,
    retained: 0,
    reason: "limit",
  };
  const page = screen({
    ...initial,
    artifacts: { ...initial.artifacts, dom: truncated },
  });
  assert.deepEqual(page.dom_omission, truncated);
  assert.deepEqual(page.nodes, []);
});

test("multi-trace graphs distinguish alternative destinations and separate validation", async (t) => {
  const { save, out } = await setup(t);
  const input = await save("first.json", fixture(3));
  const alternate = await save("other.json", fixture(4));
  const result = await reconstruct(input, out, undefined, {
    trace: [alternate],
  });
  assert.equal(result.memory.shared, 1);
  assert.equal(result.unique_screens, 3);
  assert.equal(result.click_bindings, 0);
  assert.equal(result.ambiguous_routes, 1);
  const graph = await json(out, "graph.json");
  const model = await json(out, "model.json");
  assert.deepEqual(
    model.transitions.map((edge) => edge.from),
    [0, 2],
  );
  assert.equal(graph.routes[0].choices.length, 2);
  assert.equal(graph.hypotheses[0].status, "ambiguous");
  assert.equal(
    createMachine(graph).advance(
      model.states[0].identity,
      model.states[0].clickIndex,
    ).status,
    "ambiguous",
  );
  assert.doesNotMatch(
    await readFile(join(out, "site/index.html"), "utf8"),
    /href="state-1.html" class="control"/u,
  );
  const validation = out + "-validated";
  const checked = await reconstruct(input, validation, undefined, {
    holdout: [alternate],
    reuse: join(out, "model.json"),
    sha256: result.model_sha256,
  });
  assert.deepEqual(checked.memory, { reused: 3, shared: 1, parsed: 0 });
  assert.equal(checked.contradicted_routes, 1);
  assert.equal(checked.click_bindings, 0);
  const check = await json(validation, "graph.json");
  assert.equal(check.routes[0].choices.length, 1);
  assert.equal(
    check.validation[0].outcomes[0].counters[0].status,
    "contradicted",
  );
  assert.equal(check.hypotheses[0].status, "contradicted");
});
test("reuses verified screens and validates numerical predictions on separate data", async (t) => {
  const { save, out } = await setup(t);
  const source = await save("a.json", fixture(3));
  const other = await save("b.json", fixture(5, false, 2));
  const sample = await save("c.json", fixture(9, false, 6));
  await assert.rejects(
    reconstruct(source, out, undefined, { holdout: [source] }),
    /Evidence/u,
  );
  const first = await reconstruct(source, out);
  const reuse = join(out, "model.json");
  await assert.rejects(
    reconstruct(source, out + "-bad", undefined, { reuse, sha256: "wrong" }),
    /SHA-256/u,
  );
  const target = out + "-next";
  const summary = await reconstruct(source, target, undefined, {
    trace: [other],
    holdout: [sample],
    reuse,
    sha256: first.model_sha256,
  });
  assert.deepEqual(summary.memory, { reused: 2, shared: 0, parsed: 4 });
  const graph = await json(target, "graph.json");
  const rule = graph.hypotheses[0];
  assert.equal(rule.choices[0].observations.length, 2);
  assert.equal(graph.validation[0].outcomes[0].counters[0].status, "confirmed");
  assert.equal(graph.validation[0].outcomes[0].status, "unknown");
  assert.deepEqual(
    createMachine(graph).predict(rule.scope, rule.control, "points", 10),
    { status: "inferred", value: "13" },
  );
  const stale = await json(out, "model.json");
  stale.projection_version = "obsolete";
  const bytes = JSON.stringify(stale);
  const path = await save("old.json", stale);
  const fresh = await reconstruct(source, out + "-fresh", undefined, {
    reuse: path,
    sha256: createHash("sha256").update(bytes).digest("hex"),
  });
  assert.equal(fresh.memory.parsed, 2);
});
test("projects simple CSS cascade without remote styles, scripts or conditional guesses", () => {
  const [step] = fixture(1).normalized_result.steps;
  step.artifacts.dom.value.text =
    '<style>button{color:#111;width:90%}.b{color:#222}.a{color:#333}#btn{padding:4px!important;background-image:url(https://invalid.test)}@media screen{button{gap:5px}}</style><button class="a b" id="btn" style="padding:1px">ok</button>';
  const projected = screen(step);
  assert.deepEqual(projected.nodes[0].style, {
    color: "#333",
    width: "90%",
    padding: "4px",
  });
  assert.equal(projected.stats.omittedStyles, 2);
});
