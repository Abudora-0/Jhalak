/** A view with unsaved work sets this. It answers whether leaving is fine. */
export const guard: { leave: (() => Promise<boolean>) | null } = { leave: null };
