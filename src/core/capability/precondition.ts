/** 仅用于可证明尚未产生任何副作用的前置拒绝；提交后不得使用。 */
export class CapabilityPreconditionError extends Error {
  constructor(message: string) { super(message); this.name = "CapabilityPreconditionError"; }
}
