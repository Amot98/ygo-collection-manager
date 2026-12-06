//! `ygo://localhost/{passcode}` (`http://ygo.localhost/{passcode}` on Windows): card artwork for
//! `<img>` tags, from the cache or fetched on demand.
//!
//! Each request is answered from a plain thread, never from async code: the artwork fetch uses a
//! blocking HTTP client, which must not run inside the async runtime.

use tauri::http::{Request, Response, StatusCode, header};
use tauri::{Manager, Runtime, UriSchemeContext, UriSchemeResponder};
use ygo_core::Core;

pub const SCHEME: &str = "ygo";

pub fn handle<R: Runtime>(
    ctx: UriSchemeContext<'_, R>,
    request: Request<Vec<u8>>,
    responder: UriSchemeResponder,
) {
    let app = ctx.app_handle().clone();
    let passcode = request.uri().path().trim_matches('/').parse::<u32>().ok();
    std::thread::spawn(move || {
        let artwork = passcode.and_then(|passcode| app.state::<Core>().artwork(passcode));
        let response = match artwork {
            Some(bytes) => Response::builder()
                .header(header::CONTENT_TYPE, "image/jpeg")
                .header(header::CACHE_CONTROL, "max-age=604800")
                .body(bytes),
            // Bare 404: the <img> shows its fallback frame.
            None => Response::builder()
                .status(StatusCode::NOT_FOUND)
                .body(Vec::new()),
        };
        responder.respond(response.expect("static response parts"));
    });
}
