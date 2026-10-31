//! 片段时间映射的纯计算与 FFmpeg 滤镜构造。
//! 此模块只依赖 std，便于独立验证；正式反序列化结构在 media_render.rs 严格拒绝未知字段。

pub fn validate(points: &[(f64, f64)], duration: f64) -> Result<Vec<(f64, f64)>, String> {
    if !duration.is_finite() || duration <= 0.0 { return Err("片段有效时长无效".into()); }
    if points.len() < 2 || points.len() > 16 { return Err("timeMap必须包含2–16个时间点".into()); }
    let mut result = points.to_vec();
    for &(source, target) in &result {
        if !source.is_finite() || !target.is_finite() || source < 0.0 || target < 0.0
            || source > duration + 1e-6 || target > duration + 1e-6 {
            return Err("timeMap坐标必须有限且不得越界".into());
        }
    }
    let first = result[0];
    let last = *result.last().unwrap();
    if first.0.abs() > 1e-6 || first.1.abs() > 1e-6
        || (last.0 - duration).abs() > 1e-6 || (last.1 - duration).abs() > 1e-6 {
        return Err("timeMap首末点必须固定于片段两端".into());
    }
    result[0] = (0.0, 0.0);
    let n = result.len() - 1;
    result[n] = (duration, duration);
    for pair in result.windows(2) {
        let ds = pair[1].0 - pair[0].0;
        let dt = pair[1].1 - pair[0].1;
        let speed = ds / dt;
        if ds <= 0.0 || dt <= 0.0 || !speed.is_finite() || !(0.25..=4.0).contains(&speed) {
            return Err("timeMap两轴必须严格递增且速度在0.25–4".into());
        }
    }
    Ok(result)
}

pub fn source_at_target(points: &[(f64, f64)], target: f64) -> Result<f64, String> {
    if points.len() < 2 || !target.is_finite() { return Err("目标时钟或时间映射无效".into()); }
    if target < points[0].1 - 1e-9 || target > points[points.len() - 1].1 + 1e-9 { return Err("目标时钟越界".into()); }
    let target = target.clamp(points[0].1, points[points.len() - 1].1);
    for pair in points.windows(2) {
        if target <= pair[1].1 {
            return Ok(pair[0].0 + (target - pair[0].1) * (pair[1].0 - pair[0].0) / (pair[1].1 - pair[0].1));
        }
    }
    Ok(points[points.len() - 1].0)
}

/// atempo 单级仅接受 0.5–2；分解后覆盖本功能的完整 0.25–4。
pub fn atempo_chain(speed: f64) -> Result<String, String> {
    if !speed.is_finite() || !(0.25..=4.0).contains(&speed) { return Err("音频时间映射速度无效".into()); }
    let mut left = speed;
    let mut filters = Vec::new();
    while left > 2.0 { filters.push("atempo=2".to_string()); left /= 2.0; }
    while left < 0.5 { filters.push("atempo=0.5".to_string()); left /= 0.5; }
    filters.push(format!("atempo={left:.12}"));
    Ok(filters.join(","))
}

/// 输入已精确裁到一段线性 source 窗口；输出从 target 子段的零时钟开始。
pub fn video_filter(speed: f64, target_duration: f64) -> Result<String, String> {
    if !speed.is_finite() || speed <= 0.0 || !target_duration.is_finite() || target_duration <= 0.0 { return Err("视频时间映射滤镜参数无效".into()); }
    // PTS 是 source 时钟；target/source = 1/speed。atempo 才直接使用 source/target。
    let pts_scale = 1.0 / speed;
    Ok(format!("setpts=PTS-STARTPTS,setpts={pts_scale:.12}*PTS,trim=duration={target_duration:.12},setpts=PTS-STARTPTS"))
}

pub fn audio_filter(speed: f64, volume: f64, target_duration: f64) -> Result<String, String> {
    if !volume.is_finite() { return Err("原声音量无效".into()); }
    let tempo = atempo_chain(speed)?;
    Ok(format!("asetpts=PTS-STARTPTS,{tempo},volume={volume:.6},apad,atrim=duration={target_duration:.12},asetpts=N/SR/TB"))
}

/// 整clip只量化一次fps，避免map断点分别编码累积帧误差；音频共享同一组源/目标区间。
pub fn filter_graph(points: &[(f64, f64)], fps: f64, with_audio: bool) -> Result<String, String> {
    if points.len() < 2 || !fps.is_finite() || fps < 1.0 { return Err("时间映射图参数无效".into()); }
    let duration = points[points.len() - 1].1;
    let mut expression = String::new();
    for pair in points.windows(2).rev() {
        let value = format!("{:.12}+(T-{:.12})*{:.12}", pair[0].1, pair[0].0,
            (pair[1].1 - pair[0].1) / (pair[1].0 - pair[0].0));
        expression = if expression.is_empty() { value } else { format!("if(lt(T,{:.12}),{value},{expression})", pair[1].0) };
    }
    let mut graph = format!("[0:v]setpts=PTS-STARTPTS,setpts='{expression}/TB',fps={fps:.12},trim=duration={duration:.12},setpts=PTS-STARTPTS[v]");
    if with_audio {
        let count = points.len() - 1;
        graph.push_str(&format!(";[0:a]asplit={count}"));
        for i in 0..count { graph.push_str(&format!("[a{i}]")); }
        for (i, pair) in points.windows(2).enumerate() {
            let speed = (pair[1].0 - pair[0].0) / (pair[1].1 - pair[0].1);
            let target_duration = pair[1].1 - pair[0].1;
            graph.push_str(&format!(";[a{i}]atrim=start={:.12}:end={:.12},asetpts=PTS-STARTPTS,{},apad,atrim=duration={target_duration:.12},asetpts=N/SR/TB[b{i}]", pair[0].0, pair[1].0, atempo_chain(speed)?));
        }
        graph.push(';');
        for i in 0..count { graph.push_str(&format!("[b{i}]")); }
        graph.push_str(&format!("concat=n={count}:v=0:a=1,atrim=duration={duration:.12},asetpts=N/SR/TB[a]"));
    }
    Ok(graph)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn 校验边界及全部非法数值() {
        let two = validate(&[(0.0, 0.0), (5.0 + 5e-7, 5.0 - 5e-7)], 5.0).unwrap();
        assert_eq!(two, vec![(0.0, 0.0), (5.0, 5.0)]);
        let many: Vec<_> = (0..16).map(|i| (i as f64, i as f64)).collect();
        assert_eq!(validate(&many, 15.0).unwrap().len(), 16);
        for bad in [
            vec![(0.0, 0.0)],
            vec![(0.0, 0.0), (5.0, 5.0), (6.0, 6.0)],
            vec![(0.0, 0.0), (f64::NAN, 1.0), (5.0, 5.0)],
            vec![(0.0, 0.0), (f64::INFINITY, 1.0), (5.0, 5.0)],
            vec![(0.0, 0.0), (6.0, 1.0), (5.0, 5.0)],
            vec![(0.0, 0.0), (1.0, 1.0), (1.0, 2.0), (5.0, 5.0)],
            vec![(0.0, 0.0), (0.1, 1.0), (5.0, 5.0)],
            vec![(0.0, 0.0), (4.1, 1.0), (5.0, 5.0)],
            vec![(0.0, 0.0), (1.0, 1.0), (5.0, 4.0)],
        ] { assert!(validate(&bad, 5.0).is_err(), "应拒绝：{bad:?}"); }
    }

    #[test]
    fn 反求及音视频滤镜使用同一速度() {
        let points = validate(&[(0.0,0.0),(1.75,0.75),(2.5,1.75),(3.5,2.75),(4.0,3.5),(4.75,4.25),(124.0/24.0,124.0/24.0)],124.0/24.0).unwrap();
        assert!((source_at_target(&points, 1.0).unwrap() - 1.9375).abs() < 1e-9);
        assert!((source_at_target(&points, 4.25).unwrap() - 4.75).abs() < 1e-9);
        assert_eq!(atempo_chain(4.0).unwrap(), "atempo=2,atempo=2.000000000000");
        assert_eq!(atempo_chain(0.25).unwrap(), "atempo=0.5,atempo=0.500000000000");
        assert!(video_filter(0.75, 1.0).unwrap().contains("setpts=1.333333333333*PTS"));
        assert!(audio_filter(0.75, 1.0, 1.0).unwrap().contains("atempo=0.750000000000"));
    }

    #[test]
    fn 输出正式实现参考片各段滤镜() {
        let duration = 124.0 / 24.0;
        let points = validate(&[(0.0,0.0),(1.75,0.75),(2.5,1.75),(3.5,2.75),(4.0,3.5),(4.75,4.25),(duration,duration)], duration).unwrap();
        println!("TIME_MAP_REFERENCE_BEGIN");
        for pair in points.windows(2) {
            let ds = pair[1].0 - pair[0].0;
            let dt = pair[1].1 - pair[0].1;
            let speed = ds / dt;
            println!("{:.12}|{:.12}|{:.12}|{:.12}|{}|{}", pair[0].0, pair[1].0, dt, speed, video_filter(speed, dt).unwrap(), audio_filter(speed, 1.0, dt).unwrap());
        }
        println!("TIME_MAP_REFERENCE_END");
    }
}
