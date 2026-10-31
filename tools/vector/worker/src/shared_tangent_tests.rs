use crate::{Point, optional_budget, shared_tangent};
use std::alloc::{GlobalAlloc, Layout, System};
use std::cell::Cell;

thread_local! { static ALLOC_WATCH:Cell<Option<(usize,usize)>>=const{Cell::new(None)}; }
struct ObservedAllocator;
unsafe impl GlobalAlloc for ObservedAllocator {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        let _ = ALLOC_WATCH.try_with(|watch| {
            if let Some((size, count)) = watch.get() {
                if layout.size() == size {
                    watch.set(Some((size, count + 1)));
                }
            }
        });
        unsafe { System.alloc(layout) }
    }
    unsafe fn dealloc(&self, p: *mut u8, layout: Layout) {
        unsafe { System.dealloc(p, layout) }
    }
    unsafe fn realloc(&self, p: *mut u8, layout: Layout, size: usize) -> *mut u8 {
        let _ = ALLOC_WATCH.try_with(|watch| {
            if let Some((wanted, count)) = watch.get() {
                if size == wanted {
                    watch.set(Some((wanted, count + 1)));
                }
            }
        });
        unsafe { System.realloc(p, layout, size) }
    }
}
#[global_allocator]
static TEST_ALLOCATOR: ObservedAllocator = ObservedAllocator;
fn points() -> [Point; 2] {
    [Point { x: 0., y: 0. }, Point { x: 10., y: 0. }]
}
fn allocations_for_hard(hard: &[usize]) -> (Result<shared_tangent::Candidate, String>, usize) {
    ALLOC_WATCH.with(|watch| watch.set(Some((hard.len() * std::mem::size_of::<usize>(), 0))));
    let result = shared_tangent::candidate(&points(), 0.5, hard);
    let count = ALLOC_WATCH.with(|watch| watch.take().unwrap().1);
    (result, count)
}
#[test]
fn oversized_hard_rejects_before_clone_allocation() {
    let hard = vec![0; 100_001];
    let (result, count) = allocations_for_hard(&hard);
    assert!(result.is_err());
    assert_eq!(count, 0, "超限hard不能先to_vec再拒绝");
}
#[test]
fn invalid_hard_index_rejects_before_clone_allocation() {
    let hard = vec![usize::MAX; 17];
    let (result, count) = allocations_for_hard(&hard);
    assert!(result.is_err());
    assert_eq!(count, 0, "坏索引不能先to_vec再校验");
}
#[test]
fn hard_length_error_precedes_invalid_last_index_scan() {
    let mut hard = vec![0; 100_001];
    hard[100_000] = usize::MAX;
    let error = shared_tangent::stable_indices(&points(), &hard).unwrap_err();
    assert!(
        error.contains("保护数量超限"),
        "必须先数量门，再扫描indices: {error}"
    );
}
#[test]
fn exact_hard_limit_and_last_valid_index_remain_usable() {
    let hard = vec![1; 100_000];
    let c = shared_tangent::candidate(&points(), 0.5, &hard).unwrap();
    assert_eq!(c.fit.segments.len(), 1);
    assert_eq!(c.protected, vec![0, 1]);
}
#[test]
fn invalid_last_index_and_empty_source_reject_without_panic() {
    assert!(shared_tangent::candidate(&points(), 0.5, &[2]).is_err());
    assert!(shared_tangent::candidate(&[], 0.5, &[]).is_err());
    assert!(shared_tangent::stable_indices(&points(), &[2]).is_err());
}
#[test]
fn exhausted_scope_stops_work_and_restores_ordinary_call() {
    let p = points();
    {
        let _scope = optional_budget::Scope::new(std::time::Duration::ZERO);
        assert!(
            shared_tangent::stable_indices(&p, &[]).is_err(),
            "无measure路径的Work.charge也必须观察已耗尽协作预算"
        );
        assert!(
            shared_tangent::candidate(&p, 0.5, &[]).is_err(),
            "Work.charge必须观察已耗尽协作预算"
        );
    }
    assert!(shared_tangent::candidate(&p, 0.5, &[]).is_ok());
    assert_eq!(p, points());
}
