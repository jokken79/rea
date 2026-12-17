import { readFile, writeFile, mkdir, mkdtemp } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

const escape = (value) =>
  String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const tags = new Set(
  "article main section nav header footer aside div span p h1 h2 h3 h4 h5 h6 ul ol li strong em small output pre code".split(
    " ",
  ),
);
const file = (i) => (i === 0 ? "index.html" : "state-" + i + ".html");
const hash = (value) => createHash("sha256").update(value).digest("hex");
export function render(model, i) {
  const state = model.states[i];
  const pieces = [
    '<!doctype html><html lang="ja"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' +
      escape(state.id) +
      "</title><style>body{font:16px/1.5 system-ui;margin:0;color:#192334}body>nav{display:flex;flex-wrap:wrap;align-items:center;gap:1rem;background:#172739;color:white;padding:1rem}nav a{color:inherit}body>article{padding:clamp(.5rem,3vw,2rem);overflow-wrap:anywhere}body>article *{box-sizing:border-box;max-width:100%}@media(max-width:480px){body>nav{font-size:.875rem;gap:.6rem}}.control{display:inline-block;padding:.25em .7em;border:1px solid;border-radius:.3em}</style><body><nav>REA · " +
      (i + 1) +
      " / " +
      model.states.length +
      " · " +
      escape(state.id),
  ];
  if (i && state.step_index > 0)
    pieces.push('<a href="' + file(i - 1) + '">前へ</a>');
  if (model.states[i + 1]?.trace === state.trace && i + 1 < model.states.length)
    pieces.push(
      '<a href="' +
        file(i + 1) +
        '">次へ · ' +
        escape(model.states[i + 1].action) +
        "</a>",
    );
  pieces.push('<a href="traces.html">記録一覧</a>');
  pieces.push("</nav><article>");
  if (state.dom !== "captured")
    pieces.push("<p>DOM を取得できませんでした。</p>");
  const stack = [];
  for (const node of state.nodes) {
    while (stack.length && stack.length > node.depth)
      pieces.push("</" + stack.pop() + ">");
    if (node.text !== undefined) {
      pieces.push(escape(node.text));
      continue;
    }
    const target =
      state.linked &&
      node.index === state.clickIndex &&
      i + 1 < model.states.length;
    const tag = target ? "a" : tags.has(node.tag) ? node.tag : "span";
    const style = Object.entries(node.style)
      .filter(
        ([key, v]) => /^[a-z-]+$/u.test(key) && /^[a-z0-9#.% -]+$/iu.test(v),
      )
      .map(([k, v]) => k + ":" + v)
      .join(";");
    pieces.push(
      "<" +
        tag +
        (target ? ' href="' + file(i + 1) + '"' : "") +
        (node.control ? ' class="control"' : "") +
        (style ? ' style="' + escape(style) + '"' : "") +
        ">",
    );
    stack.push(tag);
  }
  while (stack.length) pieces.push("</" + stack.pop() + ">");
  return pieces.join("") + "</article></body></html>";
}

function traceIndex(model) {
  const labels = new Map([
    ["ambiguous", "複数の遷移先"],
    ["observed", "観測済み"],
    ["contradicted", "検証結果と不一致"],
    ["unknown", "未確認"],
  ]);
  const edges = new Map(model.transitions.map((edge) => [edge.from, edge]));
  const sections = model.sources.map((source, i) => [
    "<section><h2>記録 " +
      (i + 1) +
      "</h2><code>" +
      escape(source.evidence_id) +
      "</code><ol>",
  ]);
  for (const [i, state] of model.states.entries()) {
    const edge = edges.get(i);
    const changes =
      edge?.observedNumericChanges
        .map(
          (c) =>
            "<span>" +
            escape(c.id) +
            " · " +
            escape(c.before) +
            " → " +
            escape(c.after) +
            "</span>",
        )
        .join("") ?? "";
    const badge = edge
      ? "<small>" + escape(labels.get(edge.binding)) + "</small>"
      : "";
    sections[state.trace].push(
      '<li><a href="' +
        file(i) +
        '">' +
        escape(state.id) +
        "</a>" +
        badge +
        changes +
        "</li>",
    );
  }
  return (
    '<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>記録一覧</title><style>body{font:16px/1.6 system-ui;background:#f1f5fa;color:#183455;max-width:70rem;margin:auto;padding:1rem}main{display:grid;gap:1rem;grid-template-columns:repeat(auto-fit,minmax(min(22rem,100%),1fr))}section{background:white;padding:1.25rem;border-radius:1rem;min-width:0}code{overflow-wrap:anywhere;font-size:.75rem;color:#52647b}a{color:#1256b2;font-weight:600}small,span{display:block}small{color:#554599}li{padding:.5rem}h2{margin:0}</style><h1>REA · 記録一覧</h1><p>画面名を選ぶとその時点の表示を確認できます。数値は記録された変化です。</p><main>' +
    sections.map((parts) => parts.join("") + "</ol></section>").join("") +
    "</main></html>"
  );
}

async function checkPage(path, expected, verify) {
  if (!verify) await writeFile(path, expected, { flag: "wx" });
  const actual = await readFile(path, "utf8");
  if (actual !== expected)
    throw Object.assign(new Error("生成結果が一致しません: " + path), {
      name: "DriftError",
    });
  return actual;
}
export async function build(root, model, verify = false) {
  const output = join(root, "site");
  if (!verify) await mkdir(output);
  const checks = [];
  await checkPage(join(output, "traces.html"), traceIndex(model), verify);
  for (const [i, state] of model.states.entries()) {
    const path = join(output, file(i));
    const expected = render(model, i);
    const actual = await checkPage(path, expected, verify);
    checks.push({ step: state.id, file: file(i), sha256: hash(actual) });
  }
  return checks;
}

export async function repair(root, model) {
  try {
    return { status: "verified", checks: await build(root, model, true) };
  } catch (error) {
    if (error.code !== "ENOENT" && error.name !== "DriftError") throw error;
    const destination = await mkdtemp(join(root, "recovered-"));
    await build(destination, model);
    return {
      status: "recovered",
      destination,
      checks: await build(destination, model, true),
    };
  }
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const root = fileURLToPath(new URL(".", import.meta.url));
  const model = JSON.parse(await readFile(join(root, "model.json"), "utf8"));
  if (process.argv[2] === "--repair")
    console.log(JSON.stringify(await repair(root, model)));
  else {
    const check = process.argv[2] === "--check";
    const dest = check ? root : resolve(root, process.argv[2] ?? "rebuild");
    if (!check) await mkdir(dest);
    console.log(JSON.stringify(await build(dest, model, check)));
  }
}
