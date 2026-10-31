//! 原 Store 根缓存的稳定序列化；值、密文和数组沿用 serde_json 原行为。
use std::collections::{BTreeMap, HashMap};

pub fn serialize_store(
    cache: &HashMap<String, serde_json::Value>,
) -> Result<Vec<u8>, Box<dyn std::error::Error + Send + Sync>> {
    let root: BTreeMap<&String, &serde_json::Value> = cache.iter().collect();
    Ok(serde_json::to_vec_pretty(&root)?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json, Value};

    #[test]
    fn version_root_bytes_are_stable_across_insertions_and_cold_loads() {
        let expected = br#"{
  "v1": 1,
  "v2": 2,
  "v3": 3,
  "v4": 4
}"#;
        let orders = [
            ["v1", "v2", "v3", "v4"],
            ["v4", "v3", "v2", "v1"],
            ["v2", "v4", "v1", "v3"],
            ["v3", "v1", "v4", "v2"],
        ];
        for cycle in 0..64 {
            let mut cache = HashMap::with_capacity(cycle);
            for key in orders[cycle % orders.len()] {
                let number = match key {
                    "v1" => 1,
                    "v2" => 2,
                    "v3" => 3,
                    "v4" => 4,
                    _ => unreachable!(),
                };
                cache.insert(key.to_owned(), json!(number));
            }
            assert_eq!(serialize_store(&cache).unwrap(), expected, "插入批次 {cycle}");
            let cold: HashMap<String, Value> = serde_json::from_slice(expected).unwrap();
            assert_eq!(serialize_store(&cold).unwrap(), expected, "重载批次 {cycle}");
        }
    }

    #[test]
    fn other_root_keys_use_stable_lexical_order_and_empty_cache_stays_object() {
        let mut cache = HashMap::new();
        for (key, value) in [("中文", 4), ("v2", 3), ("v10", 2), ("a", 1)] {
            cache.insert(key.to_owned(), json!(value));
        }
        let expected = "{\n  \"a\": 1,\n  \"v10\": 2,\n  \"v2\": 3,\n  \"中文\": 4\n}";
        assert_eq!(serialize_store(&cache).unwrap(), expected.as_bytes());
        assert_eq!(serialize_store(&HashMap::new()).unwrap(), b"{}");
    }

    #[test]
    fn all_values_types_array_order_and_opaque_ciphertext_are_unchanged() {
        // 合成不透明字符串，不读取或调用真实密钥、密文、加解密。
        const OPAQUE: &str = "synthetic-dpapi:AAAB+/==\0\r\n中文";
        let source = json!({
            "v4": {
                "opaque": OPAQUE,
                "null": null,
                "bool": false,
                "unsigned": 18_446_744_073_709_551_615u64,
                "signed": -9_223_372_036_854_775_808i64,
                "float": 1.25,
                "text": "引号\"与反斜杠\\及换行\n",
                "array": [3, 1, null, false, {"z": [2, 1], "a": "保留"}],
                "emptyArray": [],
                "emptyObject": {},
                "nested": {"zNested": 2, "aNested": 1}
            },
            "v1": null,
            "v2": [false, true],
            "v3": "旧版本原值"
        });
        let cache: HashMap<String, Value> = serde_json::from_value(source.clone()).unwrap();
        let before_values: HashMap<_, _> = cache.iter()
            .map(|(key, value)| (key.clone(), serde_json::to_vec(value).unwrap()))
            .collect();
        let bytes = serialize_store(&cache).unwrap();
        let decoded: Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(decoded, source);
        assert_eq!(decoded["v4"]["opaque"].as_str(), Some(OPAQUE));
        assert_eq!(decoded["v4"]["unsigned"].as_u64(), Some(u64::MAX));
        assert_eq!(decoded["v4"]["signed"].as_i64(), Some(i64::MIN));
        assert!(decoded["v4"]["float"].is_f64());
        assert_eq!(decoded["v4"]["array"], json!([3, 1, null, false, {"z": [2, 1], "a": "保留"}]));
        assert_eq!(decoded["v2"], json!([false, true]));
        let cold: HashMap<String, Value> = serde_json::from_slice(&bytes).unwrap();
        for (key, value) in &cache {
            assert_eq!(serde_json::to_vec(value).unwrap(), before_values[key], "内存值不能改写 {key}");
            assert_eq!(serde_json::to_vec(&cold[key]).unwrap(), before_values[key], "嵌套值序列化不能改写 {key}");
        }
    }
}
