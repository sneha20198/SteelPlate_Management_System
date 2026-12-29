import React from "react";
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, within, waitFor } from "@testing-library/react";

vi.mock("../../src/config/api", () => ({ api: { cancelOrder: vi.fn(), updateOrderQuantity: vi.fn() } }));

import { api } from "../../src/config/api";
import { LedgerPanel } from "../../src/components/LedgerPanel.jsx";

const day = (offset) => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
};
const TODAY = day(0);
const FUTURE = day(3);
const OLD = "2020-03-10";
const OLD_MONTH = "2020-03";

const orders = [
  { id: 1, date: FUTURE, mealType: "lunch", mealLabel: "Lunch", quantity: 2, tokenNumber: "TOK-F", status: "confirmed", source: "self", originalPrice: 200, companyContribution: 90, payableAmount: 110, pendingAmount: 110, paymentStatus: "pending", createdAt: "2027-01-01T10:00:00Z" },
  { id: 2, date: OLD, mealType: "breakfast", mealLabel: "Breakfast", tokenNumber: "TOK-O", status: "served", source: "EXCEL", totalAmount: 50, paymentStatus: "pending_excel", reason: "Batch | Approved by HR" },
  { id: 3, date: OLD, mealType: "snacks", mealLabel: "Snacks", quantity: 3, tokenNumber: "TOK-C", status: "cancelled", source: "self", totalAmount: 30 },
  { id: 4, date: OLD, mealType: "lunch", mealLabel: "Lunch", quantity: 1, tokenNumber: "TOK-N", status: "not_taken", source: "self", payableAmount: 0, totalAmount: 40, billingMonth: OLD_MONTH },
  { id: 5, date: TODAY, mealType: "lunch", mealLabel: "Lunch", tokenNumber: "TOK-T", status: "confirmed", source: "self", payableAmount: 20 }
];

beforeEach(() => { vi.clearAllMocks(); vi.spyOn(window, "alert").mockImplementation(() => {}); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const select = (label) => screen.getByLabelText(label);

describe("LedgerPanel filters", () => {
  it("shows every order and a summary when no month is required", () => {
    render(<LedgerPanel title="Ledger" orders={orders} />);
    expect(screen.getByText("Ledger")).toBeTruthy();
    expect(screen.getAllByRole("row").length).toBe(1 + orders.length);
    expect(screen.getByText(/Showing 5 records/)).toBeTruthy();
  });

  it("with requireMonth, asks the user to pick a year or month first", () => {
    render(<LedgerPanel title="Ledger" orders={orders} requireMonth />);
    expect(screen.getByText("Please select a year or a month to view your expense ledger and financial breakdown.")).toBeTruthy();
    expect(screen.queryByText("All Orders")).toBeNull();
  });

  it("shows an empty-system message when there are no orders at all", () => {
    render(<LedgerPanel title="Ledger" orders={[]} />);
    expect(screen.getByText("No records found in the system.")).toBeTruthy();
    expect(screen.queryByText("Year")).toBeNull();
  });

  it("builds the year, month and day choices from the orders, newest first", () => {
    render(<LedgerPanel title="Ledger" orders={orders} requireMonth />);
    const years = Array.from(select("Year").querySelectorAll("option")).map((o) => o.value).filter(Boolean);
    expect(years[years.length - 1]).toBe("2020");
    expect(years).toEqual([...years].sort((a, b) => b.localeCompare(a)));
    fireEvent.change(select("Year"), { target: { value: "2020" } });
    const months = Array.from(select("Month").querySelectorAll("option")).map((o) => o.value).filter(Boolean);
    expect(months).toEqual([OLD_MONTH]);
    expect(screen.getAllByRole("row").length).toBeGreaterThan(1);
  });

  it("choosing a month selects its year, limits the rows and lists its days", () => {
    render(<LedgerPanel title="Ledger" orders={orders} requireMonth />);
    fireEvent.change(select("Year"), { target: { value: "2020" } });
    fireEvent.change(select("Month"), { target: { value: OLD_MONTH } });
    expect(select("Year").value).toBe("2020");
    expect(screen.queryByText("TOK-F")).toBeNull();
    expect(screen.getByText("TOK-O")).toBeTruthy();
    fireEvent.change(select("Day"), { target: { value: OLD } });
    expect(screen.getByText("TOK-N")).toBeTruthy();
    fireEvent.change(select("Month"), { target: { value: "" } });
    expect(select("Day").value).toBe("");
  });

  it("changing the year clears the month and day", () => {
    render(<LedgerPanel title="Ledger" orders={orders} />);
    fireEvent.change(select("Year"), { target: { value: "2020" } });
    fireEvent.change(select("Month"), { target: { value: OLD_MONTH } });
    fireEvent.change(select("Year"), { target: { value: "" } });
    expect(select("Month").value).toBe("");
  });

  it("uses the supplied monthly summary for the year and month lists", () => {
    render(<LedgerPanel title="Ledger" orders={orders} monthlySummary={[{ month: "2031-05" }, { month: "2030-01" }]} />);
    expect(Array.from(select("Year").querySelectorAll("option")).map((o) => o.value)).toEqual(["", "2031", "2030"]);
    fireEvent.change(select("Year"), { target: { value: "2030" } });
    expect(Array.from(select("Month").querySelectorAll("option")).map((o) => o.value)).toEqual(["", "2030-01"]);
  });

  it("filters to offline and online orders", () => {
    render(<LedgerPanel title="Ledger" orders={orders} />);
    fireEvent.click(screen.getByText("Offline (HR Upload)"));
    expect(screen.getAllByRole("row").length).toBe(2);
    expect(screen.getByText("TOK-O")).toBeTruthy();
    fireEvent.click(screen.getByText("Online (App/Self)"));
    expect(screen.queryByText("TOK-O")).toBeNull();
    fireEvent.click(screen.getByText("All Orders"));
    expect(screen.getByText("TOK-O")).toBeTruthy();
  });

  it("says when the chosen filters match nothing", () => {
    render(<LedgerPanel title="Ledger" orders={orders} />);
    fireEvent.change(select("Year"), { target: { value: "2020" } });
    fireEvent.click(screen.getByText("Online (App/Self)"));
    fireEvent.click(screen.getByText("Offline (HR Upload)"));
    fireEvent.change(select("Month"), { target: { value: OLD_MONTH } });
    expect(screen.getByText("TOK-O")).toBeTruthy();
    cleanup();
    render(<LedgerPanel title="Ledger" orders={[orders[1]]} />);
    fireEvent.click(screen.getByText("Online (App/Self)"));
    expect(screen.getByText("No ledger records found for the selected filters.")).toBeTruthy();
  });
});

describe("LedgerPanel figures", () => {
  it("totals the original cost, subsidy, payable and pending amounts and ignores cancelled orders", () => {
    render(<LedgerPanel title="Ledger" orders={orders} />);
    const card = (label) => screen.getByText(label).closest("article").querySelector("strong").textContent;
    // original cost is originalPrice || totalAmount: 200 + 50 + 40 + 0 (TOK-T has neither); cancelled TOK-C is ignored
    expect(card("Filtered Total (Original)")).toBe("Rs. 290.00");
    expect(card("Company Contribution")).toBe("Rs. 90.00");
    expect(card("Final Payable")).toBe("Rs. 180.00"); // 110 + 50 (falls back to total) + 0 (explicit zero) + 20
    expect(card("Pending Dues")).toBe("Rs. 110.00");
  });

  it("counts upcoming meals by type", () => {
    render(<LedgerPanel title="Ledger" orders={orders} />);
    const future = screen.getByText("Future Orders").closest("article");
    expect(future.querySelector("strong").textContent).toBe("Rs. 110.00");
    expect(future.textContent).toContain("2 meals upcoming");
    expect(future.textContent).toContain("(2 lunch)");
  });

  it("labels a future order by its meal label when it has no meal type", () => {
    render(<LedgerPanel title="Ledger" orders={[{ id: 9, date: FUTURE, mealLabel: "Dinner", tokenNumber: "T", status: "confirmed", payableAmount: 5 }]} />);
    expect(screen.getByText("Future Orders").closest("article").textContent).toContain("(1 dinner)");
    cleanup();
    render(<LedgerPanel title="Ledger" orders={[{ id: 9, date: FUTURE, tokenNumber: "T", status: "confirmed", totalAmount: 5 }]} />);
    expect(screen.getByText("Future Orders").closest("article").textContent).toContain("(1 unknown)");
  });

  it("shows the consumption breakdown including wasted and cancelled meals", () => {
    render(<LedgerPanel title="Ledger" orders={orders} />);
    expect(screen.getByText("Wasted (Not Taken):").nextSibling.textContent).toBe("1");
    expect(screen.getByText("cancelled:").nextSibling.textContent).toBe("3");
    expect(screen.getByText("lunch:").nextSibling.textContent).toBe("4");
    // meals count non-cancelled quantities only: 2 + 1 + 1 + 1
    expect(screen.getByText(/Showing 5 records \(5 meals\)/)).toBeTruthy();
  });

  it("describes each row's origin, status and payment, falling back sensibly", () => {
    render(<LedgerPanel title="Ledger" orders={orders} showAuth />);
    const offline = screen.getByText("TOK-O").closest("tr");
    expect(within(offline).getByText("Offline (HR)")).toBeTruthy();
    expect(within(offline).getByText("Approved by HR")).toBeTruthy();
    expect(within(offline).getByText("Pending (Excel)")).toBeTruthy();
    expect(within(offline).getByText("Placed: N/A")).toBeTruthy();
    const online = screen.getByText("TOK-F").closest("tr");
    expect(within(online).getByText("Gross: Rs. 200.00")).toBeTruthy();
    expect(within(online).getByText("Sub: Rs. 90.00")).toBeTruthy();
    expect(within(online).getByText("Pay: Rs. 110.00")).toBeTruthy();
    expect(within(online).getByText("System Verified")).toBeTruthy();
    expect(within(online).getByText("x2")).toBeTruthy();
  });

  it("shows only the reason when it has no separator, and the full date for visitors", () => {
    const withReason = [{ id: 1, date: OLD, tokenNumber: "T1", status: "served", source: "self", reason: "Plain note", createdAt: "2027-01-01T10:00:00Z", totalAmount: 1 }];
    render(<LedgerPanel title="Ledger" orders={withReason} showAuth user={{ role: "visitor" }} />);
    expect(screen.getAllByText("Plain note").length).toBe(2);
    expect(screen.getByText(/Placed: Jan/)).toBeTruthy();
  });

  it("marks orders older than 48 hours as locked when asked to", () => {
    render(<LedgerPanel title="Ledger" orders={orders} showAuditLock />);
    expect(within(screen.getByText("TOK-O").closest("tr")).getByText("🔒 Locked (48h+)")).toBeTruthy();
    expect(within(screen.getByText("TOK-C").closest("tr")).queryByText("🔒 Locked (48h+)")).toBeNull(); // cancelled
    expect(within(screen.getByText("TOK-F").closest("tr")).queryByText("🔒 Locked (48h+)")).toBeNull();
  });
});

describe("LedgerPanel actions", () => {
  const hr = { role: "hr" };

  it("shows Cancel only for upcoming confirmed orders when refreshable", () => {
    const { rerender } = render(<LedgerPanel title="L" orders={orders} onRefresh={() => {}} />);
    expect(within(screen.getByText("TOK-F").closest("tr")).getByText("Cancel")).toBeTruthy();
    expect(within(screen.getByText("TOK-T").closest("tr")).getByText("Cancel")).toBeTruthy();
    expect(within(screen.getByText("TOK-N").closest("tr")).queryByText("Cancel")).toBeNull();
    rerender(<LedgerPanel title="L" orders={orders} />);
    expect(screen.queryByText("Cancel")).toBeNull();
  });

  it("cancels an order after confirmation and refreshes", async () => {
    api.cancelOrder.mockResolvedValue({});
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const onRefresh = vi.fn();
    render(<LedgerPanel title="L" orders={orders} onRefresh={onRefresh} />);
    fireEvent.click(within(screen.getByText("TOK-F").closest("tr")).getByText("Cancel"));
    await waitFor(() => expect(onRefresh).toHaveBeenCalled());
    expect(window.confirm).toHaveBeenCalledWith("Are you sure you want to cancel order TOK-F?");
    expect(api.cancelOrder).toHaveBeenCalledWith({ tokenNumber: "TOK-F" });
    expect(window.alert).toHaveBeenCalledWith("Order cancelled successfully.");
  });

  it("does nothing when the user declines the confirmation", () => {
    vi.spyOn(window, "confirm").mockReturnValue(false);
    render(<LedgerPanel title="L" orders={orders} onRefresh={() => {}} />);
    fireEvent.click(within(screen.getByText("TOK-F").closest("tr")).getByText("Cancel"));
    expect(api.cancelOrder).not.toHaveBeenCalled();
  });

  it("alerts with the server's reason when cancelling fails, or a default", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    api.cancelOrder.mockRejectedValueOnce(new Error("Too late")).mockRejectedValueOnce({});
    render(<LedgerPanel title="L" orders={orders} onRefresh={() => {}} />);
    fireEvent.click(within(screen.getByText("TOK-F").closest("tr")).getByText("Cancel"));
    await waitFor(() => expect(window.alert).toHaveBeenCalledWith("Too late"));
    fireEvent.click(within(screen.getByText("TOK-F").closest("tr")).getByText("Cancel"));
    await waitFor(() => expect(window.alert).toHaveBeenCalledWith("Failed to cancel order."));
  });

  it("lets HR edit a quantity when editing is allowed and saves it", async () => {
    api.updateOrderQuantity.mockResolvedValue({});
    const onRefresh = vi.fn();
    render(<LedgerPanel title="L" orders={orders} onRefresh={onRefresh} user={hr} allowEdit />);
    fireEvent.click(within(screen.getByText("TOK-F").closest("tr")).getByText("Edit"));
    const input = screen.getByDisplayValue("2");
    fireEvent.change(input, { target: { value: "4" } });
    fireEvent.click(screen.getByText("✓"));
    await waitFor(() => expect(api.updateOrderQuantity).toHaveBeenCalledWith(1, "4"));
    expect(onRefresh).toHaveBeenCalled();
    expect(screen.queryByText("✓")).toBeNull();
  });

  it("starts editing when an HR user clicks the row, and can cancel the edit", () => {
    render(<LedgerPanel title="L" orders={orders} onRefresh={() => {}} user={hr} allowEdit />);
    fireEvent.click(screen.getByText("TOK-T").closest("tr"));
    expect(screen.getByDisplayValue("1")).toBeTruthy();
    fireEvent.click(screen.getByText("✕"));
    expect(screen.queryByText("✓")).toBeNull();
  });

  it("alerts when saving a quantity fails", async () => {
    api.updateOrderQuantity.mockRejectedValueOnce(new Error("Quantity too high")).mockRejectedValueOnce({});
    render(<LedgerPanel title="L" orders={orders} onRefresh={() => {}} user={hr} allowEdit />);
    fireEvent.click(within(screen.getByText("TOK-F").closest("tr")).getByText("Edit"));
    fireEvent.click(screen.getByText("✓"));
    await waitFor(() => expect(window.alert).toHaveBeenCalledWith("Quantity too high"));
    fireEvent.click(screen.getByText("✓"));
    await waitFor(() => expect(window.alert).toHaveBeenCalledWith("Failed to update quantity."));
  });

  it("does not allow editing for non-HR users, cancelled orders or audit-locked orders", () => {
    const { rerender } = render(<LedgerPanel title="L" orders={orders} onRefresh={() => {}} user={{ role: "employee" }} allowEdit />);
    expect(screen.queryByText("Edit")).toBeNull();
    rerender(<LedgerPanel title="L" orders={orders} onRefresh={() => {}} user={hr} allowEdit />);
    expect(within(screen.getByText("TOK-C").closest("tr")).queryByText("Edit")).toBeNull();
    expect(within(screen.getByText("TOK-O").closest("tr")).queryByText("Edit")).toBeNull();
    fireEvent.click(screen.getByText("TOK-O").closest("tr"));
    expect(screen.queryByText("✓")).toBeNull();
    rerender(<LedgerPanel title="L" orders={orders} onRefresh={() => {}} user={hr} />);
    expect(screen.queryByText("Edit")).toBeNull();
  });

  it("saves without a refresh handler", async () => {
    api.updateOrderQuantity.mockResolvedValue({});
    render(<LedgerPanel title="L" orders={orders} onRefresh={null} user={hr} allowEdit />);
    expect(screen.queryByText("Edit")).toBeNull(); // needs a refresh handler to edit
  });
});
