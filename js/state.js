export function createStore(init) {
  let s = { ...init }; const subs = new Set();
  return { get: () => s, set(p) { s = { ...s, ...p }; subs.forEach(f => f(s, Object.keys(p))); }, subscribe: f => (subs.add(f), () => subs.delete(f)) };
}
