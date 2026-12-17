import { mkdir, writeFile, copyFile, constants } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseCliJsonInput } from "../../dist/cli/cliJsonInput.js";
import { parseEvidence } from "../../dist/domain/evidence.js";
import { retainedBrowserScenarioCaptureSchema } from "../../dist/domain/browserScenarioCapture.js";
import { compareBrowserScenarios } from "../../dist/domain/browserScenarioDiff.js";
import { comparePngScreenshots } from "../../dist/domain/pngVisualDiff.js";
import { learn, projectTrace } from "./graph.mjs";
import { createMemory, digest } from "./memory.mjs";
import { parseArgs } from "node:util";
import { build } from "./project.mjs";

async function load(path) {
  const input = await parseCliJsonInput(resolve(path), "reconstruct");
  if (!input.ok) throw new Error("JSON を読み込めません: " + path);
  let record;
  try {
    record = parseEvidence(input.value);
  } catch (cause) {
    throw new Error("Evidence の形式または識別子が一致しません: " + path, {
      cause,
    });
  }
  if (
    record.operation !== "capture_browser_scenario" ||
    record.confidence !== "observed"
  )
    throw new Error(
      "capture_browser_scenario の完全な観測 Evidence を指定してください: " +
        path,
    );
  const parsed = retainedBrowserScenarioCaptureSchema.safeParse(
    record.normalized_result,
  );
  if (!parsed.success)
    throw new Error("ブラウザー記録の検証に失敗しました: " + path);
  const { evidence_id, parameters, authority, limitations } = record;
  return {
    source: {
      path,
      evidence_id,
      authority,
      limitations: [...limitations, ...parsed.data.limitations],
      coverage: parsed.data.completeness,
    },
    capture: parsed.data,
    actions: parameters.actions,
  };
}

async function compare(before, after, output) {
  const result = compareBrowserScenarios({
    before_scenario: before,
    after_scenario: after,
    normalization: { rules: [] },
  });
  const pixels = [];
  const contextMismatch = result.alignment.failures.some(
    (item) => item.code === "capture_context_mismatch",
  );
  const review = result.alignment.failures.map((row) => ({
    step: row.step_id,
    reason: row.code,
  }));
  for (const row of result.steps) {
    const a = before.steps[row.before_step_index],
      b = after.steps[row.after_step_index];
    const left = a.artifacts.screenshot,
      right = b.artifacts.screenshot;
    const reasons = [];
    if (contextMismatch) reasons.push("capture_context_mismatch");
    if (
      a.action !== b.action ||
      a.status !== "completed" ||
      b.status !== "completed"
    )
      reasons.push("action");
    if (a.step_index !== b.step_index) reasons.push("order");
    if (left.state !== "captured" || right.state !== "captured")
      reasons.push("screenshot");
    let diff = { status: "unknown", reasons };
    if (!reasons.length) {
      diff = comparePngScreenshots({
        before: left.value,
        after: right.value,
        channel_threshold: 0,
        include_diff_image: true,
      });
    }
    if (diff.diff_image) {
      const file = "diff-" + row.before_step_index + ".png";
      const { diff_image, ...metrics } = diff;
      const { data_base64, ...identity } = diff_image;
      await writeFile(join(output, file), Buffer.from(data_base64, "base64"), {
        flag: "wx",
        mode: 0o600,
      });
      diff = { ...metrics, image: { file, ...identity } };
    }
    pixels.push({
      step: row.step_id,
      before: left.state,
      after: right.state,
      diff,
    });
    if (diff.status !== "identical")
      review.push({ step: row.step_id, reason: "pixels", status: diff.status });
    for (const item of row.artifact_diffs)
      review.push({
        step: row.step_id,
        reason: item.artifact,
        status: item.status,
      });
  }
  return { scenario: result, pixels, review };
}

async function loadRuns(source, options, memory) {
  const seen = new Set([source.source.evidence_id]);
  const more = async (paths, training) => {
    const runs = [];
    for (const path of paths ?? []) {
      const run = await load(path);
      if (seen.has(run.source.evidence_id))
        throw new Error("同じ Evidence を重複して学習・検証に使用できません。");
      seen.add(run.source.evidence_id);
      runs.push(projectTrace(run, training ? runs.length + 1 : 0, memory));
    }
    return runs;
  };
  return {
    runs: [
      projectTrace(source, 0, memory),
      ...(await more(options.trace, true)),
    ],
    holdouts: await more(options.holdout, false),
  };
}

export async function reconstruct(input, output, candidate, options = {}) {
  const source = await load(input);
  const other = candidate === undefined ? undefined : await load(candidate);
  const memory = await createMemory(options);
  const { runs, holdouts } = await loadRuns(source, options, memory);
  const { graph, ...walkthrough } = learn(runs, holdouts);
  const { states } = walkthrough;
  const model = {
    version: 2,
    source: source.source,
    projection_version: memory.version,
    ...walkthrough,
    limitations: [
      "DOM snapshots, basic selectors and selected inline styles only. External CSS, scripts, media, input values and canvas contents are omitted.",
      "Navigation follows recorded order. Click bindings are inferred from unique simple locators. Numeric changes do not establish game rules or causality.",
      "Server logic, unobserved routes and functional equivalence are unknown.",
    ],
  };
  await mkdir(output, { mode: 0o700 });
  const report = other
    ? {
        candidate: other.source,
        ...(await compare(source.capture, other.capture, output)),
      }
    : undefined;
  const save = (name, data) =>
    writeFile(join(output, name), JSON.stringify(data, null, 2) + "\n", {
      flag: "wx",
      mode: 0o600,
    });
  const serialized = JSON.stringify(model) + "\n";
  await writeFile(join(output, "model.json"), serialized, {
    flag: "wx",
    mode: 0o600,
  });
  await save("graph.json", graph);
  if (report) await save("comparison.json", report);
  await copyFile(
    new URL("./project.mjs", import.meta.url),
    join(output, "build.mjs"),
    constants.COPYFILE_EXCL,
  );
  await copyFile(
    new URL("./machine.mjs", import.meta.url),
    join(output, "machine.mjs"),
    constants.COPYFILE_EXCL,
  );
  const checks = await build(output, model);
  await save("checks.json", checks);
  await copyFile(
    new URL("./acceptance.mjs", import.meta.url),
    join(output, "acceptance.test.mjs"),
    constants.COPYFILE_EXCL,
  );
  return {
    evidence_id: source.source.evidence_id,
    screens: states.length,
    model_sha256: digest(serialized),
    memory: memory.stats,
    unique_screens: graph.screens.length,
    ambiguous_routes: graph.routes.filter((r) => r.status === "ambiguous")
      .length,
    contradicted_routes: graph.routes.filter((r) => r.status === "contradicted")
      .length,
    hypotheses: graph.hypotheses.length,
    holdouts: graph.validation.length,
    graph: join(output, "graph.json"),
    dom_captured: states.filter((s) => s.dom === "captured").length,
    click_bindings: states.filter((s) => s.linked).length,
    site: join(output, "site", "index.html"),
    scenario_status: report?.scenario.overall_status,
    visual_status: report
      ? report.pixels.some((row) =>
          ["different", "dimension_mismatch"].includes(row.diff.status),
        )
        ? "different"
        : report.scenario.alignment.status === "aligned" &&
            report.pixels.length > 0 &&
            report.pixels.every((row) => row.diff.status === "identical")
          ? "identical"
          : "unknown"
      : undefined,
    review_count: report?.review.length,
  };
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    const { positionals, values } = parseArgs({
      allowPositionals: true,
      options: {
        trace: { type: "string", multiple: true },
        holdout: { type: "string", multiple: true },
        reuse: { type: "string" },
        sha256: { type: "string" },
      },
    });
    if (positionals.length < 2 || positionals.length > 3)
      throw new Error(
        "npm run reconstruct -- <Evidence.json> <新規フォルダー> [比較用Evidence.json]",
      );
    console.log(
      JSON.stringify(
        await reconstruct(
          positionals[0],
          positionals[1],
          positionals[2],
          values,
        ),
      ),
    );
  } catch (error) {
    console.error(
      error.code === "EEXIST"
        ? "出力先が存在します。新しいフォルダーを指定してください。"
        : error.message,
    );
    process.exitCode = 1;
  }
}
