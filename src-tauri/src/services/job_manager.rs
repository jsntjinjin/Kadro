use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use chrono::Utc;
use tauri::{AppHandle, Emitter};
use tokio_util::sync::CancellationToken;

use crate::models::{ActiveJobInfo, JobStatusEvent};

struct RunningJob {
    info: ActiveJobInfo,
    token: CancellationToken,
}

#[derive(Clone, Default)]
pub struct JobManager {
    jobs: Arc<Mutex<HashMap<String, RunningJob>>>,
}

impl JobManager {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn register(&self, app: &AppHandle, job_id: &str, kind: &str, label: &str) -> CancellationToken {
        let token = CancellationToken::new();
        let info = ActiveJobInfo {
            job_id: job_id.to_string(),
            kind: kind.to_string(),
            label: label.to_string(),
            started_at: Utc::now().timestamp_millis(),
        };
        {
            let mut guard = self.jobs.lock().expect("job manager mutex poisoned");
            guard.insert(
                job_id.to_string(),
                RunningJob {
                    info,
                    token: token.clone(),
                },
            );
        }
        let _ = app.emit(
            "job-updated",
            JobStatusEvent {
                job_id: job_id.to_string(),
                kind: kind.to_string(),
                status: "running".to_string(),
                label: label.to_string(),
                generation_id: if kind == "image_generation" {
                    Some(job_id.to_string())
                } else {
                    None
                },
                error: None,
            },
        );
        token
    }

    pub fn finish(&self, app: &AppHandle, job_id: &str, status: &str, error: Option<String>) {
        let removed = {
            let mut guard = self.jobs.lock().expect("job manager mutex poisoned");
            guard.remove(job_id)
        };
        if let Some(job) = removed {
            let _ = app.emit(
                "job-updated",
                JobStatusEvent {
                    job_id: job_id.to_string(),
                    kind: job.info.kind.clone(),
                    status: status.to_string(),
                    label: job.info.label,
                    generation_id: if job.info.kind == "image_generation" {
                        Some(job_id.to_string())
                    } else {
                        None
                    },
                    error,
                },
            );
        }
    }

    pub fn cancel(&self, job_id: &str) -> bool {
        let guard = self.jobs.lock().expect("job manager mutex poisoned");
        if let Some(job) = guard.get(job_id) {
            job.token.cancel();
            true
        } else {
            false
        }
    }

    pub fn cancel_all(&self) {
        let guard = self.jobs.lock().expect("job manager mutex poisoned");
        for job in guard.values() {
            job.token.cancel();
        }
    }

    pub fn list_active(&self) -> Vec<ActiveJobInfo> {
        let guard = self.jobs.lock().expect("job manager mutex poisoned");
        let mut list: Vec<ActiveJobInfo> = guard.values().map(|j| j.info.clone()).collect();
        list.sort_by_key(|j| j.started_at);
        list
    }
}
