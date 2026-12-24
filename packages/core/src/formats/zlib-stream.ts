import { Buffer } from "buffer";

function adler32(input: Buffer): number {
  let a = 1;
  let b = 0;

  for (const byte of input) {
    a = (a + byte) % 65521;
    b = (b + a) % 65521;
  }

  return ((b << 16) | a) >>> 0;
}

export function zlibStore(input: Buffer): Buffer {
  const chunks: Buffer[] = [Buffer.from([0x78, 0x01])];

  for (let offset = 0; offset < input.length || offset === 0; offset += 0xffff) {
    const end = Math.min(input.length, offset + 0xffff);
    const block = input.subarray(offset, end);
    const header = Buffer.alloc(5);
    header.writeUInt8(end >= input.length ? 0x01 : 0x00, 0);
    header.writeUInt16LE(block.length, 1);
    header.writeUInt16LE((~block.length) & 0xffff, 3);
    chunks.push(header, block);

    if (input.length === 0) {
      break;
    }
  }

  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(adler32(input), 0);
  chunks.push(checksum);
  return Buffer.concat(chunks);
}

export async function zlibInflate(input: Buffer, maxBytes: number): Promise<Buffer> {
  if (typeof DecompressionStream !== "function") {
    throw new Error("CBS zlib decompression is not supported by this runtime");
  }

  // Bound the amount of compressed input sent to the inflater per chunk.
  let offset = 0;
  const compressed = new ReadableStream<Uint8Array<ArrayBuffer>>({
    pull(controller) {
      const end = Math.min(offset + 4096, input.length);
      controller.enqueue(Uint8Array.from(input.subarray(offset, end)));
      offset = end;
      if (offset === input.length) {
        controller.close();
      }
    },
  });
  const reader = compressed.pipeThrough(new DecompressionStream("deflate")).getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        return Buffer.concat(chunks, size);
      }
      size += value.length;
      if (size > maxBytes) {
        const error = new Error("CBS decompressed data exceeds the declared size");
        await reader.cancel(error);
        throw error;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
}
