import { expect, test, vi } from "vitest";
import { highlightMatches, searchTerms, searchText } from "../src/search";
import type { BundleNested } from "@inlang/sdk/browser";
const bundle = { id: "access_granted", declarations: [], messages: [{ id: "m", bundle_id: "access_granted", locale: "de", selectors: [], variants: [{ id: "v", message_id: "m", matches: [], pattern: [{ type: "text", value: "Diese API unterstützt " }, { type: "expression", arg: { type: "variable-reference", name: "count" } }] }] }] } as unknown as BundleNested;
test("search matches every term against ids, message text and variables, not JSON keys", () => {
  const text = searchText(bundle);
  const matches = (query: string) => searchTerms(query).every(term => text.includes(term));
  expect(matches("diese api")).toBe(true);
  expect(matches("API   diese")).toBe(true);
  expect(matches("access_granted count")).toBe(true);
  expect(matches("diese tickets")).toBe(false);
  expect(matches("variable-reference")).toBe(false);
  expect(matches("locale")).toBe(false);
});

test("highlights matches in text whose lowercase form is longer, like İ", () => {
  const highlighted = (data: string, query: string) => {
    const found: string[] = [];
    let node: { data: string } | null = { data };
    vi.stubGlobal("CSS", { highlights: { set: () => {}, delete: () => {} } });
    vi.stubGlobal("Highlight", class {});
    vi.stubGlobal("NodeFilter", { SHOW_TEXT: 4 });
    vi.stubGlobal("Range", class {
      start = 0;
      setStart(_node: unknown, offset: number) { this.start = offset; }
      setEnd(_node: unknown, offset: number) { found.push(data.slice(this.start, offset)); }
    });
    vi.stubGlobal("document", { createTreeWalker: () => ({ nextNode: () => { const next = node; node = null; return next; } }) });
    highlightMatches({ querySelectorAll: (selector: string) => selector.startsWith(".message-key") ? [{}] : [] } as unknown as Element, searchTerms(query));
    vi.unstubAllGlobals();
    return found;
  };
  expect(highlighted("İstanbul API", "api")).toEqual(["API"]);
  expect(highlighted("İİ 𐐀 API, İzmir", "𐐨 api İzmir")).toEqual(["𐐀", "API", "İzmir"]);
});
