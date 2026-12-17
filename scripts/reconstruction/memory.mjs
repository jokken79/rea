import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

export const digest = (value) =>
  createHash("sha256").update(value).digest("hex");
export const fingerprint = (value) => digest(JSON.stringify(value));

export async function createMemory({ reuse, sha256 }) {
  const version = fingerprint([
    process.version,
    ...(await Promise.all(
      ["screen.mjs", "../../package-lock.json"].map(async (file) =>
        digest(await readFile(new URL(file, import.meta.url))),
      ),
    )),
  ]);
  const stats = { reused: 0, shared: 0, parsed: 0 };
  const current = new Map();
  const prior = new Map();
  if (reuse !== undefined || sha256 !== undefined) {
    if (!reuse || !sha256)
      throw new Error("--reuse と --sha256 は一緒に指定してください。");
    const bytes = await readFile(resolve(reuse));
    if (digest(bytes) !== sha256)
      throw new Error("前回のモデルの SHA-256 が一致しません。");
    const model = JSON.parse(bytes.toString("utf8"));
    if (model.projection_version === version) {
      for (const state of model.states) {
        if (!state.projection_key) continue;
        const { nodes, stats, counters, clickIndex } = state;
        prior.set(state.projection_key, { nodes, stats, counters, clickIndex });
      }
    }
  }
  return {
    version,
    stats,
    project(key, produce) {
      if (current.has(key)) {
        stats.shared++;
        return current.get(key);
      }
      const hit = prior.get(key);
      if (hit) stats.reused++;
      else stats.parsed++;
      const value = hit ?? produce();
      current.set(key, value);
      return value;
    },
  };
}
