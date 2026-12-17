import { UNTRUSTED_CONTENT_INSTRUCTIONS } from "./toolResultEncoding.js";
import { recoveryInstructions } from "./recoveryInstructions.js";

const TARGET_FREE_INSTRUCTIONS =
  "REA analyzes local artifacts, native binaries, managed code, browser pages and runtimes. Answer directly. Discover targets or inventory only as needed. Check inline Evidence, coverage and limits.";

// Only advertise the lifecycle when `session` is in scope: otherwise
// `open_binary` and `close_binary` are disabled and the guidance would direct
// initialization to a call that always fails.
const SESSION_LIFECYCLE_INSTRUCTIONS =
  "Targets persist across turns. Finish by exporting needed Evidence then calling close_binary (snapshot_path retains analysis).";

const ACTIVE_TARGET_INSTRUCTIONS =
  "Use REA tools directly on the active target. Search or list symbols as needed.";

// Only name the enhanced-family dossier tool when that family is in scope:
// otherwise `analyze_function` is disabled and the recommendation always fails.
const FUNCTION_DOSSIER_INSTRUCTIONS =
  "Use analyze_function for a dossier or focused procedure tools for individual facets.";

const EVIDENCE_INTERPRETATION_INSTRUCTIONS =
  "Keep caller paths and returned IDs. Never rebase host paths onto the client workspace. Unresolved lookups and exhausted pages with partial coverage cannot prove absence.";

export const serverInstructions = (
  hasSession: boolean,
  advertisesTool: (tool: string) => boolean,
): string => {
  const guidance = (tool: string, text: string): string =>
    advertisesTool(tool) ? ` ${text}` : "";
  const recovery = recoveryInstructions(
    advertisesTool("update_analysis_settings"),
  );
  if (!hasSession)
    return `${ACTIVE_TARGET_INSTRUCTIONS}${guidance("analyze_function", FUNCTION_DOSSIER_INSTRUCTIONS)} ${EVIDENCE_INTERPRETATION_INSTRUCTIONS} ${recovery} ${UNTRUSTED_CONTENT_INSTRUCTIONS}`;
  return `${TARGET_FREE_INSTRUCTIONS}${guidance("close_binary", SESSION_LIFECYCLE_INSTRUCTIONS)} ${EVIDENCE_INTERPRETATION_INSTRUCTIONS} ${recovery} ${UNTRUSTED_CONTENT_INSTRUCTIONS}`;
};
