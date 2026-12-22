//! Windows pointer speed (1-20, the slider in Windows mouse settings) and
//! "Enhance pointer precision" (acceleration), through SystemParametersInfoW.

use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq)]
pub struct MouseState {
    pub speed: i32,
    pub accel: bool,
}

#[derive(Deserialize, Default, Debug)]
pub struct MouseChange {
    pub speed: Option<i32>,
    pub accel: Option<bool>,
}

#[cfg(windows)]
mod win {
    use super::*;
    use std::ffi::c_void;
    use windows_sys::Win32::UI::WindowsAndMessaging::{SystemParametersInfoW, SPI_GETMOUSE, SPI_GETMOUSESPEED, SPI_SETMOUSE, SPI_SETMOUSESPEED};
    // Save to the user profile and tell other apps (SPIF_UPDATEINIFILE | SPIF_SENDCHANGE).
    const SAVE: u32 = 0x01 | 0x02;

    pub fn get() -> Result<MouseState, String> {
        let mut speed: i32 = 0;
        let mut acc = [0i32; 3];
        unsafe {
            if SystemParametersInfoW(SPI_GETMOUSESPEED, 0, &mut speed as *mut i32 as *mut c_void, 0) == 0 {
                return Err("Windows did not report the pointer speed".into());
            }
            if SystemParametersInfoW(SPI_GETMOUSE, 0, acc.as_mut_ptr() as *mut c_void, 0) == 0 {
                return Err("Windows did not report pointer precision".into());
            }
        }
        Ok(MouseState { speed, accel: acc[2] != 0 })
    }

    pub fn set(c: &MouseChange) -> Result<MouseState, String> {
        unsafe {
            if let Some(s) = c.speed {
                if !(1..=20).contains(&s) {
                    return Err("Pointer speed must be 1 to 20".into());
                }
                // SPI_SETMOUSESPEED takes the value itself in pvParam.
                if SystemParametersInfoW(SPI_SETMOUSESPEED, 0, s as usize as *mut c_void, SAVE) == 0 {
                    return Err("Windows refused the pointer speed".into());
                }
            }
            if let Some(a) = c.accel {
                let mut v: [i32; 3] = if a { [6, 10, 1] } else { [0, 0, 0] };
                if SystemParametersInfoW(SPI_SETMOUSE, 0, v.as_mut_ptr() as *mut c_void, SAVE) == 0 {
                    return Err("Windows refused the pointer precision setting".into());
                }
            }
        }
        get()
    }
}

#[cfg(windows)]
pub use win::{get, set};

#[cfg(not(windows))]
pub fn get() -> Result<MouseState, String> {
    Err("Windows only".into())
}
#[cfg(not(windows))]
pub fn set(_: &MouseChange) -> Result<MouseState, String> {
    Err("Windows only".into())
}
