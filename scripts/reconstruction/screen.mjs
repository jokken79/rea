import { fingerprint } from "./memory.mjs";
import { parse } from "parse5";
import postcss from "postcss";

const dropped = new Set(
  "head script style template iframe object embed noscript svg math textarea audio video".split(
    " ",
  ),
);
const controls = new Set("button a input select".split(" "));
const color = /^(?:#[\da-f]{3,4}|#[\da-f]{6}|#[\da-f]{8}|[a-z]+)$/iu;
const length = /^(?:0|\d+(?:\.\d+)?(?:px|rem|em|%))$/u;
const formats = new Map([
  ["color", color],
  ["background-color", color],
  ["font-size", length],
  ["border-radius", length],
  ["font-weight", /^(?:bold|normal|[1-9]00)$/u],
  ["text-align", /^(?:center|left|right|start|end)$/u],
  ["padding", length],
  ["margin", length],
  ["gap", length],
  ["display", /^(?:block|inline|inline-block|flex|grid)$/u],
  ["flex-wrap", /^(?:nowrap|wrap|wrap-reverse)$/u],
  ["align-items", /^(?:start|end|center|flex-start|flex-end|stretch)$/u],
  [
    "justify-content",
    /^(?:center|flex-start|flex-end|space-between|space-around|space-evenly)$/u,
  ],
  ["width", length],
  ["max-width", length],
  ["min-width", length],
  ["height", length],
  ["line-height", length],
  ["border-color", color],
  ["border-width", length],
  ["border-style", /^(?:solid|dotted|dashed|none)$/u],
  ["flex-direction", /^(?:row|column)$/u],
]);
function cssNodes(text, stats) {
  if (!text) return [];
  try {
    return postcss.parse(text, { from: undefined }).nodes;
  } catch (error) {
    if (error.name !== "CssSyntaxError") throw error;
    stats.invalidStyles++;
    return [];
  }
}
function declarations(nodes, stats, rank, order) {
  const values = new Map();
  for (const item of nodes) {
    if (item.type === "comment") continue;
    if (item.type !== "decl" || !formats.get(item.prop)?.test(item.value)) {
      stats.omittedStyles++;
      continue;
    }
    const prior = values.get(item.prop);
    const priority = rank + (item.important ? 4 : 0);
    if (!prior || priority >= prior.priority)
      values.set(item.prop, { priority, order, value: item.value });
  }
  return values;
}
function cascade(target, source) {
  if (!source) return;
  for (const [key, rule] of source) {
    const prev = target.get(key);
    if (
      !prev ||
      rule.priority > prev.priority ||
      (rule.priority === prev.priority && rule.order >= prev.order)
    )
      target.set(key, rule);
  }
}
function styleResolver(root, stats) {
  const bySelector = new Map();
  const pending = [root];
  let order = 0;
  while (pending.length) {
    const node = pending.pop();
    for (let i = (node.childNodes?.length ?? 0) - 1; i >= 0; i--)
      pending.push(node.childNodes[i]);
    if (node.tagName !== "style") continue;
    if (
      node.attrs.some(
        (a) =>
          a.name === "media" ||
          a.name === "disabled" ||
          (a.name === "type" && a.value !== "text/css"),
      )
    ) {
      stats.omittedStyles++;
      continue;
    }
    for (const rule of cssNodes(
      node.childNodes.map((n) => n.value).join(""),
      stats,
    )) {
      if (rule.type === "comment") continue;
      if (
        rule.type !== "rule" ||
        !/^([.#]?)[a-z_][\w-]*$/iu.test(rule.selector)
      ) {
        stats.omittedStyles++;
        continue;
      }
      const rank = rule.selector.startsWith("#")
        ? 2
        : rule.selector.startsWith(".")
          ? 1
          : 0;
      const key = rank === 0 ? rule.selector.toLowerCase() : rule.selector;
      const styles = bySelector.get(key) ?? new Map();
      cascade(styles, declarations(rule.nodes, stats, rank, ++order));
      bySelector.set(key, styles);
    }
  }
  return (tag, attrs) => {
    const styles = new Map(bySelector.get(tag));
    for (const name of attrs.get("class")?.split(/\s+/u) ?? [])
      cascade(styles, bySelector.get("." + name));
    if (attrs.has("id")) cascade(styles, bySelector.get("#" + attrs.get("id")));
    if (attrs.has("style"))
      cascade(
        styles,
        declarations(cssNodes(attrs.get("style"), stats), stats, 3, order + 1),
      );
    return Object.fromEntries(
      Array.from(styles, ([key, rule]) => [key, rule.value]),
    );
  };
}
function matches(locator, attrs) {
  if (locator?.kind === "test_id")
    return attrs.get("data-testid") === locator.value;
  if (locator?.kind === "css" && /^#[a-z_][\w-]*$/iu.test(locator.selector))
    return attrs.get("id") === locator.selector.slice(1);
  return false;
}
function recordCounter(el, attrs, counters) {
  if (attrs.has("id")) {
    const id = attrs.get("id");
    const value =
      el.childNodes.length === 1 ? el.childNodes[0].value?.trim() : undefined;
    counters.set(
      id,
      !counters.has(id) &&
        value &&
        /^-?\d+$/u.test(value) &&
        Number.isSafeInteger(Number(value))
        ? Number(value)
        : null,
    );
  }
}
function singleClick(step, next, action) {
  return (
    next?.status === "completed" &&
    step.status === "completed" &&
    next.step_id === action?.step_id &&
    next.action === "click" &&
    action?.action === "click" &&
    action.button === "left" &&
    action.click_count === 1
  );
}

const isComponent = (tag) => tag && tag !== "body" && tag !== "html";
function initialState(step) {
  const { dom } = step.artifacts;
  const nodes = [];
  const stats = { omittedElements: 0, omittedStyles: 0, invalidStyles: 0 };
  return {
    id: step.step_id,
    action: step.action,
    status: step.status,
    dom: dom.state,
    dom_omission: dom.state === "captured" ? null : dom,
    screenshot_sha256: step.artifacts.screenshot.value?.sha256 ?? null,
    dom_sha256: dom.value?.sha256 ?? null,
    completeness: step.completeness,
    nodes,
    stats,
    clickIndex: null,
    counters: [],
  };
}

export function screen(step, next, action, memory) {
  const state = initialState(step);
  const { dom } = step.artifacts;
  if (dom.state !== "captured") return state;
  const locator = singleClick(step, next, action) ? action.locator : undefined;
  const key = fingerprint([dom.value.sha256, locator]);
  const produce = () => projectDom(dom.value.text, locator);
  const snapshot = memory ? memory.project(key, produce) : produce();
  return {
    ...state,
    ...snapshot,
    projection_key: key,
    control: snapshot.clickIndex === null ? null : fingerprint(locator),
  };
}

function projectDom(text, locator) {
  const nodes = [];
  const stats = { omittedElements: 0, omittedStyles: 0, invalidStyles: 0 };
  const links = [];
  const counters = new Map();
  const root = parse(text);
  const resolveStyle = styleResolver(root, stats);
  const pending = [[root, 0]];
  while (pending.length) {
    const [el, depth] = pending.pop();
    if (el.nodeName === "#text") {
      if (el.value) nodes.push({ depth, text: el.value });
      continue;
    }
    if (dropped.has(el.tagName)) {
      stats.omittedElements++;
      continue;
    }
    let childDepth = depth;
    if (isComponent(el.tagName)) {
      const attrs = new Map(el.attrs.map((a) => [a.name, a.value]));
      if (
        attrs.has("hidden") ||
        (el.tagName === "input" &&
          attrs.get("type")?.toLowerCase() === "hidden")
      ) {
        stats.omittedElements++;
        continue;
      }
      const index = nodes.length;
      const control = controls.has(el.tagName);
      nodes.push({
        index,
        depth,
        tag: el.tagName,
        control,
        style: resolveStyle(el.tagName, attrs),
      });
      childDepth++;
      if (locator && matches(locator, attrs)) links.push(index);
      recordCounter(el, attrs, counters);
      if (control && !el.childNodes.length)
        nodes.push({
          depth: childDepth,
          text: attrs.get("aria-label") || el.tagName,
        });
    }
    for (let i = (el.childNodes?.length ?? 0) - 1; i >= 0; i--)
      pending.push([el.childNodes[i], childDepth]);
  }
  return {
    nodes,
    stats,
    clickIndex: links.length === 1 ? links[0] : null,
    counters: [...counters].filter(([, v]) => v !== null),
  };
}

export function transitions(states) {
  return states
    .slice(1)
    .map((state, i) => {
      const prior = states[i];
      if (state.trace !== prior.trace) return null;
      const old = new Map(prior.counters);
      const completed =
        state.status === "completed" && prior.status === "completed";
      const changes = [];
      if (completed)
        for (const [id, after] of state.counters) {
          if (!old.has(id) || old.get(id) === after) continue;
          const before = old.get(id);
          changes.push({
            id,
            before,
            after,
            delta: (BigInt(after) - BigInt(before)).toString(),
          });
        }
      return {
        from: i,
        to: i + 1,
        action: state.action,
        completed,
        clickIndex: prior.clickIndex,
        observedNumericChanges: changes,
      };
    })
    .filter(Boolean);
}
