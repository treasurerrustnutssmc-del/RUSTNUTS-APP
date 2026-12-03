/** Bounded JPEG marker validation and metadata removal, not a full entropy decoder.
 * Accepts 8-bit sequential/progressive Huffman JPEGs prepared by Expo.
 * APP0–APP15, comments and trailing bytes are never published. */
export function canonicaliseBoundedJpeg(input: Uint8Array, limits: { maxBytes: number; maxSide: number; error: string }): { bytes: Uint8Array; width: number; height: number } {
  const bad = (): never => { throw new Error(limits.error); };
  if (input.length < 4 || input.length > limits.maxBytes || input[0] !== 255 || input[1] !== 216) bad();
  // A bounded input can contain millions of tiny segments. Copy into one bounded
  // output buffer instead of retaining an object/view for every segment.
  const output = new Uint8Array(input.length); output.set(input.subarray(0, 2));
  let written = 2;
  const append = (start: number, end: number) => { output.set(input.subarray(start, end), written); written += end - start; };
  let at = 2, width = 0, height = 0, mode = 0, scans = 0, entropyBytes = 0;
  let quant = false, huffman = false;
  const components = new Set<number>();
  while (at < input.length) {
    const markerStart = at;
    if (input[at++] !== 255) bad();
    while (at < input.length && input[at] === 255) at++;
    const marker = input[at++];
    if (marker === 0xd9) {
      if (!scans || !entropyBytes || at !== input.length) bad();
      output[written++] = 255; output[written++] = 217;
      return { bytes: output.slice(0, written), width, height };
    }
    if (at + 2 > input.length) bad();
    const length = (input[at] << 8) | input[at + 1];
    const end = at + length, body = at + 2;
    if (length < 2 || end > input.length) bad();
    const metadata = marker >= 0xe0 && marker <= 0xef || marker === 0xfe;
    if (marker === 0xc0 || marker === 0xc2) {
      if (mode || length < 8 || input[body] !== 8) bad();
      mode = marker;
      height = (input[body + 1] << 8) | input[body + 2];
      width = (input[body + 3] << 8) | input[body + 4];
      const count = input[body + 5];
      if (![1, 3].includes(count) || length !== 8 + 3 * count || !width || !height || width > limits.maxSide || height > limits.maxSide) bad();
      for (let n = 0; n < count; n++) {
        const pos = body + 6 + n * 3, id = input[pos], sampling = input[pos + 1];
        if (components.has(id) || !(sampling >> 4) || (sampling >> 4) > 4 || !(sampling & 15) || (sampling & 15) > 4 || input[pos + 2] > 3) bad();
        components.add(id);
      }
    } else if (marker === 0xdb) {
      let pos = body;
      if (pos === end) bad();
      while (pos < end) {
        const info = input[pos++]; if ((info >> 4) > 1 || (info & 15) > 3) bad();
        pos += 64 * ((info >> 4) + 1); if (pos > end) bad();
      }
      quant = true;
    } else if (marker === 0xc4) {
      let pos = body;
      if (pos === end) bad();
      while (pos < end) {
        const info = input[pos++]; if ((info >> 4) > 1 || (info & 15) > 3 || pos + 16 > end) bad();
        let symbols = 0, slots = 1;
        for (let n = 0; n < 16; n++) { slots = slots * 2 - input[pos + n]; if (slots < 0) bad(); symbols += input[pos + n]; }
        pos += 16;
        if (!symbols || symbols > 256 || pos + symbols > end) bad();
        pos += symbols;
      }
      huffman = true;
    } else if (marker === 0xdd) {
      if (length !== 4) bad();
    } else if (marker === 0xda) {
      const count = input[body];
      if (!mode || !quant || !huffman || !count || count > components.size || length !== 6 + 2 * count || ++scans > 128) bad();
      const seen = new Set<number>();
      for (let n = 0; n < count; n++) {
        const id = input[body + 1 + n * 2], selector = input[body + 2 + n * 2];
        if (!components.has(id) || seen.has(id) || (selector >> 4) > 3 || (selector & 15) > 3) bad();
        seen.add(id);
      }
      const ss = input[end - 3], se = input[end - 2], approx = input[end - 1];
      if (mode === 0xc0 ? ss !== 0 || se !== 63 || approx !== 0
        : ss > se || se > 63 || (ss === 0 && se !== 0) || (ss > 0 && count !== 1) || (approx >> 4) > 13 || (approx & 15) > 13) bad();
    } else if (!metadata) bad();
    if (!metadata) append(markerStart, end);
    at = end;
    if (marker === 0xda) {
      const start = at;
      let data = 0;
      while (at < input.length) {
        if (input[at] !== 255) { at++; data++; continue; }
        const prefix = at++;
        while (at < input.length && input[at] === 255) at++;
        if (at >= input.length) bad();
        const next = input[at];
        if (next === 0 || next >= 0xd0 && next <= 0xd7) { at++; data++; continue; }
        at = prefix; break;
      }
      if (!data) bad();
      entropyBytes += data;
      append(start, at);
    }
  }
  return bad();
}
