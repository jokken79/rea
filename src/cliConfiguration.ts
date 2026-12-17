export const cliConfigurationError = async (
  selectedEnvironment: Readonly<Record<string, string | undefined>>,
): Promise<string | undefined> => {
  const value = selectedEnvironment.REA_LOG_LEVEL;
  if (value === undefined) return undefined;
  const { parseLogLevel } = await import("./config/processStart.js");
  const level = parseLogLevel(value);
  if (level.ok) return undefined;
  const { projectAnalysisError } =
    await import("./domain/analysisErrorProjection.js");
  return projectAnalysisError(level.error).message;
};
