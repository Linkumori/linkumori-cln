/*
 * Linkumori — src/shared/linkumori_lz4_block.js
 * Copyright (c) 2026–2027 Subham Mahesh
 * License-Identifier: Logical-Short-License
 *
 * Licensed under the Logical Short License (the "License");
 * you may not use this file except in compliance with the License.
 * The License is in the file LICENSE at the root of this project.
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or
 * implied. See the License for the specific language governing
 * permissions and limitations under the License.
 *
 * LZ4 block compression for the bundled rules file
 * (data/linkumori-rules-min.json.lz4). Stores data as:
 *   magic "LKZ4" + version byte + original length uint32-le + raw LZ4 block
 */
(function (root) {
  'use strict';

  // File layout: "LKZ4", a format byte, the original length (32-bit little-endian), then one LZ4 block.
  const HEADER = Object.freeze({ magic: [0x4c, 0x4b, 0x5a, 0x34], version: 1, size: 9 });
  const MIN_MATCH = 4;
  const MAX_OFFSET = 0xffff;
  const NIBBLE = 15;
  const LENGTH_BYTE = 255;

  const toBytes = value => (value instanceof Uint8Array ? value : new Uint8Array(value || 0));
  const encodeText = text =>
    typeof TextEncoder === 'undefined'
      ? Buffer.from(String(text || ''), 'utf8')
      : new TextEncoder().encode(String(text || ''));
  const decodeText = bytes =>
    typeof TextDecoder === 'undefined' ? Buffer.from(bytes).toString('utf8') : new TextDecoder('utf-8').decode(bytes);
  const readUint32 = (bytes, at) =>
    (bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16) | (bytes[at + 3] << 24)) >>> 0;

  // Writes a length past the 4-bit token field as 255-byte steps plus a remainder.
  function writeExtraLength(out, extra) {
    let left = extra;
    for (; left >= LENGTH_BYTE; left -= LENGTH_BYTE) out.push(LENGTH_BYTE);
    out.push(left);
  }

  // One sequence: token, literals, then (unless it is the last) the match offset and length.
  function writeSequence(out, source, from, literals, distance, matchLength) {
    const matchExtra = matchLength > MIN_MATCH ? matchLength - MIN_MATCH : 0;
    out.push((Math.min(literals, NIBBLE) << 4) | Math.min(matchExtra, NIBBLE));
    if (literals >= NIBBLE) writeExtraLength(out, literals - NIBBLE);
    for (let at = from; at < from + literals; at++) out.push(source[at]);
    if (distance === 0) return;
    out.push(distance & 0xff, (distance >>> 8) & 0xff);
    if (matchExtra >= NIBBLE) writeExtraLength(out, matchExtra - NIBBLE);
  }

  const sameFour = (bytes, a, b) =>
    bytes[a] === bytes[b] &&
    bytes[a + 1] === bytes[b + 1] &&
    bytes[a + 2] === bytes[b + 2] &&
    bytes[a + 3] === bytes[b + 3];

  // Greedy compressor: each 4-byte window remembers where it was last seen.
  function packBlock(input) {
    const source = toBytes(input);
    const total = source.length;
    const out = [];
    const lastSeen = new Map();
    let pending = 0;
    let cursor = 0;
    while (total >= MIN_MATCH && cursor <= total - MIN_MATCH) {
      const window = readUint32(source, cursor);
      const earlier = lastSeen.get(window);
      lastSeen.set(window, cursor);
      if (earlier === undefined || cursor - earlier > MAX_OFFSET || !sameFour(source, earlier, cursor)) {
        cursor += 1;
        continue;
      }
      let length = MIN_MATCH;
      while (cursor + length < total && source[earlier + length] === source[cursor + length]) length += 1;
      writeSequence(out, source, pending, cursor - pending, cursor - earlier, length);
      cursor += length;
      pending = cursor;
    }
    if (total < MIN_MATCH || pending < total) writeSequence(out, source, pending, total - pending, 0, 0);
    return new Uint8Array(out);
  }

  function unpackBlock(input, outputLength) {
    const source = toBytes(input);
    const end = source.length;
    const out = new Uint8Array(outputLength);
    let read = 0;
    let written = 0;

    while (read < end) {
      const token = source[read++];

      // Literal run; a full nibble is followed by 255-step extension bytes.
      let literals = token >>> 4;
      for (let step = literals === NIBBLE ? LENGTH_BYTE : 0; step === LENGTH_BYTE; literals += step) {
        if (read >= end) throw new Error('Invalid LZ4 literal length');
        step = source[read++];
      }
      if (read + literals > end || written + literals > out.length) throw new Error('Invalid LZ4 literal copy');
      out.set(source.subarray(read, read + literals), written);
      read += literals;
      written += literals;
      if (read >= end) break;

      // Match: a 2-byte distance back into the output, then its length.
      if (read + 2 > end) throw new Error('Invalid LZ4 offset');
      const distance = source[read] | (source[read + 1] << 8);
      read += 2;
      if (distance === 0 || distance > written) throw new Error('Invalid LZ4 match offset');
      let length = token & NIBBLE;
      for (let step = length === NIBBLE ? LENGTH_BYTE : 0; step === LENGTH_BYTE; length += step) {
        if (read >= end) throw new Error('Invalid LZ4 match length');
        step = source[read++];
      }
      length += MIN_MATCH;
      if (written + length > out.length) throw new Error('Invalid LZ4 match copy');
      // Byte by byte, so a match may overlap the bytes it is writing.
      for (let from = written - distance, left = length; left > 0; left--) out[written++] = out[from++];
    }

    if (written !== out.length) throw new Error('Invalid LZ4 output length');
    return out;
  }

  function wrapBlock(block, originalLength) {
    const out = new Uint8Array(HEADER.size + block.length);
    out.set(HEADER.magic);
    out[4] = HEADER.version;
    for (let shift = 0; shift < 4; shift++) out[5 + shift] = (originalLength >>> (8 * shift)) & 0xff;
    out.set(block, HEADER.size);
    return out;
  }

  function unwrapBlock(input) {
    const bytes = toBytes(input);
    const hasMagic = bytes.length >= HEADER.size && HEADER.magic.every((byte, at) => bytes[at] === byte);
    if (!hasMagic) throw new Error('Invalid Linkumori LZ4 payload');
    if (bytes[4] !== HEADER.version) throw new Error('Unsupported Linkumori LZ4 version');
    return { originalLength: readUint32(bytes, 5), block: bytes.subarray(HEADER.size) };
  }

  function pack(input) {
    const bytes = typeof input === 'string' ? encodeText(input) : new Uint8Array(input || 0);
    return wrapBlock(packBlock(bytes), bytes.length);
  }

  function unpack(input) {
    const { block, originalLength } = unwrapBlock(input);
    return unpackBlock(block, originalLength);
  }

  const api = {
    pack,
    unpack,
    unpackText: input => decodeText(unpack(input)),
    packBlock,
    unpackBlock
  };

  root.LinkumoriPack = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
