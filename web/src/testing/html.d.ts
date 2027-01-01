// Markup and style files imported as text in browser tests (esbuild's text
// loader, `with { type: "text" }`): the tests bind the real page markup and lay
// it out with its real styles.
declare module "*.html" {
  const text: string;
  export default text;
}
declare module "*.css" {
  const text: string;
  export default text;
}
