import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockFrom } = vi.hoisted(() => ({ mockFrom: vi.fn() }));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: mockFrom },
}));
vi.mock("@/components/Navbar", () => ({ default: () => null }));
vi.mock("@/components/Footer", () => ({ default: () => null }));
vi.mock("@/components/marketplace/TemplatePreviewDialog", () => ({ default: () => null }));

import Marketplace from "@/pages/Marketplace";

const mockMarketplaceResponse = (response: { data: unknown; error: unknown }) => {
  const query = { order: vi.fn() };
  query.order.mockReturnValueOnce(query).mockResolvedValueOnce(response);
  mockFrom.mockReturnValueOnce({ select: vi.fn(() => query) });
};

describe("Marketplace loading errors", () => {
  beforeEach(() => vi.clearAllMocks());

  it("shows a retry option when the catalog query fails", async () => {
    mockMarketplaceResponse({ data: null, error: { message: "offline" } });
    mockMarketplaceResponse({ data: [], error: null });

    render(<Marketplace />);

    expect(await screen.findByRole("alert")).toHaveTextContent("Unable to load templates");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("No templates match your filters.")).toBeInTheDocument();
    expect(mockFrom).toHaveBeenCalledTimes(2);
  });
});
