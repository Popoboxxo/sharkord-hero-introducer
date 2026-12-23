import { describe, expect, test } from "bun:test";
import { filterIntroFiles } from "../../src/client/filter";

describe("filterIntroFiles", () => {
  test("returns all files for an empty query", () => {
    expect(filterIntroFiles(["a.mp3", "b.mp3"], "")).toEqual(["a.mp3", "b.mp3"]);
    expect(filterIntroFiles(["a.mp3"], "  ")).toEqual(["a.mp3"]);
  });
  test("matches case-insensitively and trims the query", () => {
    expect(filterIntroFiles(["Intro.mp3", "other.mp3"], " intro ")).toEqual(["Intro.mp3"]);
  });
  test("returns empty array when nothing matches", () => {
    expect(filterIntroFiles(["a.mp3"], "zzz")).toEqual([]);
  });
});
