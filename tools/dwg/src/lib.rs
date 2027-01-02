//! Zamiana rysunku DWG na DXF w pamięci – dla przeglądarki rysunków (dwgworker.js).
//! Bez wasm-bindgen: strona kopiuje plik pod adres z `buf_new` i odbiera wynik spod `out_ptr`.

use std::io::Cursor;
use std::sync::Mutex;

static OUT: Mutex<Vec<u8>> = Mutex::new(Vec::new());

pub fn convert(data: Vec<u8>) -> Result<Vec<u8>, String> {
    let doc = acadrust::DwgReader::from_stream(Cursor::new(data))
        .read()
        .map_err(|e| e.to_string())?;
    acadrust::DxfWriter::new(&doc).write_to_vec().map_err(|e| e.to_string())
}

#[no_mangle]
pub extern "C" fn buf_new(len: usize) -> *mut u8 {
    Box::into_raw(vec![0u8; len].into_boxed_slice()) as *mut u8
}

/// Zwraca 0, gdy wynikiem jest DXF, a 1, gdy wynikiem jest opis błędu.
///
/// # Safety
/// `ptr` i `len` muszą pochodzić z jednego wywołania `buf_new`; bufor jest tu zwalniany.
#[no_mangle]
pub unsafe extern "C" fn dwg_to_dxf(ptr: *mut u8, len: usize) -> i32 {
    let data = Box::from_raw(std::ptr::slice_from_raw_parts_mut(ptr, len)).into_vec();
    let (code, out) = match convert(data) {
        Ok(v) => (0, v),
        Err(e) => (1, e.into_bytes()),
    };
    *OUT.lock().unwrap() = out;
    code
}

#[no_mangle]
pub extern "C" fn out_ptr() -> *const u8 {
    OUT.lock().unwrap().as_ptr()
}

#[no_mangle]
pub extern "C" fn out_len() -> usize {
    OUT.lock().unwrap().len()
}
