import type { ProgressiveProfile } from "../contracts/catalog/progressiveProfile.js";
import type { RegisteredTool } from "@modelcontextprotocol/server";
import type { z } from "zod";
import {
  AnalysisInputError,
  AnalysisResourceConstraintError,
} from "../domain/analysisErrorCore.js";
import { ownedJsonObjectSchema } from "../domain/jsonValue.js";
import {
  encodeToolResult,
  mcpResultStringAllowance,
} from "./toolResultEncoding.js";
import { mcpResponseBudgetLimit } from "../config/mcpResponseBudget.js";
import type { ToolResultDelivery } from "./ToolResultDelivery.js";
import {
  DISCOVER_TOOLS,
  DISCOVERY_REFRESH_GUIDANCE,
  initialTools,
  progressiveCatalogIdentity,
  type CatalogIdentity,
} from "../contracts/catalog/catalogDiscovery.js";
import {
  createSearchableCatalogTool,
  rankCatalogToolMatches,
  type SearchableCatalogTool,
} from "./toolCatalogSearch.js";

type CatalogListing = {
  registered: RegisteredTool;
  description: string;
  fullDescription: string;
};
const catalogListing = (registered: RegisteredTool): CatalogListing => {
  const fullDescription = registered.description ?? "";
  return {
    registered,
    description: fullDescription.slice(0, 240),
    fullDescription,
  };
};

export class ProgressiveToolCatalog {
  readonly identity: CatalogIdentity;
  private readonly tools: ReadonlyMap<string, CatalogListing>;
  private readonly inventory: ReadonlyMap<string, CatalogListing>;
  private browseNames: readonly string[] | undefined;
  private searchableTools: readonly SearchableCatalogTool[] | undefined;
  private readonly inputSchemas = new WeakMap<
    RegisteredTool,
    Record<string, unknown>
  >();

  constructor(
    registrations: ReadonlyMap<string, RegisteredTool>,
    adapter: RegisteredTool,
    identity: CatalogIdentity,
    private readonly batchChanges: (change: () => void) => void,
    private readonly delivery: () => ToolResultDelivery,
    private readonly profile: ProgressiveProfile,
  ) {
    this.identity = progressiveCatalogIdentity(identity, profile);
    const tools = new Map<string, CatalogListing>();
    for (const [name, registered] of registrations)
      if (registered.enabled) tools.set(name, catalogListing(registered));
    this.tools = tools;
    const inventory = new Map(tools);
    inventory.set(DISCOVER_TOOLS.name, catalogListing(adapter));
    this.inventory = inventory;
    this.reset();
  }

  reset(): void {
    this.batchChanges(() => {
      for (const [name, { registered }] of this.tools) {
        if (registered.enabled && !initialTools(this.profile).has(name))
          registered.disable();
      }
    });
  }

  unloadedTools(): ReadonlySet<string> {
    const unloaded = new Set<string>();
    for (const [name, { registered }] of this.tools)
      if (!registered.enabled) unloaded.add(name);
    return unloaded;
  }

  private inputSchemaFor(registered: RegisteredTool): Record<string, unknown> {
    let schema = this.inputSchemas.get(registered);
    if (schema === undefined) {
      schema = (registered.inputSchema?.["~standard"].jsonSchema.input({
        target: "draft-2020-12",
      }) as Record<string, unknown> | undefined) ?? { type: "object" };
      this.inputSchemas.set(registered, schema);
    }
    return schema;
  }

  private rankMatches(query: string | undefined): readonly string[] {
    const normalized = (query ?? "").trim().toLowerCase();
    if (normalized === "")
      return (this.browseNames ??= [...this.tools.keys()].sort());
    const words = [...new Set(normalized.split(/\s+/u))];
    this.searchableTools ??= Array.from(
      this.tools,
      ([name, { fullDescription }]) =>
        createSearchableCatalogTool(name, fullDescription),
    );
    return rankCatalogToolMatches(this.searchableTools, words, "any");
  }

  discover(input: z.infer<typeof DISCOVER_TOOLS.inputSchema>) {
    const names =
      input.names === undefined ? undefined : [...new Set(input.names)];
    const unknown = names?.filter((name) => !this.inventory.has(name)) ?? [];
    if (unknown.length > 0)
      return this.delivery().toErrorToolResult(
        new AnalysisInputError(
          DISCOVER_TOOLS.name,
          {
            userMessage:
              "Unknown or excluded tool names. No tools were loaded.",
            remediationAction:
              "Search with query to find exact in-scope names.",
            conformsToInputContract: true,
          },
          unknown.map((name) => ({
            path: ["names"],
            reason: "invalid_value",
            message: name,
          })),
        ),
        false,
      );
    const matches = names ?? this.rankMatches(input.query);
    const page =
      names ?? matches.slice(input.offset, input.offset + input.limit);
    const preview = input.mode === "preview" || !input.load;
    const selected = page.map((name) => ({
      name,
      tool: this.inventory.get(name)!,
    }));
    let loadedCount = 0;
    for (const { registered } of this.inventory.values()) {
      if (registered.enabled) loadedCount += 1;
    }
    if (!preview)
      for (const { tool } of selected)
        if (!tool.registered.enabled) loadedCount += 1;
    const result: z.infer<typeof DISCOVER_TOOLS.outputSchema> = {
      profile: this.profile,
      ...(input.mode === undefined ? {} : { mode: input.mode }),
      inventory_count: this.inventory.size,
      loaded_count: loadedCount,
      total_matches: matches.length,
      next_offset:
        names === undefined && input.offset + page.length < matches.length
          ? input.offset + page.length
          : null,
      tools: selected.map(({ name, tool }) => {
        if (input.mode !== undefined) return { name };
        const { description, fullDescription, registered } = tool;
        return {
          name,
          description: names !== undefined ? fullDescription : description,
          ...(input.load
            ? { input_schema: this.inputSchemaFor(registered) }
            : {}),
        };
      }),
      next_step:
        selected.length === 0
          ? matches.length === 0
            ? "No matches. Change keywords or omit query to browse."
            : "Page exhausted. Restart at offset 0 or use an earlier offset."
          : preview
            ? "Resubmit exact names without mode or load to get schemas."
            : input.mode === "activate"
              ? "Refresh tools/list before calling loaded tools."
              : `Call the returned tool by its original name using input_schema. ${DISCOVERY_REFRESH_GUIDANCE}`,
    };
    const payload = ownedJsonObjectSchema.parse(result);
    const delivery = this.delivery();
    const encoded = encodeToolResult(payload, delivery.resultBudgetBytes);
    if (!encoded.ok)
      return delivery.toErrorToolResult(
        new AnalysisResourceConstraintError(
          DISCOVER_TOOLS.name,
          "transport",
          "The discovery page exceeds the reply budget. No tools were loaded.",
          {
            result_budget_bytes: delivery.resultBudgetBytes,
            response_bytes_at_least: encoded.bytesAtLeast,
            constraint: encoded.constraint,
          },
          encoded.constraint === "string-length"
            ? mcpResultStringAllowance(
                "Request fewer exact names or a smaller limit, then retry.",
              )
            : {
                remediationAction:
                  "Reduce limit or request fewer exact names, then retry.",
                limit: mcpResponseBudgetLimit(delivery.maximumResponseBytes),
              },
        ),
        false,
      );
    if (!preview)
      this.batchChanges(() => {
        for (const { tool } of selected)
          if (!tool.registered.enabled) tool.registered.enable();
      });
    return {
      content: [{ type: "text" as const, text: encoded.text }],
      structuredContent: payload,
    };
  }
}
