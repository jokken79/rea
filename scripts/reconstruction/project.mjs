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
      "</title><style>body{font:16px/1.5 system-ui;margin:0;color:#192334}body>nav{display:flex;align-items:center;gap:1rem;background:#172739;color:white;padding:1rem}nav a{color:inherit}body>article{padding:1rem}.control{display:inline-block;padding:.25em .7em;border:1px solid;border-radius:.3em}</style><body><nav>REA · " +
      (i + 1) +
      " / " +
      model.states.length +
      " · " +
      escape(state.id),
  ];
  if (i) pieces.push('<a href="' + file(i - 1) + '">前へ</a>');
  if (i + 1 < model.states.length)
    pieces.push(
      '<a href="' +
        file(i + 1) +
        '">次へ · ' +
        escape(model.states[i + 1].action) +
        "</a>",
    );
  pieces.push("</nav><article>");
  if (state.dom !== "captured")
    pieces.push("<p>DOM を取得できませんでした。</p>");
  const stack = [];
  for (const node of state.nodes) {
    while (stack.length > node.depth) pieces.push("</" + stack.pop() + ">");
    if (node.text !== undefined) {
      pieces.push(escape(node.text));
      continue;
    }
    const target =
      node.index === state.clickIndex && i + 1 < model.states.length;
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

export async function build(root, model, verify = false) {
  const output = join(root, "site");
  if (!verify) await mkdir(output);
  const checks = [];
  for (const [i, state] of model.states.entries()) {
    const path = join(output, file(i));
    const expected = render(model, i);
    if (!verify) await writeFile(path, expected, { flag: "wx" });
    const actual = await readFile(path, "utf8");
    if (actual !== expected)
      throw Object.assign(new Error("生成結果が一致しません: " + file(i)), {
        name: "DriftError",
      });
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
