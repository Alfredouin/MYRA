/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

//! MYRA Shield engine: Brave's adblock-rust behind a small C interface
//! (the same approach as Brave's `adblock-rust-ffi`). The browser loads this
//! library natively and calls it for every request and every page.

use adblock::lists::{FilterSet, ParseOptions};
use adblock::request::Request;
use adblock::resources::{PermissionMask, Resource};
use adblock::Engine;
use std::collections::HashSet;
use std::ffi::{c_char, CStr, CString};
use std::ptr;

fn text<'a>(s: *const c_char) -> Option<&'a str> {
    if s.is_null() {
        return None;
    }
    unsafe { CStr::from_ptr(s) }.to_str().ok()
}

fn out(s: String) -> *mut c_char {
    CString::new(s).map(CString::into_raw).unwrap_or(ptr::null_mut())
}

/// Frees a string returned by this library.
#[no_mangle]
pub extern "C" fn bas_string_free(s: *mut c_char) {
    if !s.is_null() {
        drop(unsafe { CString::from_raw(s) });
    }
}

/* ---- building --------------------------------------------------------- */

#[no_mangle]
pub extern "C" fn bas_filter_set_new() -> *mut FilterSet {
    Box::into_raw(Box::new(FilterSet::new(false)))
}

/// Adds the filter list at `path`. `trusted` lists may use trusted scriptlets
/// (only MYRA's bundled uBlock Origin lists). Returns the number of
/// lines read, or -1 when the file cannot be read.
#[no_mangle]
pub extern "C" fn bas_filter_set_add_file(
    set: *mut FilterSet,
    path: *const c_char,
    trusted: bool,
) -> i64 {
    let (Some(set), Some(path)) = (unsafe { set.as_mut() }, text(path)) else {
        return -1;
    };
    let Ok(list) = std::fs::read_to_string(path) else {
        return -1;
    };
    let lines = list.lines().count() as i64;
    let opts = ParseOptions {
        permissions: if trusted {
            PermissionMask::from_bits(0b1)
        } else {
            PermissionMask::default()
        },
        ..ParseOptions::default()
    };
    set.add_filter_list(list, opts);
    lines
}

/// Adds rules given as text (e.g. the user's own rules).
#[no_mangle]
pub extern "C" fn bas_filter_set_add_text(set: *mut FilterSet, rules: *const c_char) {
    if let (Some(set), Some(rules)) = (unsafe { set.as_mut() }, text(rules)) {
        set.add_filter_list(rules.to_string(), ParseOptions::default());
    }
}

/// Builds an engine from the set (the set is consumed).
#[no_mangle]
pub extern "C" fn bas_engine_from_filter_set(set: *mut FilterSet) -> *mut Engine {
    if set.is_null() {
        return ptr::null_mut();
    }
    let set = unsafe { Box::from_raw(set) };
    Box::into_raw(Box::new(Engine::new_with_filter_set(*set)))
}

#[no_mangle]
pub extern "C" fn bas_engine_new() -> *mut Engine {
    Box::into_raw(Box::new(Engine::default()))
}

#[no_mangle]
pub extern "C" fn bas_engine_free(engine: *mut Engine) {
    if !engine.is_null() {
        drop(unsafe { Box::from_raw(engine) });
    }
}

/// Loads scriptlet and redirect resources (adblock-rust JSON format) from a file.
#[no_mangle]
pub extern "C" fn bas_engine_use_resources_file(engine: *mut Engine, path: *const c_char) -> bool {
    let (Some(engine), Some(path)) = (unsafe { engine.as_mut() }, text(path)) else {
        return false;
    };
    let Ok(json) = std::fs::read_to_string(path) else {
        return false;
    };
    match serde_json::from_str::<Vec<Resource>>(&json) {
        Ok(resources) => {
            engine.use_resources(resources);
            true
        }
        Err(_) => false,
    }
}

/// Saves the compiled engine to `path` (fast start next time).
#[no_mangle]
pub extern "C" fn bas_engine_save(engine: *const Engine, path: *const c_char) -> bool {
    let (Some(engine), Some(path)) = (unsafe { engine.as_ref() }, text(path)) else {
        return false;
    };
    std::fs::write(path, engine.serialize()).is_ok()
}

/// Loads an engine saved with `bas_engine_save`.
#[no_mangle]
pub extern "C" fn bas_engine_load(engine: *mut Engine, path: *const c_char) -> bool {
    let (Some(engine), Some(path)) = (unsafe { engine.as_mut() }, text(path)) else {
        return false;
    };
    let Ok(data) = std::fs::read(path) else {
        return false;
    };
    engine.deserialize(&data).is_ok()
}

/* ---- matching --------------------------------------------------------- */

pub const BAS_BLOCK: i32 = 1;
pub const BAS_IMPORTANT: i32 = 2;
pub const BAS_EXCEPTION: i32 = 4;
pub const BAS_REDIRECT: i32 = 8;
pub const BAS_REWRITE: i32 = 16;
pub const BAS_INVALID: i32 = -1;

/// Checks one network request. Returns a set of BAS_* flags. When a redirect
/// body (data: URL) or a cleaned URL applies, it is written to `extra` and
/// must be freed with `bas_string_free`.
#[no_mangle]
pub extern "C" fn bas_engine_check(
    engine: *const Engine,
    url: *const c_char,
    source_url: *const c_char,
    request_type: *const c_char,
    extra: *mut *mut c_char,
) -> i32 {
    let Some(engine) = (unsafe { engine.as_ref() }) else {
        return BAS_INVALID;
    };
    let (Some(url), Some(source), Some(kind)) = (text(url), text(source_url), text(request_type))
    else {
        return BAS_INVALID;
    };
    let Ok(request) = Request::new(url, source, kind, "get") else {
        return BAS_INVALID;
    };
    let result = engine.check_network_request(&request);
    let mut flags = 0;
    if result.should_block() {
        flags |= BAS_BLOCK;
    }
    if result.important {
        flags |= BAS_IMPORTANT;
    }
    if result.exception.is_some() {
        flags |= BAS_EXCEPTION;
    }
    if !extra.is_null() {
        unsafe { *extra = ptr::null_mut() };
        if let Some(redirect) = result.redirect {
            flags |= BAS_REDIRECT;
            unsafe { *extra = out(redirect) };
        } else if let Some(rewritten) = result.rewritten_url {
            flags |= BAS_REWRITE;
            unsafe { *extra = out(rewritten) };
        }
    }
    flags
}

/// Cosmetic resources for a page, as JSON:
/// {"hide":[...],"procedural":[...],"exceptions":[...],"script":"...","generichide":bool}
#[no_mangle]
pub extern "C" fn bas_engine_cosmetic(engine: *const Engine, url: *const c_char) -> *mut c_char {
    let (Some(engine), Some(url)) = (unsafe { engine.as_ref() }, text(url)) else {
        return ptr::null_mut();
    };
    let r = engine.url_cosmetic_resources(url);
    let json = serde_json::json!({
        "hide": r.hide_selectors,
        "procedural": r.procedural_actions,
        "exceptions": r.exceptions,
        "script": r.injected_script,
        "generichide": r.generichide,
    });
    out(json.to_string())
}

/// Generic hiding selectors for the class names and ids found on a page.
/// All three arguments and the result are JSON arrays of strings.
#[no_mangle]
pub extern "C" fn bas_engine_hidden_class_id(
    engine: *const Engine,
    classes: *const c_char,
    ids: *const c_char,
    exceptions: *const c_char,
) -> *mut c_char {
    let Some(engine) = (unsafe { engine.as_ref() }) else {
        return ptr::null_mut();
    };
    let parse = |s: *const c_char| -> Vec<String> {
        text(s)
            .and_then(|s| serde_json::from_str(s).ok())
            .unwrap_or_default()
    };
    let exceptions: HashSet<String> = parse(exceptions).into_iter().collect();
    let selectors = engine.hidden_class_id_selectors(parse(classes), parse(ids), &exceptions);
    out(serde_json::to_string(&selectors).unwrap_or_else(|_| "[]".into()))
}
