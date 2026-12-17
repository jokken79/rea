import { createMachine } from "./machine.mjs";
import { fingerprint } from "./memory.mjs";
import { screen, transitions } from "./screen.mjs";

export function projectTrace({ source, capture, actions }, trace, memory) {
  const context = fingerprint([
    capture.scenario.start_origin,
    capture.browser.product,
    capture.browser.version,
  ]);
  const states = capture.steps.map((step, i) => {
    const scope = fingerprint([context, step.after_url]);
    const item = screen(step, capture.steps[i + 1], actions?.[i], memory);
    const eligible =
      item.status === "completed" &&
      item.dom === "captured" &&
      item.completeness.equality_eligible &&
      source.coverage.equality_eligible;
    const identity = eligible
      ? fingerprint([scope, item.dom_sha256, item.screenshot_sha256])
      : null;
    return { ...item, scope, trace, step_index: i, identity };
  });
  return { source, states };
}

function intern(map, key, create) {
  if (!map.has(key)) map.set(key, create());
  return map.get(key);
}
function inventory(states) {
  const screens = new Map(),
    components = new Map();
  for (const [index, state] of states.entries()) {
    if (!state.identity) continue;
    const entry = intern(screens, state.identity, () => ({
      id: state.identity,
      observations: [],
      components: [],
    }));
    entry.observations.push(index);
    if (entry.observations.length !== 1) continue;
    const distinct = new Set();
    for (const node of state.nodes) {
      if (!node.tag) continue;
      const id = fingerprint([node.tag, node.control, node.style]);
      if (distinct.has(id)) continue;
      distinct.add(id);
      entry.components.push(id);
      intern(components, id, () => ({
        id,
        tag: node.tag,
        control: node.control,
        style: node.style,
        screens: [],
      })).screens.push(state.identity);
    }
  }
  return {
    screens: [...screens.values()],
    components: [...components.values()],
  };
}

function facts(states, edges, sources, visit) {
  for (const edge of edges) {
    const from = states[edge.from],
      to = states[edge.to];
    if (!edge.completed || !from.identity || !to.identity || !from.control)
      continue;
    const ref = {
      evidence_id: sources[from.trace].evidence_id,
      step: to.step_index,
    };
    const before = new Map(from.counters);
    const deltas = [];
    for (const [counter, value] of to.counters) {
      if (!before.has(counter)) continue;
      deltas.push({
        counter,
        delta: String(BigInt(value) - BigInt(before.get(counter))),
      });
    }
    visit({ from, to, ref, deltas, edge });
  }
}

function assess(group, value) {
  const choices = group?.choices;
  if (!choices) return "unknown";
  if (choices.size !== 1) return "ambiguous";
  if (choices.has(value)) return "confirmed";
  group.contradicted = true;
  return "contradicted";
}

export function learn(runs, holdouts) {
  const sources = runs.map((run) => run.source);
  const states = runs.flatMap((run) => run.states);
  const edges = transitions(states);
  const routes = new Map(),
    rules = new Map();
  const routeKey = (from) => fingerprint([from.identity, from.clickIndex]);
  const ruleKey = (from, id) => fingerprint([from.scope, from.control, id]);
  facts(states, edges, sources, ({ from, to, ref, deltas, edge }) => {
    const route = intern(routes, routeKey(from), () => ({
      screen: from.identity,
      index: from.clickIndex,
      control: from.control,
      choices: new Map(),
    }));
    intern(route.choices, to.identity, () => ({
      target: to.identity,
      observations: [],
    })).observations.push({ ...ref, from: edge.from, to: edge.to });
    for (const { counter, delta } of deltas) {
      const rule = intern(rules, ruleKey(from, counter), () => ({
        scope: from.scope,
        control: from.control,
        counter,
        choices: new Map(),
      }));
      intern(rule.choices, delta, () => ({
        delta,
        observations: [],
      })).observations.push(ref);
    }
  });
  const validation = [];
  for (const holdout of holdouts) {
    const sample = holdout.states;
    const sampleEdges = transitions(sample);
    const outcomes = sampleEdges.map((edge) => ({
      step: edge.to,
      status: "unknown",
      counters: [],
    }));
    facts(
      sample,
      sampleEdges,
      [holdout.source],
      ({ from, to, deltas, edge }) => {
        outcomes[edge.from] = {
          step: edge.to,
          status: assess(routes.get(routeKey(from)), to.identity),
          counters: deltas.map(({ counter, delta }) => ({
            counter,
            delta,
            status: assess(rules.get(ruleKey(from, counter)), delta),
          })),
        };
      },
    );
    validation.push({ source: holdout.source, outcomes });
  }
  const flatten = ({ choices, contradicted, ...key }) => ({
    ...key,
    status: contradicted
      ? "contradicted"
      : choices.size === 1
        ? "consistent"
        : "ambiguous",
    choices: [...choices.values()],
  });
  const graph = {
    ...inventory(states),
    routes: [...routes.values()].map(flatten),
    hypotheses: [...rules.values()]
      .filter((rule) => rule.choices.size > 1 || !rule.choices.has("0"))
      .map(flatten),
    validation,
  };
  const machine = createMachine(graph);
  for (const edge of edges) {
    const from = states[edge.from];
    const decision = machine.advance(from.identity, from.clickIndex);
    edge.binding =
      decision.status === "observed" &&
      decision.target !== states[edge.to].identity
        ? "unknown"
        : decision.status;
    from.linked = edge.binding === "observed";
  }
  return { sources, states, transitions: edges, graph };
}
