use serde::Deserialize;
use serde_json::Value;

#[derive(Deserialize)]
struct Reading {
    fraction: f64,
    expected: f64,
    left: f64,
    right: f64,
    mismatch: f64,
}

impl Reading {
    fn measured(&self) -> bool {
        [
            self.fraction,
            self.expected,
            self.left,
            self.right,
            self.mismatch,
        ]
        .into_iter()
        .all(|n| (0.0..=1.0).contains(&n))
    }

    fn verified(&self) -> bool {
        self.measured() && self.mismatch <= 0.095 && (self.fraction - self.expected).abs() <= 0.065
    }

    fn quarter(&self) -> bool {
        self.left <= 0.09 && self.right >= 0.91 && (0.45..=0.55).contains(&self.expected)
    }
}

#[derive(Deserialize)]
struct Audit<T> {
    outcome: String,
    reasons: Vec<String>,
    before: Option<T>,
    after: T,
}

impl<T> Audit<T> {
    fn decided(&self) -> bool {
        match self.outcome.as_str() {
            "passed" => self.reasons.is_empty(),
            "repaired" => !self.reasons.is_empty() && self.reasons.iter().all(|s| !s.is_empty()),
            _ => false,
        }
    }
}

const FRAMES: usize = 9;

// Validate the recorder's evidence before any output becomes a conversation
// attachment. Arrays enforce the expected nine independent time samples.
pub(super) fn verified(report: &Value, image_simulation: bool, video_simulation: bool) -> bool {
    let Ok(image) = serde_json::from_value::<Audit<Reading>>(report["image"].clone()) else {
        return false;
    };
    let data = &report["video"];
    #[derive(Deserialize)]
    struct VideoAudit {
        outcome: String,
        reasons: Vec<String>,
        before: Option<[Reading; FRAMES]>,
        after: [Reading; FRAMES],
    }
    let Ok(video) = serde_json::from_value::<VideoAudit>(data.clone()) else {
        return false;
    };
    let after = &video.after;
    image.decided()
        && if image_simulation {
            report["image"]["source"] == "phase-simulation"
                && image.before.is_none()
                && image.outcome == "passed"
        } else {
            report["image"]["source"] == "image-model"
                && image.before.as_ref().is_some_and(Reading::measured)
        }
        && image.after.verified()
        && image.after.quarter()
        && if video_simulation {
            data["source"] == "phase-simulation"
                && video.before.is_none()
                && video.outcome == "passed"
                && video.reasons.is_empty()
        } else {
            data["source"] == "video-model"
                && video
                    .before
                    .as_ref()
                    .is_some_and(|rows| rows.iter().all(Reading::measured))
                && matches!(
                    (video.outcome.as_str(), video.reasons.is_empty()),
                    ("passed", true) | ("repaired", false)
                )
        }
        && data["sampledFrames"].as_u64() == Some(FRAMES as u64)
        && data["duration"]
            .as_f64()
            .is_some_and(|s| (5.0..=9.0).contains(&s))
        && after.iter().all(Reading::verified)
        && after[0].quarter()
        && after[FRAMES - 1].fraction >= 0.91
        && after[FRAMES - 1].fraction - after[0].fraction >= 0.38
        && after
            .windows(2)
            .all(|w| w[1].fraction + 0.035 >= w[0].fraction)
}

#[cfg(test)]
#[path = "../../tests/unit/agent/lunar_evidence.rs"]
mod tests;
