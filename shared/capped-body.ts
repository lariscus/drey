/**
 * A response's body of at most `maxBytes`, or null when it is longer. It is read as it arrives and given up at the
 * limit: a server that names no length, or a wrong one, cannot fill the memory first.
 */
export async function cappedBody(response: Response, maxBytes: number): Promise<Uint8Array | null> {
  if (Number(response.headers.get('content-length') ?? '') > maxBytes) {
    void response.body?.cancel().catch(() => undefined);
    return null;
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  const reader = response.body?.getReader();
  for (let next = await reader?.read(); next?.value !== undefined; next = await reader?.read()) {
    total += next.value.byteLength;
    if (total > maxBytes) {
      void reader?.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(next.value);
  }
  const bytes = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.byteLength;
  }
  return bytes;
}
