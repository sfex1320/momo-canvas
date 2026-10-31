//! Codex app-server 当前只有文字目标约束；本函数不承诺硬像素控制。
pub fn build(operation: Option<&str>, prompt: &str, has_refs: bool, size: Option<&str>, background: Option<&str>) -> Result<String, String> {
    if operation == Some("edit") {
        if !has_refs { return Err("编辑图片必须提供原图".into()); }
        let size_constraint=size.filter(|s| !s.trim().is_empty()).map(|s|format!("\n目标像素尺寸：{s}。此为请求目标；若工具不能精确满足，请保留真实输出，不要裁切或缩放来伪装尺寸一致。构图、比例与未修改内容仍须保持。" )).unwrap_or_default();
        Ok(format!("任务：编辑所附原图。只执行下面的修改要求，未提及部分保持原样；不要重写成整图生成方案。直接调用图片工具返回一张编辑结果。\n修改要求原文：\n{}{size_constraint}", prompt))
    } else {
        Ok(format!("任务：生成新图片。\n{}\n请直接调用内置生图工具，仅生成一张图片。目标尺寸：{}（若不能精确满足请保留比例）。背景：{}。",prompt,size.unwrap_or("自动"),background.unwrap_or("遵照用户要求")))
    }
}
#[cfg(test)] mod tests {
    use super::*;
    #[test] fn edit_passes_separate_requested_size_without_rewriting_modification() {
        let raw="只把方块改为青绿色。\n原始白底不变。";
        let sent=build(Some("edit"),raw,true,Some("1024x1024"),None).unwrap();
        assert!(sent.contains(&format!("修改要求原文：\n{raw}")));
        assert!(sent.contains("目标像素尺寸：1024x1024"), "separate requested size must reach existing app-server text input");
        assert!(sent.contains("不要裁切或缩放"));
    }
    #[test] fn edit_requires_actual_reference_and_absent_size_remains_absent() {
        assert!(build(Some("edit"),"保留",false,Some("1024x1024"),None).is_err());
        assert!(!build(Some("edit"),"保留",true,None,None).unwrap().contains("目标像素尺寸"));
    }
    #[test] fn generation_text_is_unchanged() {
        assert_eq!(build(None,"测试文字",false,Some("1536x1024"),Some("transparent")).unwrap(),"任务：生成新图片。\n测试文字\n请直接调用内置生图工具，仅生成一张图片。目标尺寸：1536x1024（若不能精确满足请保留比例）。背景：transparent。");
    }
}
