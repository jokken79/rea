import { matchesMagic, readUint16At, readUint32At } from "./binaryContainer.js";

/**
 * Leading signatures of media and GPU-cache containers with public headers:
 *
 * - Ogg Opus: RFC 3533 pages whose first packet is RFC 7845 OpusHead.
 * - RIFF WAVE with fmt tag 0x166 (XMA2WAVEFORMATEX).
 * - Bink 2: `KB2` plus a revision byte.
 * - Vulkan pipeline cache: `VK_PIPELINE_CACHE_HEADER_VERSION_ONE`.
 */
export const OGG_CAPTURE = Buffer.from("OggS", "latin1");
export const OPUS_HEAD = Buffer.from("OpusHead", "latin1");
export const RIFF_MAGIC = Buffer.from("RIFF", "latin1");
export const WAVE_MAGIC = Buffer.from("WAVE", "latin1");
export const BINK2_MAGIC = Buffer.from("KB2", "latin1");
/** `WAVE_FORMAT_XMA2` in the public Windows SDK headers. */
export const WAVE_FORMAT_XMA2 = 0x166;
/** `VK_PIPELINE_CACHE_HEADER_VERSION_ONE` and its 32-byte header. */
export const VK_PIPELINE_CACHE_HEADER_VERSION_ONE = 1;
export const VK_PIPELINE_CACHE_HEADER_SIZE = 32;

/**
 * An Ogg capture pattern whose first page packet begins with OpusHead.
 * The segment table must fit the prefix so the packet start is visible.
 */
export const hasOggOpusHeader = (prefix: Uint8Array): boolean => {
  if (!matchesMagic(prefix, OGG_CAPTURE) || prefix.length < 28) return false;
  if (prefix[4] !== 0) return false;
  const segments = prefix[26];
  if (segments === undefined || prefix.length < 27 + segments) return false;
  let packet = 0;
  for (let index = 0; index < segments; index++) {
    const size = prefix[27 + index];
    if (size === undefined) return false;
    packet += size;
    if (size < 255) break;
  }
  const dataAt = 27 + segments;
  return (
    prefix.length >= dataAt + OPUS_HEAD.length &&
    matchesMagic(prefix.subarray(dataAt), OPUS_HEAD) &&
    packet >= OPUS_HEAD.length
  );
};

/** Decode a complete eight-byte chunk header at its absolute file offset. */
export const riffChunkHeader = (header: Uint8Array, at: number) => {
  const id = String.fromCharCode(
    header[0]!,
    header[1]!,
    header[2]!,
    header[3]!,
  );
  const length = readUint32At(header, 4, true);
  const offset = at + 8;
  const payloadEnd = offset + length;
  return {
    chunk: { id, offset, length },
    payloadEnd,
    alignedEnd: payloadEnd + (length & 1),
  };
};

/** Inspect only top-level headers in the available RIFF prefix. Stop at
 * the first fmt tag so a cut-off XMA2 header still reaches the reader. */
export const hasRiffXma2Header = (prefix: Uint8Array): boolean => {
  if (prefix.length < 12 || !matchesMagic(prefix, RIFF_MAGIC)) return false;
  if (!matchesMagic(prefix.subarray(8), WAVE_MAGIC)) return false;
  const end = Math.min(prefix.length, 8 + readUint32At(prefix, 4, true));
  let at = 12;
  while (at + 8 <= end) {
    const { chunk, alignedEnd } = riffChunkHeader(
      prefix.subarray(at, at + 8),
      at,
    );
    if (chunk.id === "data") return false;
    if (chunk.id === "fmt ")
      return (
        chunk.length >= 16 &&
        chunk.offset + 2 <= end &&
        readUint16At(prefix, chunk.offset, true) === WAVE_FORMAT_XMA2
      );
    at = alignedEnd;
  }
  return false;
};

/**
 * `KB2` plus a lowercase revision letter, the signature form Bink 2 files
 * use. A shorter-than-header file is still claimed so that inspection can
 * report it as truncated instead of unrecognized.
 */
export const hasBink2Header = (prefix: Uint8Array): boolean => {
  const revision = prefix[3];
  return (
    matchesMagic(prefix, BINK2_MAGIC) &&
    revision !== undefined &&
    revision >= 0x61 &&
    revision <= 0x7a
  );
};

/**
 * `VkPipelineCacheHeaderVersionOne`: header size 32 and version 1. There is
 * no magic; only this exact VersionOne size and version pair is claimed. The
 * pair is the signature, so a file cut off after it is still recognized and
 * its reader reports the header as truncated.
 */
export const hasVulkanPipelineCacheHeader = (prefix: Uint8Array): boolean =>
  prefix.length >= 8 &&
  readUint32At(prefix, 0, true) === VK_PIPELINE_CACHE_HEADER_SIZE &&
  readUint32At(prefix, 4, true) === VK_PIPELINE_CACHE_HEADER_VERSION_ONE;
