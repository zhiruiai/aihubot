use super::{Kind, allows_simulation, requested};
use serde_json::json;

#[test]
fn respects_the_requested_phase_interval() {
    for request in [
        "给孩子做一张月相讲解图和一段视频，检查后发群里。",
        "讲解上弦月，经盈凸月到满月的变化。做成一张图和一段视频。",
        "Review a first-quarter to full moon teaching diagram and video.",
    ] {
        assert!(requested(&json!({"content":request})), "{request}");
    }
    for request in [
        "月相课这次只讲满月，生成教学图和视频。",
        "月相课帮我生成一张图和一段视频，从盈凸月开始，到满月结束。",
        "讲解南半球上弦月，做一张图和短视频。",
        "做一张峨眉月的月相图和一段视频讲解。",
        "Illustrate the crescent moon phase with a diagram and teaching video.",
        "Teach the lunar phases from waxing gibbous to full moon in a diagram and video.",
    ] {
        assert!(!requested(&json!({"content":request})), "{request}");
    }
}

#[test]
fn honors_the_requested_video_source() {
    for phrase in [
        "只接受视频模型原片",
        "请不要用模拟动画替代",
        "No simulation, please.",
        "Model-generated video only.",
    ] {
        assert!(!allows_simulation(&json!({"content":phrase}), Kind::Video));
    }
    for phrase in [
        "生成月相教学图和视频，核对科学性。",
        "如果模型失败，自行制作月相动画。",
        "Create a reviewed lunar diagram and video.",
    ] {
        assert!(allows_simulation(&json!({"content":phrase}), Kind::Video));
    }
}

#[test]
fn original_diagram_and_original_video_are_independent_preferences() {
    let request = json!({"content":"只接受图片模型原图；视频可模拟。"});
    assert!(!allows_simulation(&request, Kind::Image));
    assert!(allows_simulation(&request, Kind::Video));
    let request = json!({"content":"video model only"});
    assert!(allows_simulation(&request, Kind::Image));
    assert!(!allows_simulation(&request, Kind::Video));
}
