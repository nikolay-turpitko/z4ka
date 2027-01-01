// expect: projcheck testing-only-in-tests
// src/testing/ is test support; product code does not import it.
import { assertEquals } from "../testing/assert.ts";

export const check = assertEquals;
