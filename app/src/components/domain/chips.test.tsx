import { render, screen } from "@testing-library/react";
import "@/i18n";
import { BanlistIndicator, OwnershipBadge, PrintingDetails } from "@/components/domain/chips";
import { PriceTrend } from "@/components/domain/price";
import { TooltipProvider } from "@/components/ui/tooltip";

const wrap = (ui: React.ReactNode) => render(<TooltipProvider>{ui}</TooltipProvider>);

describe("domain chips", () => {
  it("never says possession by colour alone", () => {
    wrap(
      <>
        <OwnershipBadge owned={3} />
        <OwnershipBadge owned={0} />
      </>,
    );
    expect(screen.getByText("Possédée ×3")).toBeInTheDocument();
    expect(screen.getByText("Manquante")).toBeInTheDocument();
  });

  it("names every printing detail for assistive technologies", () => {
    wrap(<PrintingDetails rarity="ULTRA_RARE" language="EN" condition="NM" firstEdition />);
    expect(screen.getByLabelText("Ultra Rare")).toHaveTextContent("UR");
    expect(screen.getByLabelText("English")).toHaveTextContent("EN");
    expect(screen.getByLabelText(/^NM · /)).toBeInTheDocument();
    expect(screen.getByText("1re")).toBeInTheDocument();
  });

  it("shows the banlist only for a limited card", () => {
    const { container } = wrap(<BanlistIndicator limit={3} />);
    expect(container).toBeEmptyDOMElement();
    wrap(<BanlistIndicator limit={0} />);
    expect(screen.getByText("Interdite")).toBeInTheDocument();
  });

  it("writes the trend's sign, not only its colour", () => {
    wrap(
      <>
        <PriceTrend current={1100} reference={1000} />
        <PriceTrend current={900} reference={1000} />
      </>,
    );
    expect(screen.getByText(/\+10/)).toBeInTheDocument();
    expect(screen.getByText(/−10/)).toBeInTheDocument();
  });
});
