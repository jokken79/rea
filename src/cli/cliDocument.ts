import { formatCliOutput } from "./cliOutputFormatter.js";
import { jsonOutputParts } from "./jsonOutput.js";
import { jsonLinesErrorRecord } from "./jsonLines.js";
import type { CliOutputFormat, CliPreExecutionError } from "./cliOutput.js";

export const renderCliDocument = (
  value: unknown,
  format: CliOutputFormat,
  stdoutIsTerminal: boolean,
): string =>
  format === "json" || format === "jsonl"
    ? [...jsonOutputParts(value, format, stdoutIsTerminal)].join("")
    : `${formatCliOutput(value, format)}\n`;

export const renderCliOutputArgumentError = (
  error: CliPreExecutionError,
): string => {
  const value = {
    ok: false,
    error: { code: error.code, message: error.message },
  };
  if (error.format === "yaml")
    return `ok: false\nerror:\n  code: ${error.code}\n  message: ${JSON.stringify(error.message)}\n`;
  return `${JSON.stringify(error.format === "jsonl" ? jsonLinesErrorRecord(value) : value)}\n`;
};
