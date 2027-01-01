// Stubs for the static screens of the draft in static/index.html: every action
// and submit they name does nothing yet. The other screens work on the
// journal; a screen's stubs leave this file when it does too.
import type { Submit } from "../bind/bind.ts";

const noSubmit: Submit = () => undefined;

export const sketchSubmits: Readonly<Record<"saveSeries", Submit>> = {
  saveSeries: noSubmit,
};
