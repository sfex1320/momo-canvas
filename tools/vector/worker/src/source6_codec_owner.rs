//! 仅Codec的轻量同Scope租约；不依赖整图研究类型，不授来源或画质权限。
use super::*;
static NEXT_OWNER_SCOPE: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);
pub(super) fn next_owner_scope_id() -> u64 {
    NEXT_OWNER_SCOPE
        .fetch_update(
            std::sync::atomic::Ordering::Relaxed,
            std::sync::atomic::Ordering::Relaxed,
            |n| n.checked_add(1),
        )
        .unwrap_or(0)
}
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum OwnerKind {
    Codec,
}
#[derive(Debug)]
pub(crate) struct OwnerLease {
    scope_id: u64,
    pub(super) bytes: u64,
    pub(super) kind: OwnerKind,
}
impl OwnerLease {
    pub(crate) fn split(self, first: u64) -> R<(Self, Self)> {
        if first == 0 || first >= self.bytes {
            return Err(Fatal::Input("proper nonempty owner lease split"));
        }
        Ok((
            Self {
                scope_id: self.scope_id,
                bytes: first,
                kind: self.kind,
            },
            Self {
                scope_id: self.scope_id,
                bytes: self.bytes - first,
                kind: self.kind,
            },
        ))
    }
}
impl<W: Work> Scope<'_, W> {
    fn owner_identity(&mut self) -> R<()> {
        if self.owned_scope_id == 0 {
            self.failed = true;
            return Err(Fatal::Resource("scope owner identity exhausted"));
        }
        Ok(())
    }
    pub(super) fn check_owner(&mut self, lease: &OwnerLease) -> R<()> {
        self.owner_identity()?;
        if lease.scope_id != self.owned_scope_id || lease.bytes > self.retained {
            self.failed = true;
            return Err(Fatal::Input(
                "owner lease belongs to another scope or exceeds live ledger",
            ));
        }
        Ok(())
    }
    pub(crate) fn reserve_owner(&mut self, kind: OwnerKind, bytes: u64) -> R<OwnerLease> {
        self.owner_identity()?;
        if bytes == 0 {
            return Err(Fatal::Input("nonempty owner lease"));
        }
        self.reserve(bytes)?;
        Ok(OwnerLease {
            scope_id: self.owned_scope_id,
            bytes,
            kind,
        })
    }
    /// payload须由调用方真正销毁；消费不可复制的原Scope租约后才能退费。
    pub(crate) fn release_owner(&mut self, lease: OwnerLease) -> R<()> {
        self.tick(1)?;
        self.check_owner(&lease)?;
        self.release(lease.bytes)
    }
}
#[cfg(test)]
#[path = "source6_codec_owner_tests.rs"]
mod tests;
