// expect: tsgo TS7006
// strict (noImplicitAny): a parameter without a type is an error, not `any`.
export function twice(x) {
  return [x, x];
}
