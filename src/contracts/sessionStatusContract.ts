import { z } from "zod";
import { absoluteLocalPathStringSchema } from "../domain/localPath.js";

export const BINARY_SESSION_DETAILS = ["summary", "complete"] as const;
export type BinarySessionDetail = (typeof BINARY_SESSION_DETAILS)[number];

export const BINARY_SESSION_SUMMARY_OMITTED_FIELDS = [
  "analysis_provider_candidates.availability.remediation",
  "analysis_provider_candidates.availability.diagnostics",
  "analysis_provider_candidates.target_support.diagnostics",
  "analysis_provider_candidates.rejections.remediation",
  "analysis_provider_candidates.rejections.diagnostics",
  "analysis_provider_candidates.capabilities",
  "tool_availability.groups.surface",
  "tool_availability.groups.effects",
  "tool_availability.groups.annotations",
] as const;

export const binarySessionInputSchema = z.strictObject({
  detail: z
    .enum(BINARY_SESSION_DETAILS)
    .default("summary")
    .describe(
      "Summary: binding, capabilities, sources, readiness, support, rejection codes, tool fixes. Complete adds diagnostics, candidate capabilities/fixes, tool surfaces, effects and flags.",
    ),
  refresh_candidates: z
    .boolean()
    .default(false)
    .describe(
      "Inspect current provider candidates for the active target without replacing or restarting the selected provider. Later transitions and analysis calls wait for inspection finalization. Omitted or false reports the retained selection observations.",
    ),
  expected_package_version: z.string().min(1).optional(),
  expected_catalog_digest: z
    .string()
    .regex(/^[a-f0-9]{64}$/u)
    .optional(),
  expected_server_path: absoluteLocalPathStringSchema
    .describe(
      "Absolute local filesystem path expected for the running server; relative paths are rejected.",
    )
    .optional(),
});
