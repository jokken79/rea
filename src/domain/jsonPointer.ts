import type { JsonValue } from "./jsonValue.js";
import {
  immutableJsonSnapshotMember,
  isImmutableJsonSnapshot,
  ownJsonMember,
} from "./immutableJson.js";

/** Encode one RFC 6901 reference token. */
export const escapeJsonPointerToken = (token: string): string =>
  token.replaceAll("~", "~0").replaceAll("/", "~1");

export const unescapeJsonPointerToken = (token: string): string =>
  token.replaceAll("~1", "/").replaceAll("~0", "~");

/** Check the RFC 6901 string form before interpreting any reference token. */
export const jsonPointerSyntaxProblem = (
  pointer: string,
): "missing-slash" | "invalid-escape" | null => {
  if (pointer === "") return null;
  if (!pointer.startsWith("/")) return "missing-slash";
  return /~(?![01])/u.test(pointer) ? "invalid-escape" : null;
};

export const jsonPointerTokens = (pointer: string): string[] =>
  pointer === ""
    ? []
    : pointer.slice(1).split("/").map(unescapeJsonPointerToken);

export function jsonPointerValue(
  root: JsonValue,
  pointer: string,
): JsonValue | undefined;
export function jsonPointerValue(root: unknown, pointer: string): unknown;
export function jsonPointerValue(root: unknown, pointer: string): unknown {
  let value = root;
  const read = isImmutableJsonSnapshot(root)
    ? immutableJsonSnapshotMember
    : ownJsonMember;
  for (let start = 1; start <= pointer.length;) {
    if (value === null || typeof value !== "object") return undefined;
    const slash = pointer.indexOf("/", start);
    const token = unescapeJsonPointerToken(
      pointer.slice(start, slash < 0 ? pointer.length : slash),
    );
    value = read(value, token);
    if (slash < 0) break;
    start = slash + 1;
  }
  return value;
}
