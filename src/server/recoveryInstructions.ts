// A host deadline can discard the response before error remediation reaches the
// agent. Teach that distinction at initialization, not just in returned errors.
const RECOVERY_START =
  "Recovery: Fix reported fields against the connected schema. Refresh tools/list only if stale. Never repeat unchanged failures. Unresolved valid lookups imply neither bad arguments nor exhaustive reference search. For REA provider_timeout or resource errors, follow remediation and reuse partial Evidence. ";
const RUNTIME_SETTINGS_RECOVERY =
  "Given an editable setting and bounds, call update_analysis_settings directly or inspect first.";
const LAUNCH_SETTINGS_RECOVERY =
  "Follow launch-setting restart guidance. Add application to REA_MCP_TOOL_FAMILIES and restart for runtime settings tools.";
const EXPLICIT_ARGUMENT_RECOVERY =
  " Explicit arguments override defaults. Runtime changes affect new work only, never unblock cleanup. Adjust only the recommended control and retry after work and cleanup settle.";
const RECOVERY_END =
  " Host timeout without a REA result leaves work and cleanup uncertain. Session status cannot confirm all target-free completion. Avoid uncertain replays. Raise or report the client deadline allowing execution, cleanup and delivery (Codex mcp_servers.<server>.tool_timeout_sec in seconds). Server analysis_timeout_ms (milliseconds) cannot extend it. Stay connected for cleanup retries. Retry connection/startup failure once if safe or definitely unstarted. If persistent, ask the user to restart the MCP client. Run rea doctor for startup failures or missing tools. Preserve needed Evidence before restarting REA.";

/** Only direct callers to runtime settings tools when they are advertised. */
export const recoveryInstructions = (
  runtimeSettingsAvailable: boolean,
): string =>
  `${RECOVERY_START}${runtimeSettingsAvailable ? RUNTIME_SETTINGS_RECOVERY : LAUNCH_SETTINGS_RECOVERY}${EXPLICIT_ARGUMENT_RECOVERY}${RECOVERY_END}`;

/** Recovery when a scoped session cannot advertise the target lifecycle. */
export const SCOPED_NO_TARGET_RECOVERY =
  "No target is open, and this MCP connection does not advertise open_binary. Preserve needed outputs before restarting; retained in-memory Evidence and Unknown history will not carry over. Add session to REA_MCP_TOOL_FAMILIES in the environment that starts REA and restart the server; then call open_binary with the chosen local path.";
