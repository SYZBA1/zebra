import { describe, expect, it } from "vitest";
import { buildPDFDocument, escapeHtml } from "@/lib/export-document";

describe("escapeHtml", () => {
  it("escapes HTML from user-authored export values", () => {
    expect(escapeHtml(`<img src=x onerror="alert('x')">&`))
      .toBe("&lt;img src=x onerror=&quot;alert(&#039;x&#039;)&quot;&gt;&amp;");
  });

  it("preserves plain Ethiopian and English text", () => {
    expect(escapeHtml("የንግድ ሰነድ - Zebra")).toBe("የንግድ ሰነድ - Zebra");
  });

  it("builds printable long-document HTML with pagination-safe paragraphs", () => {
    const longText = Array.from({ length: 30 }, (_, index) => `Paragraph ${index + 1}`).join("\n\n");
    const html = buildPDFDocument(
      "<Project>",
      [{ id: "1", title: "Operations", titleAm: "ስራዎች", children: [] }],
      { "1": longText },
      {},
      "en"
    );
    expect(html).toContain("@page");
    expect(html).toContain("break-inside: auto");
    expect(html).toContain("orphans: 3");
    expect(html).toContain("&lt;Project&gt;");
    expect(html.match(/<p>/g)?.length).toBe(30);
  });
});
