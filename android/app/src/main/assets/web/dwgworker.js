/* Zamiana DWG na DXF poza głównym wątkiem (kod konwertera: tools/dwg). Dostaje { wasm, data }, oddaje { dxf } albo { error }. */
'use strict';
self.onmessage = async ({ data: { wasm, data } }) => {
  try {
    const { instance } = await WebAssembly.instantiate(wasm);
    const x = instance.exports;
    const ptr = x.buf_new(data.byteLength);
    new Uint8Array(x.memory.buffer, ptr, data.byteLength).set(new Uint8Array(data));
    const failed = x.dwg_to_dxf(ptr, data.byteLength);
    const out = new Uint8Array(x.memory.buffer, x.out_ptr(), x.out_len()).slice();
    if (failed) self.postMessage({ error: new TextDecoder().decode(out) });
    else self.postMessage({ dxf: out.buffer }, [out.buffer]);
  } catch (e) {
    self.postMessage({ error: String((e && e.message) || e) });
  }
};
