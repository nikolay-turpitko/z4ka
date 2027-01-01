// expect: deno Requires env access
// expect: deno Requires read access
// expect: deno Requires net access
// Tests run with no permissions: domain tests need no environment, files or
// network. If the gate's `deno test` gains --allow-* (or -A), these stop failing.
Deno.test("env is denied", () => {
  Deno.env.get("HOME");
});

Deno.test("read is denied", () => {
  Deno.readTextFileSync("/etc/hostname");
});

Deno.test("net is denied", async () => {
  await fetch("https://example.invalid/");
});
