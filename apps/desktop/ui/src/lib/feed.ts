// No background refresh or persisted subscription tokens.
export async function readCalendar(address: string, signal: AbortSignal) {
  const url = new URL(address.trim().replace(/^webcal:\/\//i, 'https://'));
  if (url.protocol !== 'https:' || url.username || url.password) throw new TypeError();
  const response = await fetch(url, {
    signal, credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer',
  });
  const reader = response.body?.getReader();
  if (!response.ok || !reader) throw new TypeError();
  const chunks: BlobPart[] = [];
  let size = 0;
  for (;;) {
    const {value, done} = await reader.read();
    if (done) return new File(chunks, 'context.ics', { type:'text/calendar' });
    size += value.byteLength;
    if (size > 2 * 1024 * 1024) {
      await reader.cancel();
      throw new RangeError();
    }
    chunks.push(value);
  }
}
