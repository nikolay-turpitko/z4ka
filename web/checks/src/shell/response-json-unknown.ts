// expect: tsgo TS18046
// Response.json() resolves to `unknown` (src/lib-strict-dom.d.ts), not `any`.
export async function load(r: Response): Promise<string> {
  const body = await r.json();
  return body.name;
}
