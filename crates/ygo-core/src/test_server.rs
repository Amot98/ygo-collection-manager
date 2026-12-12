//! A minimal HTTP/1.1 server for tests: one canned answer per path and query.

use std::collections::HashMap;
use std::io::{BufRead, BufReader, Write};
use std::net::TcpListener;
use std::sync::{Arc, Mutex};
use std::time::Duration;

type Route = Box<dyn Fn() -> (u16, Vec<u8>) + Send + Sync>;

/// A minimal HTTP/1.1 server: one canned answer per path and query.
pub(crate) struct Server {
    pub(crate) base: String,
    routes: Arc<Mutex<HashMap<String, Route>>>,
}

impl Server {
    pub(crate) fn start() -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let routes: Arc<Mutex<HashMap<String, Route>>> = Arc::default();
        let served = Arc::clone(&routes);
        std::thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                let routes = Arc::clone(&served);
                std::thread::spawn(move || {
                    let mut reader = BufReader::new(stream.try_clone().unwrap());
                    let mut request_line = String::new();
                    reader.read_line(&mut request_line).ok();
                    loop {
                        let mut header = String::new();
                        if reader.read_line(&mut header).unwrap_or(0) <= 2 {
                            break;
                        }
                    }
                    let target = request_line
                        .split_whitespace()
                        .nth(1)
                        .unwrap_or("/")
                        .to_owned();
                    let target = target
                        .replace("%20", " ")
                        .replace("+", " ")
                        .replace("%3A", ":");
                    let (status, body) = match routes.lock().unwrap().get(&target) {
                        Some(route) => route(),
                        None => (404, b"not found".to_vec()),
                    };
                    let mut stream = stream;
                    let _ = write!(
                        stream,
                        "HTTP/1.1 {status} X\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                        body.len()
                    );
                    let _ = stream.write_all(&body);
                });
            }
        });
        Self { base, routes }
    }

    pub(crate) fn route(&self, target: &str, status: u16, body: &str) {
        let body = body.as_bytes().to_vec();
        self.routes
            .lock()
            .unwrap()
            .insert(target.to_owned(), Box::new(move || (status, body.clone())));
    }

    pub(crate) fn route_bytes(&self, target: &str, status: u16, body: Vec<u8>) {
        self.routes
            .lock()
            .unwrap()
            .insert(target.to_owned(), Box::new(move || (status, body.clone())));
    }

    pub(crate) fn slow(&self, target: &str, delay: Duration, body: &str) {
        let body = body.as_bytes().to_vec();
        self.routes.lock().unwrap().insert(
            target.to_owned(),
            Box::new(move || {
                std::thread::sleep(delay);
                (200, body.clone())
            }),
        );
    }
}
