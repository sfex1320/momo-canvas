//! 仅当前线程的可选优化协作预算；非active调用保持原行为。
use std::cell::Cell;
use std::marker::PhantomData;
use std::rc::Rc;
use std::time::{Duration, Instant};

#[derive(Clone, Copy)]
struct State {
    deadline: Instant,
    exhausted: bool,
}
thread_local! {
    static CURRENT: Cell<Option<State>> = const { Cell::new(None) };
}
pub(crate) struct Scope {
    previous: Option<State>,
    _thread_only: PhantomData<Rc<()>>,
}
impl Scope {
    pub(crate) fn new(duration: Duration) -> Self {
        let deadline = Instant::now() + duration;
        let previous = CURRENT.with(|state| {
            let previous = state.get();
            state.set(Some(State {
                deadline: previous.map_or(deadline, |p| p.deadline.min(deadline)),
                exhausted: previous.is_some_and(|p| p.exhausted),
            }));
            previous
        });
        Self {
            previous,
            _thread_only: PhantomData,
        }
    }
}
impl Drop for Scope {
    fn drop(&mut self) {
        CURRENT.with(|state| state.set(self.previous));
    }
}
pub(crate) fn exhausted() -> bool {
    CURRENT.with(|slot| {
        let Some(mut state) = slot.get() else {
            return false;
        };
        state.exhausted |= Instant::now() >= state.deadline;
        slot.set(Some(state));
        state.exhausted
    })
}
pub(crate) fn check() -> Result<(), String> {
    if exhausted() {
        Err("可选优化协作预算耗尽".into())
    } else {
        Ok(())
    }
}
pub(crate) struct Exhausted;
pub(crate) fn sampling_tick() {
    if exhausted() {
        // 专属控制流载荷，已有安全边界只捕获该载荷；真实panic继续传播。
        std::panic::resume_unwind(Box::new(Exhausted));
    }
}

#[cfg(test)]
pub(crate) fn expire_now_for_test() {
    CURRENT.with(|slot| {
        if let Some(mut state) = slot.get() {
            state.exhausted = true;
            slot.set(Some(state));
        }
    });
}
