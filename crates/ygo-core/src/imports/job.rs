//! What every import is made of: a job with its stages, a lock per kind, the envelope that runs a
//! job on its own thread, and the fan-out for thousands of small downloads.
//!
//! Jobs live in memory (the last [`JOBS_KEPT`]): progress for someone watching, not a record
//! anything depends on (Q15). The one fact kept across restarts — when a whole Database import
//! last completed — is written by the Database import itself.

use std::collections::{BTreeMap, VecDeque};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use specta::Type;

use crate::decks::AffectedDeck;
use crate::error::{AppError, AppResult, ErrorCode};
use crate::now;
use crate::vocabulary::{ImportKind, ImportScope, ImportStage, ImportStatus};

pub const JOBS_KEPT: usize = 20;
/// A running stage publishes its progress at most this often (stage and status changes always).
const PUBLISH_EVERY: Duration = Duration::from_millis(250);

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct StageProgress {
    pub stage: ImportStage,
    pub status: ImportStatus,
    pub started_at: Option<String>,
    pub finished_at: Option<String>,
    /// `total` / `done` drive the progress bar.
    pub total: u32,
    pub done: u32,
    /// Outcome tallies; the UI words each key under `data.stages.<STAGE>.<key>`.
    pub counts: BTreeMap<String, u32>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ImportJob {
    pub id: String,
    pub kind: ImportKind,
    pub status: ImportStatus,
    /// `None` for a price import.
    pub scope: Option<ImportScope>,
    pub set_code: Option<String>,
    pub passcode: Option<u32>,
    pub force: bool,
    pub started_at: String,
    pub finished_at: Option<String>,
    pub duration_ms: Option<u32>,
    /// A sentence when `FAILED`.
    pub error: Option<String>,
    pub cancel_requested: bool,
    /// Every stage of the kind, from the first snapshot on, in order.
    pub stages: Vec<StageProgress>,
    /// A Database import's: the decks it made illegal (new banlist problems), by name. Set when
    /// the import ends, whatever its outcome — a stopped import keeps what it wrote.
    pub affected_decks: Vec<AffectedDeck>,
}

/// Receives a job's snapshot whenever it changes (the desktop shell turns it into an event).
pub type JobSink = Arc<dyn Fn(&ImportJob) + Send + Sync>;

/// A running job, shared by the worker thread, the download pools and whoever asks for it.
pub struct Job {
    state: Mutex<ImportJob>,
    cancel: AtomicBool,
    started: Instant,
    last_published: Mutex<Instant>,
    sink: Option<JobSink>,
}

impl Job {
    pub fn new(
        kind: ImportKind,
        scope: Option<ImportScope>,
        set_code: Option<String>,
        passcode: Option<u32>,
        force: bool,
        stages: &[ImportStage],
        sink: Option<JobSink>,
    ) -> Arc<Self> {
        let started = Instant::now();
        Arc::new(Self {
            state: Mutex::new(ImportJob {
                id: uuid::Uuid::now_v7().to_string(),
                kind,
                status: ImportStatus::PENDING,
                scope,
                set_code,
                passcode,
                force,
                started_at: now(),
                finished_at: None,
                duration_ms: None,
                error: None,
                cancel_requested: false,
                stages: stages
                    .iter()
                    .map(|&stage| StageProgress {
                        stage,
                        status: ImportStatus::PENDING,
                        started_at: None,
                        finished_at: None,
                        total: 0,
                        done: 0,
                        counts: BTreeMap::new(),
                    })
                    .collect(),
                affected_decks: Vec::new(),
            }),
            cancel: AtomicBool::new(false),
            started,
            last_published: Mutex::new(started),
            sink,
        })
    }

    pub fn snapshot(&self) -> ImportJob {
        self.lock().clone()
    }

    pub fn id(&self) -> String {
        self.lock().id.clone()
    }

    pub fn kind(&self) -> ImportKind {
        self.lock().kind
    }

    pub fn is_finished(&self) -> bool {
        is_final(self.lock().status)
    }

    /// Completes whichever stage is running and starts `stage`.
    pub fn begin(&self, stage: ImportStage) {
        {
            let mut job = self.lock();
            let now = now();
            for progress in &mut job.stages {
                if progress.status == ImportStatus::RUNNING {
                    progress.status = ImportStatus::COMPLETED;
                    progress.finished_at = Some(now.clone());
                }
            }
            if let Some(progress) = job.stages.iter_mut().find(|p| p.stage == stage) {
                progress.status = ImportStatus::RUNNING;
                progress.started_at = Some(now);
            }
        }
        self.publish(true);
    }

    pub fn total(&self, stage: ImportStage, total: u32) {
        self.update(stage, |p| p.total = total);
    }

    pub fn advance(&self, stage: ImportStage, units: u32) {
        self.update(stage, |p| p.done += units);
    }

    /// Counts an outcome without moving the bar. A zero still records the key, so the
    /// UI can say « 0 known printings ».
    pub fn count(&self, stage: ImportStage, outcome: &str, amount: u32) {
        self.update(stage, |p| {
            *p.counts.entry(outcome.to_owned()).or_default() += amount
        });
    }

    /// Counts an outcome and advances the bar by the same amount: the common case.
    pub fn tally(&self, stage: ImportStage, outcome: &str, amount: u32) {
        self.update(stage, |p| {
            *p.counts.entry(outcome.to_owned()).or_default() += amount;
            p.done += amount;
        });
    }

    /// Records the decks the import made illegal; published with the job's final state.
    pub fn affected_decks(&self, decks: Vec<AffectedDeck>) {
        self.lock().affected_decks = decks;
    }

    pub fn request_cancel(&self) {
        self.cancel.store(true, Ordering::SeqCst);
        self.lock().cancel_requested = true;
        self.publish(true);
    }

    pub fn is_cancel_requested(&self) -> bool {
        self.cancel.load(Ordering::SeqCst)
    }

    /// A checkpoint: stops the body if a stop was requested.
    pub fn checkpoint(&self) -> Result<(), Stop> {
        if self.is_cancel_requested() {
            Err(Stop::Cancelled)
        } else {
            Ok(())
        }
    }

    fn update(&self, stage: ImportStage, change: impl FnOnce(&mut StageProgress)) {
        {
            let mut job = self.lock();
            if let Some(progress) = job.stages.iter_mut().find(|p| p.stage == stage) {
                change(progress);
            }
        }
        self.publish(false);
    }

    /// Ends the job: the running stage takes `status`, stages that never started are `SKIPPED`.
    fn finish(&self, status: ImportStatus, error: Option<String>) {
        {
            let mut job = self.lock();
            let now = now();
            for progress in &mut job.stages {
                match progress.status {
                    ImportStatus::PENDING => progress.status = ImportStatus::SKIPPED,
                    ImportStatus::RUNNING => {
                        progress.status = status;
                        progress.finished_at = Some(now.clone());
                    }
                    _ => {}
                }
            }
            job.status = status;
            job.error = error;
            job.finished_at = Some(now);
            job.duration_ms =
                Some(self.started.elapsed().as_millis().min(u128::from(u32::MAX)) as u32);
        }
        self.publish(true);
    }

    fn start(&self) {
        self.lock().status = ImportStatus::RUNNING;
        self.publish(true);
    }

    fn publish(&self, always: bool) {
        let Some(sink) = &self.sink else { return };
        {
            let mut last = self
                .last_published
                .lock()
                .unwrap_or_else(|p| p.into_inner());
            if !always && last.elapsed() < PUBLISH_EVERY {
                return;
            }
            *last = Instant::now();
        }
        sink(&self.snapshot());
    }

    fn lock(&self) -> MutexGuard<'_, ImportJob> {
        self.state.lock().unwrap_or_else(|p| p.into_inner())
    }
}

fn is_final(status: ImportStatus) -> bool {
    matches!(
        status,
        ImportStatus::COMPLETED | ImportStatus::FAILED | ImportStatus::CANCELLED
    )
}

/// Why a job body stopped early.
#[derive(Debug)]
pub enum Stop {
    /// A stop was requested; the job ends `CANCELLED`.
    Cancelled,
    /// The job cannot go on; it ends `FAILED` with this sentence.
    Failed(String),
}

impl From<AppError> for Stop {
    fn from(error: AppError) -> Self {
        Stop::Failed(error.message)
    }
}

/// One import of a kind at a time. A second is refused, never queued: it would
/// write the same rows and double the load on upstream.
#[derive(Default)]
pub struct ImportLock(AtomicBool);

impl ImportLock {
    pub fn try_acquire(&self) -> Option<LockGuard<'_>> {
        self.0
            .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .ok()
            .map(|_| LockGuard(&self.0))
    }
}

/// Releases the lock when dropped, whatever ends the job — a return, an error, a panic — so a
/// rejected or failed submission can never leave it held.
pub struct LockGuard<'a>(&'a AtomicBool);

impl Drop for LockGuard<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

/// The last jobs, newest first.
#[derive(Default)]
pub struct JobStore(Mutex<VecDeque<Arc<Job>>>);

impl JobStore {
    pub fn add(&self, job: Arc<Job>) {
        let mut jobs = self.0.lock().unwrap_or_else(|p| p.into_inner());
        jobs.push_front(job);
        jobs.truncate(JOBS_KEPT);
    }

    pub fn find(&self, id: &str) -> AppResult<Arc<Job>> {
        self.0
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .iter()
            .find(|job| job.id() == id)
            .cloned()
            .ok_or_else(|| AppError::not_found("This import is no longer listed"))
    }

    pub fn list(&self, kind: Option<ImportKind>) -> Vec<ImportJob> {
        self.0
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .iter()
            .filter(|job| kind.is_none_or(|k| job.kind() == k))
            .map(|job| job.snapshot())
            .collect()
    }
}

/// Runs `body` for `job` on its own thread, holding `lock` until it ends whichever way, and
/// turns the outcome into the job's final status. `cleanup` runs before the lock is released.
pub fn spawn<F, C>(job: Arc<Job>, lock: Arc<ImportLock>, body: F, cleanup: C) -> AppResult<()>
where
    F: FnOnce(&Job) -> Result<(), Stop> + Send + 'static,
    C: FnOnce() + Send + 'static,
{
    // Claimed here, on the caller's thread, so a second request is refused at once.
    if lock.try_acquire().map(std::mem::forget).is_none() {
        return Err(AppError::new(
            ErrorCode::ImportRunning,
            "An import of this kind is already running",
        ));
    }
    let worker_lock = Arc::clone(&lock);
    let worker_job = Arc::clone(&job);
    let spawned = std::thread::Builder::new()
        .name(format!("import-{:?}", job.kind()))
        .spawn(move || {
            // Re-wraps the claim taken above in a guard owned by this thread.
            let _guard = LockGuard(&worker_lock.0);
            worker_job.start();
            let outcome =
                std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| body(&worker_job)));
            cleanup();
            match outcome {
                Ok(Ok(())) => worker_job.finish(ImportStatus::COMPLETED, None),
                Ok(Err(Stop::Cancelled)) => {
                    tracing::info!("import cancelled");
                    worker_job.finish(ImportStatus::CANCELLED, None);
                }
                Ok(Err(Stop::Failed(error))) => {
                    tracing::error!(%error, "import failed");
                    worker_job.finish(ImportStatus::FAILED, Some(error));
                }
                Err(_) => {
                    tracing::error!("import panicked");
                    worker_job.finish(
                        ImportStatus::FAILED,
                        Some("Unexpected error; the application log has the details".into()),
                    );
                }
            }
        });
    if let Err(error) = spawned {
        lock.0.store(false, Ordering::SeqCst);
        job.finish(
            ImportStatus::FAILED,
            Some(format!("The import could not be started: {error}")),
        );
        return Err(AppError::internal("The import could not be started"));
    }
    Ok(())
}

/// Runs `task` for every item on `threads` worker threads and waits for all of them. Once a stop
/// is requested, items not yet started are skipped; the stop is then reported to the caller.
pub fn fan_out<T: Send>(
    job: &Job,
    items: Vec<T>,
    threads: usize,
    task: impl Fn(T) + Sync,
) -> Result<(), Stop> {
    let queue = Mutex::new(items.into_iter());
    std::thread::scope(|scope| {
        for _ in 0..threads.max(1) {
            scope.spawn(|| {
                loop {
                    if job.is_cancel_requested() {
                        return;
                    }
                    let next = queue.lock().unwrap_or_else(|p| p.into_inner()).next();
                    match next {
                        Some(item) => task(item),
                        None => return,
                    }
                }
            });
        }
    });
    job.checkpoint()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::AtomicU32;

    fn job(sink: Option<JobSink>) -> Arc<Job> {
        Job::new(
            ImportKind::DATABASE,
            Some(ImportScope::SET),
            Some("LOB".into()),
            None,
            false,
            &[ImportStage::SETS, ImportStage::CARDS],
            sink,
        )
    }

    fn wait(job: &Job) {
        for _ in 0..200 {
            if job.is_finished() {
                return;
            }
            std::thread::sleep(Duration::from_millis(10));
        }
        panic!("job did not finish");
    }

    #[test]
    fn a_failed_body_fails_the_running_stage_and_skips_the_rest_and_releases_the_lock() {
        let lock = Arc::new(ImportLock::default());
        let job = job(None);
        spawn(
            Arc::clone(&job),
            Arc::clone(&lock),
            |job| {
                job.begin(ImportStage::SETS);
                job.tally(ImportStage::SETS, "written", 3);
                Err(Stop::Failed("No set upstream has the code 'LOB'".into()))
            },
            || {},
        )
        .unwrap();
        wait(&job);
        let snapshot = job.snapshot();
        assert_eq!(snapshot.status, ImportStatus::FAILED);
        assert_eq!(
            snapshot.error.as_deref(),
            Some("No set upstream has the code 'LOB'")
        );
        assert_eq!(snapshot.stages[0].status, ImportStatus::FAILED);
        assert_eq!(snapshot.stages[0].counts["written"], 3);
        assert_eq!(snapshot.stages[1].status, ImportStatus::SKIPPED);
        assert!(lock.try_acquire().is_some(), "the lock is released");
    }

    #[test]
    fn a_second_import_is_refused_while_one_runs_and_a_panic_still_releases_the_lock() {
        let lock = Arc::new(ImportLock::default());
        let (tx, rx) = std::sync::mpsc::channel::<()>();
        let first = job(None);
        spawn(
            Arc::clone(&first),
            Arc::clone(&lock),
            move |_| {
                rx.recv().ok();
                panic!("boom")
            },
            || {},
        )
        .unwrap();
        let refused = spawn(job(None), Arc::clone(&lock), |_| Ok(()), || {}).unwrap_err();
        assert_eq!(refused.code, ErrorCode::ImportRunning);
        tx.send(()).unwrap();
        wait(&first);
        assert_eq!(first.snapshot().status, ImportStatus::FAILED);
        assert!(lock.try_acquire().is_some());
    }

    #[test]
    fn fan_out_stops_starting_items_once_cancelled_and_reports_it() {
        let job = job(None);
        let done = AtomicU32::new(0);
        let result = fan_out(&job, (0..1000).collect(), 4, |i: u32| {
            if i == 10 {
                job.request_cancel();
            }
            done.fetch_add(1, Ordering::SeqCst);
        });
        assert!(matches!(result, Err(Stop::Cancelled)));
        assert!(done.load(Ordering::SeqCst) < 1000);
    }

    #[test]
    fn progress_is_published_throttled_but_stage_changes_always() {
        let published = Arc::new(AtomicU32::new(0));
        let counter = Arc::clone(&published);
        let job = job(Some(Arc::new(move |_| {
            counter.fetch_add(1, Ordering::SeqCst);
        })));
        job.begin(ImportStage::SETS);
        for _ in 0..1000 {
            job.advance(ImportStage::SETS, 1);
        }
        job.begin(ImportStage::CARDS);
        let count = published.load(Ordering::SeqCst);
        assert!((2..10).contains(&count), "published {count} times");
        assert_eq!(job.snapshot().stages[0].done, 1000);
    }
}
