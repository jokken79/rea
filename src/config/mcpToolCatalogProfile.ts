import { z } from "zod";
import { optionalSettingParser } from "./optionalSetting.js";
import {
  progressiveProfileSchema,
  type ProgressiveProfile,
} from "../contracts/catalog/progressiveProfile.js";

export const mcpToolCatalogProfileSchema = z.enum([
  "full",
  ...progressiveProfileSchema.options,
]);
export type McpToolCatalogProfile = z.infer<typeof mcpToolCatalogProfileSchema>;

export const isProgressiveProfile = (
  value: McpToolCatalogProfile | undefined,
): value is ProgressiveProfile => value !== undefined && value !== "full";

export const parseMcpToolCatalogProfile = optionalSettingParser(
  "REA_MCP_TOOL_CATALOG_PROFILE",
  mcpToolCatalogProfileSchema,
  'REA_MCP_TOOL_CATALOG_PROFILE must be "full" (default), "hot-cold" or "minimal". Both progressive profiles require a client that refreshes tools after notifications/tools/list_changed.',
);
