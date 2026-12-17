import { createCatalogIdentity } from "./catalogIdentity.js";
import {
  initialToolNames,
  progressiveCatalogIdentity,
} from "./catalogDiscovery.js";
import { contractsForToolFamilies } from "../toolFamilies.js";
import { toolContract } from "../toolContracts.js";
import { advertisedOutputJsonSchema } from "../toolSchemaMetadata.js";
import { promptsForToolFamilies } from "../promptToolFamilyScope.js";
import type { McpOutputSchemaProfile } from "../mcpSchemaPresentation.js";
import type { CatalogIdentitySnapshot } from "./recordedCatalogDigests.js";

export interface McpDoctorCatalogExpectation {
  readonly catalog: CatalogIdentitySnapshot;
  readonly expectedToolNames: readonly string[];
  readonly expectedPromptNames: readonly string[];
  readonly binarySessionOutputSchema: Record<string, unknown>;
}

const liveExpectationCache = new Map<string, McpDoctorCatalogExpectation>();
let cachedBinarySessionOutputSchema: Record<string, unknown> | undefined;

const binarySessionOutputJsonSchema = (): Record<string, unknown> =>
  (cachedBinarySessionOutputSchema ??= Object.freeze(
    advertisedOutputJsonSchema(toolContract("binary_session")),
  ));

export const buildLiveMcpDoctorExpectation = (
  selection: ReadonlySet<string> | undefined,
  outputSchemaProfile: McpOutputSchemaProfile,
  progressive: import("./progressiveProfile.js").ProgressiveProfile | undefined,
): McpDoctorCatalogExpectation => {
  const key = `${
    selection === undefined ? "*" : [...selection].sort().join(",")
  }|${outputSchemaProfile}|${progressive ?? "full"}`;
  const cached = liveExpectationCache.get(key);
  if (cached !== undefined) return cached;
  const contracts = contractsForToolFamilies(selection);
  const promptContracts = promptsForToolFamilies(selection);
  const catalog = createCatalogIdentity({
    contracts,
    outputSchemaProfile,
    promptContracts,
  });
  const expectation: McpDoctorCatalogExpectation = Object.freeze({
    catalog: progressive
      ? progressiveCatalogIdentity(catalog, progressive)
      : catalog,
    expectedToolNames: Object.freeze(
      initialToolNames(
        contracts.map(({ name }) => name),
        progressive,
      ),
    ),
    expectedPromptNames: Object.freeze(promptContracts.map(({ name }) => name)),
    binarySessionOutputSchema: binarySessionOutputJsonSchema(),
  });
  liveExpectationCache.set(key, expectation);
  return expectation;
};
