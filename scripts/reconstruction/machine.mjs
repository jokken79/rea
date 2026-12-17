export function createMachine(graph) {
  const routes = new Map();
  for (const route of graph.routes) {
    let controls = routes.get(route.screen);
    if (!controls) {
      controls = new Map();
      routes.set(route.screen, controls);
    }
    controls.set(route.index, route);
  }
  return {
    advance(screen, index) {
      const route = routes.get(screen)?.get(index);
      if (!route) return { status: "unknown" };
      if (route.status !== "consistent" || route.choices.length !== 1)
        return {
          status: route.status === "consistent" ? "unknown" : route.status,
        };
      return { status: "observed", target: route.choices[0].target };
    },
    predict(scope, control, counter, value) {
      if (!Number.isSafeInteger(value)) return { status: "unknown" };
      const rule = graph.hypotheses.find(
        (row) =>
          row.scope === scope &&
          row.control === control &&
          row.counter === counter,
      );
      if (!rule) return { status: "unknown" };
      if (rule.status !== "consistent" || rule.choices.length !== 1)
        return {
          status: rule.status === "consistent" ? "unknown" : rule.status,
        };
      const choice = rule.choices[0];
      if (new Set(choice.observations.map((item) => item.evidence_id)).size < 2)
        return { status: "insufficient" };
      return {
        status: "inferred",
        value: String(BigInt(value) + BigInt(choice.delta)),
      };
    },
  };
}
