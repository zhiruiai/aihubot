use super::*;

#[test]
fn task_and_receipt_use_only_relative_text_files_and_bounded_utf8() {
    for path in [
        "/temp/a.txt",
        "../../a.txt",
        ".private/a.txt",
        "a\\b.txt",
        "work/NUL.csv",
        "a. /b.md",
        "C:note.md",
        "a?b.txt",
        "run.sh",
        "bad\0.csv",
    ] {
        assert!(
            operation(&json!({"operation":"read","path":path})).is_err(),
            "{path:?}"
        );
    }
    assert!(operation(&json!({"operation":"list","userId":"someone"})).is_err());
    assert!(
        operation(&json!({"operation":"read","path":"report.txt","content":"inject"})).is_err()
    );
    assert!(operation(&json!({"operation":"list","path":5})).is_err());
    assert_eq!(
        operation(&json!({"operation":"list"})).unwrap()["path"],
        "."
    );
    let too_large = "教".repeat(TEXT_LIMIT / 3 + 1);
    assert!(
        operation(&json!({"operation":"write","path":"练习.md","content":too_large})).is_err()
    );

    let mut task = operation(&json!({"operation":"read","path":"班级/练习.MD"})).unwrap();
    task["id"] = json!("example");
    let done = json!({"status":"done", "result":{"content":"月相"}});
    assert_eq!(
        receipt(&task, &done).unwrap().unwrap()["result"]["content"],
        "月相"
    );
    assert!(
        receipt(
            &task,
            &json!({"status":"done","result":{"content":too_large}})
        )
        .is_err()
    );
    assert!(
        receipt(
            &task,
            &json!({"status":"done","result":{"content":"hi","absolutePath":"/home/path"}})
        )
        .is_err()
    );
    assert!(
        receipt(&task, &json!({"status":"failed"}))
            .unwrap()
            .is_err()
    );
    let list = json!({"operation":"list","path":".","id":"example"});
    for name in ["private/name.txt", "run.bat", ".env.json", "CON.txt"] {
        assert!(
            receipt(
                &list,
                &json!({"status":"done","result":{
            "entries":[{"name":name,"kind":"file"}],"truncated":false}})
            )
            .is_err()
        );
    }
}
