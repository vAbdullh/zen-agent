//! Thin Win32 helpers that Tauri/tao do not expose.

use std::ffi::c_void;
use windows_sys::Win32::{
    Foundation::{HWND, LPARAM, LRESULT, POINT, WPARAM},
    UI::{
        HiDpi::GetDpiForWindow,
        Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON},
        Shell::{DefSubclassProc, SetWindowSubclass},
        WindowsAndMessaging::{
            GetClientRect, GetCursorPos, GetWindowLongPtrW, IsWindow, SetWindowLongPtrW, SetWindowPos,
            GWL_EXSTYLE, STYLESTRUCT, SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE,
            SWP_NOZORDER, WM_STYLECHANGING, WS_EX_APPWINDOW, WS_EX_TOOLWINDOW,
        },
    },
};

/// `HWND` stored as an integer so it can cross threads.
pub type RawHwnd = isize;

pub fn raw_hwnd(window: &tauri::WebviewWindow) -> Option<RawHwnd> {
    window.hwnd().ok().map(|h| h.0 as RawHwnd)
}

const TOOL_WINDOW_SUBCLASS_ID: usize = 0x5A45_4E00; // "ZEN"

/// tao recomputes and rewrites the whole `GWL_EXSTYLE` whenever a window flag
/// changes (show/hide, click-through, always-on-top), which would drop a
/// one-off `WS_EX_TOOLWINDOW`. Instead we intercept every ex-style change and
/// force the tool-window bit on, which keeps the character out of Alt+Tab and
/// the taskbar for the window's whole lifetime.
unsafe extern "system" fn tool_window_proc(
    hwnd: HWND,
    msg: u32,
    wparam: WPARAM,
    lparam: LPARAM,
    _id: usize,
    _data: usize,
) -> LRESULT {
    if msg == WM_STYLECHANGING && wparam as i32 == GWL_EXSTYLE {
        let style = &mut *(lparam as *mut STYLESTRUCT);
        style.styleNew = (style.styleNew | WS_EX_TOOLWINDOW) & !WS_EX_APPWINDOW;
    }
    DefSubclassProc(hwnd, msg, wparam, lparam)
}

/// Must be called on the thread that owns the window (Tauri's main thread,
/// e.g. inside `setup`).
pub fn make_tool_window(window: &tauri::WebviewWindow) {
    let Some(raw) = raw_hwnd(window) else {
        log::warn!("[win32] no HWND for {}; cannot apply tool-window style", window.label());
        return;
    };
    let hwnd = raw as HWND;
    unsafe {
        if SetWindowSubclass(hwnd, Some(tool_window_proc), TOOL_WINDOW_SUBCLASS_ID, 0) == 0 {
            log::warn!("[win32] SetWindowSubclass failed for {}", window.label());
        }
        let ex = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
        SetWindowLongPtrW(hwnd, GWL_EXSTYLE, ex | WS_EX_TOOLWINDOW as isize);
        SetWindowPos(
            hwnd,
            std::ptr::null_mut::<c_void>(),
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED,
        );
    }
    log::info!("[win32] {} marked as tool window (no taskbar / Alt+Tab entry)", window.label());
}

pub fn is_window(hwnd: RawHwnd) -> bool {
    unsafe { IsWindow(hwnd as HWND) != 0 }
}

pub fn left_button_down() -> bool {
    unsafe { (GetAsyncKeyState(VK_LBUTTON as i32) as u16 & 0x8000) != 0 }
}

/// Cursor position relative to the window's client origin, in logical
/// (DPI-independent) pixels, together with the client size in logical pixels.
pub struct CursorSample {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

pub fn sample_cursor(hwnd: RawHwnd) -> Option<CursorSample> {
    use windows_sys::Win32::Graphics::Gdi::ClientToScreen;
    let hwnd = hwnd as HWND;
    unsafe {
        let mut cursor = POINT { x: 0, y: 0 };
        if GetCursorPos(&mut cursor) == 0 {
            return None;
        }
        let mut origin = POINT { x: 0, y: 0 };
        if ClientToScreen(hwnd, &mut origin) == 0 {
            return None;
        }
        let mut rect = std::mem::zeroed();
        if GetClientRect(hwnd, &mut rect) == 0 {
            return None;
        }
        let dpi = GetDpiForWindow(hwnd);
        let scale = if dpi == 0 { 1.0 } else { dpi as f64 / 96.0 };
        Some(CursorSample {
            x: (cursor.x - origin.x) as f64 / scale,
            y: (cursor.y - origin.y) as f64 / scale,
            width: (rect.right - rect.left) as f64 / scale,
            height: (rect.bottom - rect.top) as f64 / scale,
        })
    }
}

/// Copies the window's screen rectangle once (composited output, so the
/// transparent areas show what is behind the window) and returns the mean
/// sRGB luma (0..1) at the given logical points. Points that fall off every
/// monitor are ignored. Returns `None` if nothing could be sampled.
pub fn sample_backdrop_luma(hwnd: RawHwnd, points: &[(f64, f64)]) -> Option<f64> {
    use windows_sys::Win32::{
        Foundation::RECT,
        Graphics::Gdi::{
            BitBlt, CreateCompatibleDC, CreateDIBSection, DeleteDC, DeleteObject, GdiFlush, GetDC,
            MonitorFromPoint, ReleaseDC, SelectObject, BITMAPINFO, BITMAPINFOHEADER, BI_RGB,
            DIB_RGB_COLORS, MONITOR_DEFAULTTONULL, SRCCOPY,
        },
        UI::WindowsAndMessaging::GetWindowRect,
    };

    let hwnd = hwnd as HWND;
    unsafe {
        let mut rect: RECT = std::mem::zeroed();
        if GetWindowRect(hwnd, &mut rect) == 0 {
            return None;
        }
        let (w, h) = (rect.right - rect.left, rect.bottom - rect.top);
        if w <= 0 || h <= 0 {
            return None;
        }
        let dpi = GetDpiForWindow(hwnd);
        let scale = if dpi == 0 { 1.0 } else { dpi as f64 / 96.0 };

        let screen = GetDC(std::ptr::null_mut());
        if screen.is_null() {
            return None;
        }
        let mem = CreateCompatibleDC(screen);
        let mut info: BITMAPINFO = std::mem::zeroed();
        info.bmiHeader = BITMAPINFOHEADER {
            biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: w,
            biHeight: -h, // top-down rows
            biPlanes: 1,
            biBitCount: 32,
            biCompression: BI_RGB,
            ..std::mem::zeroed()
        };
        let mut bits: *mut c_void = std::ptr::null_mut();
        let dib = CreateDIBSection(mem, &info, DIB_RGB_COLORS, &mut bits, std::ptr::null_mut(), 0);

        let mut result = None;
        if !dib.is_null() && !bits.is_null() {
            let old = SelectObject(mem, dib);
            if BitBlt(mem, 0, 0, w, h, screen, rect.left, rect.top, SRCCOPY) != 0 {
                GdiFlush();
                let pixels = std::slice::from_raw_parts(bits as *const u8, (w * h * 4) as usize);
                let (mut sum, mut n) = (0.0, 0u32);
                for &(lx, ly) in points {
                    let x = ((lx * scale) as i32).clamp(0, w - 1);
                    let y = ((ly * scale) as i32).clamp(0, h - 1);
                    let on_screen = POINT { x: rect.left + x, y: rect.top + y };
                    if MonitorFromPoint(on_screen, MONITOR_DEFAULTTONULL).is_null() {
                        continue;
                    }
                    let i = ((y * w + x) * 4) as usize;
                    let (b, g, r) = (pixels[i] as f64, pixels[i + 1] as f64, pixels[i + 2] as f64);
                    sum += (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255.0;
                    n += 1;
                }
                if n > 0 {
                    result = Some(sum / n as f64);
                }
            }
            SelectObject(mem, old);
            DeleteObject(dib);
        }
        DeleteDC(mem);
        ReleaseDC(std::ptr::null_mut(), screen);
        result
    }
}
