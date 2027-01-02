//! Zastępuje skrzynkę `web-time`: sama zamiana DWG na DXF nie potrzebuje zegara, a oryginał
//! wymagałby łącznika wasm-bindgen. Zegar stoi na początku epoki.

pub use std::time::Duration;

pub const UNIX_EPOCH: SystemTime = SystemTime(Duration::ZERO);

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct SystemTime(Duration);

impl SystemTime {
    pub const UNIX_EPOCH: SystemTime = UNIX_EPOCH;
    pub fn now() -> Self {
        UNIX_EPOCH
    }
    pub fn duration_since(&self, earlier: SystemTime) -> Result<Duration, Duration> {
        self.0.checked_sub(earlier.0).ok_or(Duration::ZERO)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct Instant(Duration);

impl Instant {
    pub fn now() -> Self {
        Instant(Duration::ZERO)
    }
    pub fn elapsed(&self) -> Duration {
        Duration::ZERO
    }
    pub fn duration_since(&self, _: Instant) -> Duration {
        Duration::ZERO
    }
}
