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
  ["flex-direction", /^(?:row|column)$/u],
]);
function inlineStyle(text, stats) {
  const values = {};
  if (text) {
    try {
      for (const item of postcss.parse(text, { from: undefined }).nodes) {
        if (item.type === "decl" && formats.get(item.prop)?.test(item.value))
          values[item.prop] = item.value;
        else stats.omittedStyles++;
      }
    } catch (error) {
      if (error.name !== "CssSyntaxError") throw error;
      stats.invalidStyles++;
    }
  }
  return values;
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

export function screen(step, next, action) {
  const state = initialState(step);
  const { nodes, stats } = state;
  const { dom } = step.artifacts;
  if (dom.state !== "captured") return state;
  const links = [];
  const counters = new Map();
  const click = singleClick(step, next, action);
  const pending = [[parse(dom.value.text), 0]];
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
        style: inlineStyle(attrs.get("style"), stats),
      });
      childDepth++;
      if (click && matches(action.locator, attrs)) links.push(index);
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
  if (links.length === 1) state.clickIndex = links[0];
  state.counters = [...counters].filter(([, v]) => v !== null);
  return state;
}

export function transitions(states) {
  return states.slice(1).map((state, i) => {
    const prior = states[i];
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
  });
}
