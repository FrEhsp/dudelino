/** Entpackt .svgz; schon entpackte Daten bleiben, wie sie sind. Ohne DecompressionStream (WebKit vor 16.4) mit fflate. */
export async function entpackt(roh: Uint8Array): Promise<Uint8Array> {
  if (roh[0] !== 0x1f || roh[1] !== 0x8b) return roh;
  if (typeof DecompressionStream === 'undefined') return (await import('fflate')).gunzipSync(roh);
  return new Uint8Array(await new Response(new Blob([roh as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}
