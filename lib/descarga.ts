// Vercel solo deja responder más de 4.5 MB si la respuesta va por partes.
export function enPartes(bytes: Uint8Array): ReadableStream<Uint8Array> {
  let desde = 0;
  return new ReadableStream({
    pull(c) {
      if (desde >= bytes.length) return c.close();
      c.enqueue(new Uint8Array(bytes.subarray(desde, (desde += 1024 * 1024))));
    },
  });
}
