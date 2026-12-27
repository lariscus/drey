/** Null when it is larger than `most` bytes. */
export async function wholeBody(response: Response, most: number): Promise<Uint8Array | null> {
  const reader = response.body?.getReader();
  if (reader === undefined) {
    return new Uint8Array();
  }
  const chunks: Uint8Array[] = [];
  let total = Number(response.headers.get('content-length') ?? 0);
  total = total > most ? total : 0;
  while (total <= most) {
    const { done, value } = await reader.read();
    if (done || value === undefined) {
      return Buffer.concat(chunks);
    }
    chunks.push(value);
    total += value.byteLength;
  }
  void reader.cancel().catch(() => undefined);
  return null;
}
