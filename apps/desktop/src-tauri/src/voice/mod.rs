//! Supervises the Python voice service (`services/voice`, `python -m zen_voice`).
//!
//! Transport is the child's stdio, one JSON object per line: no network port,
//! nothing to authenticate, and the service exits by itself when our end of
//! the pipe closes (including when ZEN crashes or is killed).
//!
//! - stdout: protocol events, forwarded verbatim to every window as `voice://event`
//! - stderr: the service's log, forwarded into ZEN's log
//! - stdin:  commands (`{"cmd": "listen" | "interrupt" | "ask" | ...}`)
//!
//! The process is restarted with a backoff if it dies unexpectedly.

use serde::Serialize;
use serde_json::{json, Value};
use std::{
    io::{BufRead, BufReader, Write},
    path::PathBuf,
    process::{Child, ChildStdin, Command, Stdio},
    sync::{Arc, Mutex},
    thread,
    time::{Duration, Instant},
};
use tauri::{AppHandle, Emitter, Manager};

use crate::persistence::PrefsStore;

pub const EVENT: &str = "voice://event";

/// Lifecycle of the service process (the voice *state* comes from the service).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ServiceStatus {
    Disabled,
    Missing,
    Starting,
    Running,
    Crashed,
    Failed,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceStatus {
    pub service: ServiceStatus,
    /// Last `state` reported by the service (idle, listening, speaking, ...).
    pub state: String,
    pub mic: Option<Value>,
    pub ready: Option<Value>,
    pub last_error: Option<Value>,
}

struct Inner {
    status: VoiceStatus,
    stdin: Option<ChildStdin>,
    child: Option<Arc<Mutex<Child>>>,
    /// Bumped on every (re)start/stop so old reader threads go quiet.
    generation: u64,
    restarts: Vec<Instant>,
}

pub struct VoiceService(Mutex<Inner>);

impl Default for VoiceService {
    fn default() -> Self {
        Self(Mutex::new(Inner {
            status: VoiceStatus {
                service: ServiceStatus::Disabled,
                state: "stopped".into(),
                mic: None,
                ready: None,
                last_error: None,
            },
            stdin: None,
            child: None,
            generation: 0,
            restarts: Vec::new(),
        }))
    }
}

const MAX_RESTARTS_PER_MINUTE: usize = 3;

/// A Job Object that kills every process in it when its last handle closes.
/// The venv's python.exe is a launcher that starts the real interpreter as a
/// child, so killing one PID is not enough; the job takes the whole tree down,
/// including when ZEN itself crashes (the OS closes the handle).
#[cfg(windows)]
mod job {
    use std::{os::windows::io::AsRawHandle, sync::OnceLock};
    use windows_sys::Win32::{
        Foundation::HANDLE,
        System::JobObjects::{
            AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation,
            SetInformationJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
        },
    };

    struct Job(HANDLE);
    unsafe impl Send for Job {}
    unsafe impl Sync for Job {}

    fn job() -> Option<&'static Job> {
        static JOB: OnceLock<Option<Job>> = OnceLock::new();
        JOB.get_or_init(|| unsafe {
            let handle = CreateJobObjectW(std::ptr::null(), std::ptr::null());
            if handle.is_null() {
                return None;
            }
            let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
            info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            let ok = SetInformationJobObject(
                handle,
                JobObjectExtendedLimitInformation,
                &info as *const _ as *const _,
                std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
            );
            (ok != 0).then_some(Job(handle))
        })
        .as_ref()
    }

    /// Put a freshly spawned child (and its future children) in the job.
    pub fn adopt(child: &std::process::Child) {
        match job() {
            Some(job) => unsafe {
                if AssignProcessToJobObject(job.0, child.as_raw_handle() as HANDLE) == 0 {
                    log::warn!("[voice] could not assign the service to the job object");
                }
            },
            None => log::warn!("[voice] job object unavailable"),
        }
    }

    /// Terminate the service's whole process tree (it is the job's only member).
    pub fn kill_tree() {
        if let Some(job) = job() {
            unsafe {
                windows_sys::Win32::System::JobObjects::TerminateJobObject(job.0, 1);
            }
        }
    }
}

fn service_dir() -> PathBuf {
    if let Ok(dir) = std::env::var("ZEN_VOICE_DIR") {
        return PathBuf::from(dir);
    }
    // Development layout: <repo>/apps/desktop/src-tauri -> <repo>/services/voice
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../../services/voice")
}

fn python_exe(dir: &std::path::Path) -> Option<PathBuf> {
    if let Ok(py) = std::env::var("ZEN_VOICE_PYTHON") {
        return Some(PathBuf::from(py));
    }
    let venv = if cfg!(windows) { dir.join(".venv/Scripts/python.exe") } else { dir.join(".venv/bin/python") };
    venv.exists().then_some(venv)
}

/// Service settings derived from ZEN's preferences.
fn service_config(app: &AppHandle) -> Value {
    let prefs = app.state::<PrefsStore>().get();
    let device = |d: &Option<String>| d.clone().filter(|s| !s.is_empty());
    json!({
        "audio": {
            "input_device": device(&prefs.voice_input_device),
            "output_device": device(&prefs.voice_output_device),
        }
    })
}

fn broadcast(app: &AppHandle, payload: Value) {
    let _ = app.emit(EVENT, payload);
}

fn set_service(app: &AppHandle, status: ServiceStatus, error: Option<Value>) {
    let voice = app.state::<VoiceService>();
    {
        let mut inner = voice.0.lock().unwrap();
        inner.status.service = status;
        if status != ServiceStatus::Running {
            inner.status.state = "stopped".into();
        }
        if error.is_some() {
            inner.status.last_error = error.clone();
        }
    }
    log::info!("[voice] service {status:?}");
    broadcast(app, json!({ "type": "service", "status": status, "error": error }));
}

pub fn status(app: &AppHandle) -> VoiceStatus {
    app.state::<VoiceService>().0.lock().unwrap().status.clone()
}

/// Start the service if voice is enabled in preferences.
pub fn init(app: &AppHandle) {
    app.manage(VoiceService::default());
    if app.state::<PrefsStore>().get().voice_enabled {
        start(app);
    }
}

pub fn start(app: &AppHandle) {
    let dir = service_dir();
    let Some(python) = python_exe(&dir) else {
        log::warn!("[voice] service not installed at {}", dir.display());
        set_service(
            app,
            ServiceStatus::Missing,
            Some(json!({
                "code": "service_missing",
                "message": "The voice service is not installed. See services/voice/README.md.",
            })),
        );
        return;
    };

    let voice = app.state::<VoiceService>();
    let generation = {
        let mut inner = voice.0.lock().unwrap();
        if inner.child.is_some() {
            return; // already running
        }
        inner.generation += 1;
        inner.generation
    };
    set_service(app, ServiceStatus::Starting, None);

    let mut cmd = Command::new(&python);
    cmd.args(["-m", "zen_voice"])
        .current_dir(&dir)
        .env("PYTHONUNBUFFERED", "1")
        .env("PYTHONIOENCODING", "utf-8")
        .env("ZEN_VOICE_CONFIG", service_config(app).to_string())
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let mut child = match cmd.spawn() {
        Ok(child) => child,
        Err(err) => {
            log::error!("[voice] spawn {} failed: {err}", python.display());
            set_service(
                app,
                ServiceStatus::Failed,
                Some(json!({ "code": "spawn_failed", "message": err.to_string() })),
            );
            return;
        }
    };
    log::info!("[voice] started service (pid {})", child.id());
    #[cfg(windows)]
    job::adopt(&child);

    let stdout = child.stdout.take().expect("piped stdout");
    let stderr = child.stderr.take().expect("piped stderr");
    let stdin = child.stdin.take();
    let child = Arc::new(Mutex::new(child));
    {
        let mut inner = voice.0.lock().unwrap();
        inner.stdin = stdin;
        inner.child = Some(Arc::clone(&child));
    }

    // stdout: protocol events.
    let app_out = app.clone();
    thread::Builder::new()
        .name("voice-stdout".into())
        .spawn(move || {
            for line in BufReader::new(stdout).lines() {
                let Ok(line) = line else { break };
                match serde_json::from_str::<Value>(&line) {
                    Ok(event) => on_event(&app_out, generation, event),
                    Err(_) => log::debug!("[voice] non-protocol output: {line}"),
                }
            }
        })
        .expect("spawn voice-stdout");

    // stderr: the service's log.
    thread::Builder::new()
        .name("voice-stderr".into())
        .spawn(move || {
            for line in BufReader::new(stderr).lines() {
                let Ok(line) = line else { break };
                if line.starts_with("ERROR") || line.starts_with("CRITICAL") || line.starts_with("Traceback") {
                    log::error!("[voice-py] {line}");
                } else if line.starts_with("WARNING") {
                    log::warn!("[voice-py] {line}");
                } else {
                    log::info!("[voice-py] {line}");
                }
            }
        })
        .expect("spawn voice-stderr");

    // Exit watcher: restart on unexpected exit.
    let app_wait = app.clone();
    thread::Builder::new()
        .name("voice-wait".into())
        .spawn(move || {
            let code = loop {
                if let Ok(Some(status)) = child.lock().unwrap().try_wait() {
                    break status.code();
                }
                thread::sleep(Duration::from_millis(250));
            };
            on_exit(&app_wait, generation, code);
        })
        .expect("spawn voice-wait");
}

fn on_event(app: &AppHandle, generation: u64, event: Value) {
    let voice = app.state::<VoiceService>();
    {
        let mut inner = voice.0.lock().unwrap();
        if inner.generation != generation {
            return;
        }
        match event.get("type").and_then(Value::as_str) {
            Some("state") => {
                if let Some(state) = event.get("state").and_then(Value::as_str) {
                    inner.status.state = state.to_string();
                }
            }
            Some("ready") => {
                inner.status.service = ServiceStatus::Running;
                inner.status.ready = Some(event.clone());
                inner.status.last_error = None;
            }
            Some("mic") => inner.status.mic = Some(event.clone()),
            Some("error") => inner.status.last_error = Some(event.clone()),
            _ => {}
        }
    }
    match event.get("type").and_then(Value::as_str) {
        Some("ready") => {
            log::info!("[voice] service ready");
            broadcast(app, json!({ "type": "service", "status": ServiceStatus::Running }));
        }
        Some("state") => log::info!("[voice] state {}", event["state"]),
        Some("error") => log::warn!("[voice] error {}: {}", event["code"], event["message"]),
        Some("wake") => log::info!("[voice] wake word ({})", event["engine"]),
        _ => {}
    }
    broadcast(app, event);
}

fn on_exit(app: &AppHandle, generation: u64, code: Option<i32>) {
    let voice = app.state::<VoiceService>();
    let should_restart = {
        let mut inner = voice.0.lock().unwrap();
        if inner.generation != generation {
            return; // stopped on purpose (or replaced)
        }
        inner.child = None;
        inner.stdin = None;
        let now = Instant::now();
        inner.restarts.retain(|t| now.duration_since(*t) < Duration::from_secs(60));
        let fatal = matches!(code, Some(2) | Some(3)); // models could not be fetched/loaded
        let retry = !fatal && inner.restarts.len() < MAX_RESTARTS_PER_MINUTE;
        if retry {
            inner.restarts.push(now);
        }
        retry
    };
    log::warn!("[voice] service exited unexpectedly (code {code:?})");
    if should_restart {
        set_service(app, ServiceStatus::Crashed, None);
        let app = app.clone();
        thread::spawn(move || {
            thread::sleep(Duration::from_secs(2));
            start(&app);
        });
    } else {
        let error = status(app).last_error.unwrap_or_else(|| {
            json!({ "code": "service_failed", "message": format!("The voice service stopped (exit code {code:?}).") })
        });
        set_service(app, ServiceStatus::Failed, Some(error));
    }
}

/// Send a command to the service. Returns false if it is not running.
pub fn send(app: &AppHandle, command: &Value) -> bool {
    let voice = app.state::<VoiceService>();
    let mut inner = voice.0.lock().unwrap();
    let Some(stdin) = inner.stdin.as_mut() else { return false };
    let ok = writeln!(stdin, "{command}").and_then(|_| stdin.flush()).is_ok();
    if !ok {
        log::warn!("[voice] could not write to the service");
    }
    ok
}

/// Stop the service: polite shutdown, then kill after a grace period.
pub fn stop(app: &AppHandle) {
    let Some(voice) = app.try_state::<VoiceService>() else { return };
    let child = {
        let mut inner = voice.0.lock().unwrap();
        inner.generation += 1; // silence the old threads; no restart
        if let Some(stdin) = inner.stdin.as_mut() {
            let _ = writeln!(stdin, "{}", json!({ "cmd": "shutdown" }));
            let _ = stdin.flush();
        }
        inner.stdin = None; // closing stdin also tells the service to exit
        inner.child.take()
    };
    if let Some(child) = child {
        let deadline = Instant::now() + Duration::from_millis(1500);
        loop {
            let mut c = child.lock().unwrap();
            if matches!(c.try_wait(), Ok(Some(_))) {
                break;
            }
            if Instant::now() >= deadline {
                log::warn!("[voice] service did not exit in time; killing it");
                #[cfg(windows)]
                job::kill_tree();
                let _ = c.kill();
                let _ = c.wait();
                break;
            }
            drop(c);
            thread::sleep(Duration::from_millis(50));
        }
        log::info!("[voice] service stopped");
    }
}

pub fn set_enabled(app: &AppHandle, enabled: bool) {
    app.state::<PrefsStore>().update(|p| p.voice_enabled = enabled);
    if enabled {
        start(app);
    } else {
        stop(app);
        set_service(app, ServiceStatus::Disabled, None);
    }
}

pub fn restart(app: &AppHandle) {
    stop(app);
    app.state::<VoiceService>().0.lock().unwrap().restarts.clear();
    if app.state::<PrefsStore>().get().voice_enabled {
        start(app);
    }
}

/// Push device changes from preferences to the running service.
pub fn apply_prefs(app: &AppHandle) {
    send(app, &json!({ "cmd": "configure", "config": service_config(app) }));
}
