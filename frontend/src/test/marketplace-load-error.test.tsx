import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockTemplates } = vi.hoisted(() => ({ mockTemplates: vi.fn() }));

vi.mock("@/lib/app-data-api", () => ({
  appDataApi: { marketplace: { templates: mockTemplates } },
}));
vi.mock("@/components/Navbar", () => ({ default: () => null }));
vi.mock("@/components/Footer", () => ({ default: () => null }));
vi.mock("@/components/marketplace/TemplatePreviewDialog", () => ({ default: () => null }));

import Marketplace from "@/pages/Marketplace";

describe("Marketplace loading errors", () => {
  beforeEach(() => vi.clearAllMocks());

  it("shows a retry option when the catalog query fails", async () => {
    mockTemplates.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce([]);

    render(<Marketplace />);

    expect(await screen.findByRole("alert")).toHaveTextContent("Unable to load templates");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("No templates match your filters.")).toBeInTheDocument();
    expect(mockTemplates).toHaveBeenCalledTimes(2);
  });
});
