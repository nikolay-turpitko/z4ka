// expect: pass
// Brand constructor file: the only place in src/domain/ where `as` is allowed.
export type ClientId = string & { readonly __brand: "ClientId" };

export function clientId(raw: string): ClientId | undefined {
  return /^[a-z0-9]{1,16}$/.test(raw) ? (raw as ClientId) : undefined;
}
