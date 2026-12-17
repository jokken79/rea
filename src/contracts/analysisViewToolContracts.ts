import { API_SURFACE_EXAMPLE } from "./analysisViewApiSurfaceExample.js";
import { ENVIRONMENT_MANIFEST_EXAMPLE } from "./analysisViewEnvironmentManifestExample.js";
import { inspectAnalysisViewInputSchema } from "../domain/analysisView/analysisViewRequest.js";
import { analysisViewResultSchema } from "../domain/analysisView/analysisViewResult.js";
import type { ToolContract, ToolExample } from "./toolContractTypes.js";
import { toolContractMetadata, evidenceEffects } from "./toolEffects.js";
import { evidenceResultOf } from "./toolOutputSchemaPrimitives.js";

const RETAINED_EXAMPLE_ID = `ev_${"a".repeat(64)}`;

const retainedViewExample = <
  const Title extends string,
  const View extends ToolExample["input"],
>(
  title: Title,
  view: View,
) =>
  ({
    title,
    input: {
      source: {
        kind: "retained-evidence",
        evidence_id: RETAINED_EXAMPLE_ID,
      },
      view,
    },
  }) as const;

export const ANALYSIS_VIEW_TOOL_CONTRACTS = [
  {
    name: "inspect_analysis_view",
    cli: true,
    ...toolContractMetadata("inspect_analysis_view", evidenceEffects),
    kind: "application",
    description:
      'Page completed Evidence without reanalysis. On retained evidence-json pages, retain_page: false avoids storing each page. Follow producer selectors omitted by compact schemas. retained-evidence: evidence_id from normalized_result.parent_evidence_id. Alternatives: {kind:"inline",evidence:<complete Evidence>} or {kind:"evidence-file",path:"<absolute JSON path>"} plus evidence_id for multi-record bundles. Views: {kind:"summary"} without facet, {kind:"evidence-json",pointer:"/normalized_result/items/0"} (RFC 6901), {kind:"native",facet:"pseudocode"} for procedure_pseudo_code or analyze_function (other native function facets require analyze_function), {kind:"inventory",collection:"occurrences",logical_paths:["package.json"]} with optional whole-path path_globs, artifact_kinds and order_by:{field:"declared_size",direction:"descending"} before paging, {kind:"capture",detail:"preview"} for saved network records, {kind:"managed-members",collection:"methods"}. offset/limit: UTF-16 units or rows. Lower limit on delivery errors. Preserve parent identity, nulls, unknowns and limitations. Last page proves neither absence, coverage nor runtime use. Full parent exportable.',
    inputSchema: inspectAnalysisViewInputSchema,
    outputSchema: evidenceResultOf(analysisViewResultSchema),
    examples: [
      retainedViewExample(
        "Page endpoint observations from retained web bundle analysis Evidence",
        {
          kind: "web-bundle",
          collection: "endpoints",
          offset: 0,
          limit: 32,
        },
      ),
      retainedViewExample(
        "Page selected native inventory fields without repeating the complete list",
        {
          kind: "native-inventory",
          offset: 0,
          limit: 32,
          fields: ["value"],
        },
      ),
      retainedViewExample(
        "Read exact inventory paths from retained inspection Evidence",
        {
          kind: "inventory",
          collection: "occurrences",
          logical_paths: ["package.json", "main.js"],
          offset: 0,
          limit: 32,
        },
      ),
      retainedViewExample("Select native addons by recognized artifact kind", {
        kind: "inventory",
        collection: "occurrences",
        artifact_kinds: ["native-addon"],
        fields: ["logical_path", "declared_size", "unpacked"],
        offset: 0,
        limit: 64,
      }),
      retainedViewExample("Rank the largest files below an archive directory", {
        kind: "inventory",
        collection: "occurrences",
        path_globs: ["lib/**"],
        entry_kinds: ["file"],
        order_by: { field: "declared_size", direction: "descending" },
        fields: ["logical_path", "declared_size"],
        offset: 0,
        limit: 16,
      }),
      {
        title: "Group requests from retained HAR Evidence",
        input: API_SURFACE_EXAMPLE.input,
      },
      {
        title: "Project an environment manifest from retained HAR Evidence",
        input: ENVIRONMENT_MANIFEST_EXAMPLE.input,
      },
      retainedViewExample(
        "Summarize retained analysis Evidence, including WASM",
        { kind: "summary" },
      ),
      retainedViewExample(
        "Read one ELF section from retained layout Evidence",
        {
          kind: "item",
          collection: "sections",
          selector: { name: ".text" },
        },
      ),
      retainedViewExample(
        "Page native high-pcode operations from retained Evidence",
        {
          kind: "native",
          facet: "value_flow_operations",
          offset: 0,
          limit: 32,
        },
      ),
      retainedViewExample(
        "Page module identities from retained application Evidence",
        {
          kind: "page",
          collection: "modules",
          offset: 0,
          limit: 32,
        },
      ),
      retainedViewExample(
        "Read selected metadata and native facts by exact retained paths",
        {
          kind: "javascript-facts",
          where: { paths: ["package.json", "build/Release/addon.node"] },
          property_keys: [
            "name",
            "version",
            "bytes",
            "availability",
            "operation",
            "analysis_status",
          ],
          include_available_property_keys: true,
          offset: 0,
          limit: 32,
        },
      ),
      retainedViewExample(
        "Count distinct IPC channels per operation in one retained source",
        {
          kind: "javascript-fact-groups",
          where: { paths: ["preload.js"], kinds: ["ipc-channel"] },
          group_by: ["operation", "channel"],
          offset: 0,
          limit: 256,
        },
      ),
      retainedViewExample(
        "Read typed module reference facts from retained application Evidence",
        {
          kind: "javascript",
          collection: "modules",
          projection: "references",
          where: { path: "main.js", kind: "javascript-module" },
          offset: 0,
          limit: 64,
        },
      ),
    ],
  },
] as const satisfies readonly ToolContract[];
