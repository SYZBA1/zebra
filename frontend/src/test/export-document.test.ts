import { describe, expect, it } from "vitest";
import { escapeHtml } from "@/lib/export-document";

describe("escapeHtml", () => {
  it("escapes HTML from user-authored export values", () => {
    expect(escapeHtml(`<img src=x onerror="alert('x')">&`))
      .toBe("&lt;img src=x onerror=&quot;alert(&#039;x&#039;)&quot;&gt;&amp;");
  });

  it("preserves plain Ethiopian and English text", () => {
    expect(escapeHtml("የንግድ ሰነድ - Zebra")).toBe("የንግድ ሰነድ - Zebra");
  });
});
