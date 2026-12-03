use super::verified;
use serde_json::{Value, json};

fn report() -> Value {
    let readings: Vec<_> = (0..9).map(|i| {
        let light = 0.5 + (i as f64 / 16.0);
        json!({"fraction":light,"expected":light,"left":2.0 * light - 1.0,"right":1,"mismatch":0})
    }).collect();
    json!({"image":{"source":"image-model","outcome":"passed","reasons":[],"before":readings[0],"after":readings[0]},
           "video":{"source":"video-model","outcome":"passed","reasons":[],"before":readings,"after":readings,"sampledFrames":9,"duration":6.1}})
}

#[test]
fn requires_bounded_encoded_frame_evidence() {
    let mut data = report();
    assert!(verified(&data, false, false));
    data["video"]["after"].as_array_mut().unwrap().pop();
    assert!(!verified(&data, false, false));
    let mut data = report();
    data["video"]["before"][3]["mismatch"] = json!(-1);
    assert!(!verified(&data, false, false));
    let mut data = report();
    data["image"]["after"]["left"] = json!(1);
    assert!(!verified(&data, false, false));
    assert!(!verified(
        &json!({"image":{"outcome":"passed"},"video":{"outcome":"passed","sampledFrames":9}}),
        false,
        false
    ));
}

#[test]
fn simulation_requires_an_explicit_source_and_has_no_original_video() {
    let mut data = report();
    assert!(!verified(&data, false, true));
    data["video"].as_object_mut().unwrap().remove("before");
    data["video"]["source"] = json!("phase-simulation");
    assert!(verified(&data, false, true));
    assert!(!verified(&data, false, false));
}

#[test]
fn independently_checks_the_origin_of_each_medium() {
    for diagram in [false, true] {
        for movie in [false, true] {
            let mut data = report();
            for (field, simulated) in [("image", diagram), ("video", movie)] {
                if simulated {
                    data[field].as_object_mut().unwrap().remove("before");
                    data[field]["source"] = json!("phase-simulation");
                }
            }
            assert!(verified(&data, diagram, movie));
            assert!(!verified(&data, !diagram, movie));
        }
    }
}
