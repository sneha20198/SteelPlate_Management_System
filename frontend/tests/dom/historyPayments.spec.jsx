import React from "react";
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";

vi.mock("../../src/config/api", () => ({ api: { placeBulkOrder: vi.fn() } }));

import { api } from "../../src/config/api";
import { ToastProvider } from "../../src/components/Toast.jsx";
import { HistoryPanel } from "../../src/components/HistoryPanel.jsx";
import { RecurringOrdersPanel } from "../../src/components/RecurringOrdersPanel.jsx";
import { VisitorPayments } from "../../src/components/VisitorPayments.jsx";
import { BulkOrderPanel } from "../../src/components/BulkOrderPanel.jsx";

const wrap = (ui) => render(<ToastProvider>{ui}</ToastProvider>);
beforeEach(() => vi.clearAllMocks());
afterEach(() => cleanup());

const orders = [
  { id: 1, date: "2027-01-04", mealLabel: "Lunch", mealType: "lunch", quantity: 2, tokenNumber: "TOK-1", payableAmount: 100, status: "served", source: "self", paymentStatus: "paid", createdAt: "2027-01-03T10:00:00Z" },
  { id: 2, date: "2027-01-05", mealLabel: "Breakfast", mealType: "breakfast", quantity: 1, tokenNumber: "TOK-2", totalAmount: 40, status: "confirmed", source: "EXCEL", paymentStatus: "pending_excel", reason: "Offline entry" },
  { id: 3, date: "2027-01-06", mealLabel: "Snacks", mealType: "snacks", tokenNumber: "TOK-3", payableAmount: 25, status: "cancelled", source: "self" },
  { id: 4, date: "2027-01-07", mealLabel: "Lunch", mealType: "lunch", tokenNumber: "TOK-4", status: "not_taken", source: "EXCEL", payableAmount: 60 },
  { id: 5, date: "2027-02-01", mealLabel: "Lunch", mealType: "lunch", tokenNumber: "TOK-5", payableAmount: 10, status: "confirmed", source: "self" }
];

describe("HistoryPanel", () => {
  const dates = () => document.querySelectorAll("input[type=date]");
  const setRange = (from, to) => {
    fireEvent.change(dates()[0], { target: { value: from } });
    fireEvent.change(dates()[1], { target: { value: to } });
  };

  it("asks for a date range before showing anything", () => {
    wrap(<HistoryPanel title="My orders" orders={orders} />);
    expect(screen.getByText("My orders")).toBeTruthy();
    expect(screen.getByText("Please select both 'From' and 'To' dates to view your order history.")).toBeTruthy();
    expect(screen.getByText("Total: Rs. 0.00")).toBeTruthy();
    expect(screen.getByText("0 records in range")).toBeTruthy();
  });

  it("lists only orders in the range and totals non-cancelled amounts", () => {
    wrap(<HistoryPanel title="My orders" orders={orders} />);
    setRange("2027-01-04", "2027-01-07");
    expect(screen.getByText("TOK-1")).toBeTruthy();
    expect(screen.queryByText("TOK-5")).toBeNull();
    expect(screen.getByText("4 records in range")).toBeTruthy();
    expect(screen.getByText("Total: Rs. 200.00")).toBeTruthy(); // 100 + 40 + 60, cancelled 25 excluded
    expect(screen.getByText("Offline Cost").nextSibling.textContent).toBe("Rs. 100.00");
    expect(screen.getByText("Online Cost").nextSibling.textContent).toBe("Rs. 100.00");
  });

  it("shows the meal breakdown with a cancelled count", () => {
    wrap(<HistoryPanel title="T" orders={orders} />);
    setRange("2027-01-04", "2027-01-07");
    expect(screen.getByText("L:").parentElement.textContent).toContain("3"); // 2 + 1 lunch
    expect(screen.getByText("B:").parentElement.textContent).toContain("1");
    expect(screen.getByText("Cancelled:").parentElement.textContent).toContain("1");
    expect(screen.queryByText("S:")).toBeNull();
  });

  it("filters offline and online orders from the cost cards", () => {
    wrap(<HistoryPanel title="T" orders={orders} />);
    setRange("2027-01-04", "2027-01-07");
    fireEvent.click(screen.getByText("Offline Cost").closest("article"));
    expect(screen.queryByText("TOK-1")).toBeNull();
    expect(screen.getByText("TOK-2")).toBeTruthy();
    expect(screen.getByText("TOK-4")).toBeTruthy();
    fireEvent.click(screen.getByText("Online Cost").closest("article"));
    expect(screen.getByText("TOK-1")).toBeTruthy();
    expect(screen.queryByText("TOK-2")).toBeNull();
    fireEvent.click(screen.getByText("Total Cost").closest("article"));
    expect(screen.getByText("TOK-2")).toBeTruthy();
  });

  it("describes each order's origin, status and payment", () => {
    wrap(<HistoryPanel title="T" orders={orders} />);
    setRange("2027-01-04", "2027-01-07");
    const offline = screen.getByText("TOK-2").closest("tr");
    expect(within(offline).getByText("Offline (HR)")).toBeTruthy();
    expect(within(offline).getByText("Offline entry")).toBeTruthy();
    expect(within(offline).getByText("Pending (Excel)")).toBeTruthy();
    expect(within(offline).getByText("Placed: N/A")).toBeTruthy();
    const online = screen.getByText("TOK-1").closest("tr");
    expect(within(online).getByText("Online")).toBeTruthy();
    expect(within(online).getByText("Self")).toBeTruthy();
    expect(within(online).getByText("paid")).toBeTruthy();
    expect(within(online).getByText("x2")).toBeTruthy();
    expect(within(screen.getByText("TOK-4").closest("tr")).getByText("Not Taken")).toBeTruthy();
    expect(within(screen.getByText("TOK-4").closest("tr")).getByText("-")).toBeTruthy();
  });

  it("keeps the date range valid when one end is moved past the other", () => {
    wrap(<HistoryPanel title="T" orders={orders} />);
    setRange("2027-01-06", "2027-01-07");
    fireEvent.change(dates()[0], { target: { value: "2027-01-09" } }); // start after end pushes end forward
    expect(dates()[1].value).toBe("2027-01-09");
    fireEvent.change(dates()[1], { target: { value: "2027-01-01" } }); // end before start snaps to start
    expect(dates()[1].value).toBe("2027-01-09");
  });

  it("reports no matches for an empty range and clears everything", () => {
    wrap(<HistoryPanel title="T" orders={orders} />);
    setRange("2028-01-01", "2028-01-02");
    expect(screen.getByText("No orders match the selected filters.")).toBeTruthy();
    fireEvent.click(screen.getByText("Clear"));
    expect(dates()[0].value).toBe("");
    expect(screen.getByText("Please select both 'From' and 'To' dates to view your order history.")).toBeTruthy();
  });

  it("can hide the expense summary", () => {
    wrap(<HistoryPanel title="T" orders={orders} showExpense={false} />);
    expect(screen.queryByText(/Total: Rs\./)).toBeNull();
  });
});

describe("RecurringOrdersPanel", () => {
  const recurring = [
    { date: "2027-01-06", mealType: "lunch", mealLabel: "Lunch", createdAt: "2027-01-01T10:00:10Z" },
    { date: "2027-01-04", mealType: "lunch", mealLabel: "Lunch", createdAt: "2027-01-01T10:00:50Z" },
    { date: "2027-02-02", mealType: "snacks", mealLabel: "Snacks", createdAt: "2027-01-20T09:00:00Z" }
  ];

  it("shows an empty state", () => {
    render(<RecurringOrdersPanel title="Recurring" orders={[]} />);
    expect(screen.getByText("No recurring orders found.")).toBeTruthy();
  });

  it("groups orders placed together into one plan with its date range, newest first", () => {
    render(<RecurringOrdersPanel title="Recurring" orders={recurring} />);
    const rows = document.querySelectorAll("tbody tr");
    expect(rows.length).toBe(2);
    expect(within(rows[0]).getAllByText("2027-02-02")).toHaveLength(2); // newest plan first, one day: from = to
    const lunch = rows[1];
    expect(within(lunch).getByText("2027-01-04")).toBeTruthy();
    expect(within(lunch).getByText("2027-01-06")).toBeTruthy();
  });

  it("filters by month and clears the filter", () => {
    render(<RecurringOrdersPanel title="Recurring" orders={recurring} />);
    fireEvent.change(document.querySelector("input[type=month]"), { target: { value: "2027-02" } });
    expect(document.querySelectorAll("tbody tr").length).toBe(1);
    fireEvent.change(document.querySelector("input[type=month]"), { target: { value: "2030-01" } });
    expect(screen.getByText("No recurring orders found.")).toBeTruthy();
    fireEvent.click(screen.getByText("Clear"));
    expect(document.querySelectorAll("tbody tr").length).toBe(2);
  });
});

describe("VisitorPayments", () => {
  it("shows an empty state when there are no payments", () => {
    render(<VisitorPayments orders={[{ id: 1, status: "cancelled" }]} />);
    expect(screen.getByText("No payment records found.")).toBeTruthy();
  });

  it("lists non-cancelled payments with method, amount and reference", () => {
    render(<VisitorPayments orders={[
      { id: 1, date: "2027-01-04", tokenNumber: "TOK-1", mealLabel: "Lunch", paidAmount: 80, paymentMethod: "upi_qr", status: "served", paymentReference: "UPI123" },
      { id: 2, date: "2027-01-05", tokenNumber: "TOK-2", mealLabel: "Snacks", payableAmount: 30, status: "not_taken" },
      { id: 3, status: "cancelled", tokenNumber: "TOK-3" }
    ]} />);
    const first = screen.getByText("TOK-1").closest("tr");
    expect(within(first).getByText("Rs. 80.00")).toBeTruthy();
    expect(within(first).getByText("UPI / QR")).toBeTruthy();
    expect(within(first).getByText("UPI123")).toBeTruthy();
    const second = screen.getByText("TOK-2").closest("tr");
    expect(within(second).getByText("Rs. 30.00")).toBeTruthy();
    expect(within(second).getByText("Spot Payment")).toBeTruthy();
    expect(within(second).getByText("Not Taken")).toBeTruthy();
    expect(within(second).getByText("VERIFIED")).toBeTruthy();
    expect(screen.queryByText("TOK-3")).toBeNull();
  });
});

describe("BulkOrderPanel", () => {
  it("creates a bulk order from the form and notifies the parent", async () => {
    api.placeBulkOrder.mockResolvedValue({ tokenNumber: "TOK-B1" });
    const onCreated = vi.fn().mockResolvedValue();
    wrap(<BulkOrderPanel onCreated={onCreated} />);
    fireEvent.change(screen.getByLabelText("Booking Date"), { target: { value: "2027-03-01" } });
    fireEvent.change(screen.getByLabelText("Meal Type"), { target: { value: "snacks" } });
    fireEvent.change(screen.getByLabelText("Quantity"), { target: { value: "20" } });
    fireEvent.change(screen.getByLabelText("Purpose"), { target: { value: "Audit visit" } });
    fireEvent.click(screen.getByText("Create Bulk Booking"));
    expect(await screen.findByText("Bulk hospitality order created! Token: TOK-B1")).toBeTruthy();
    expect(api.placeBulkOrder).toHaveBeenCalledWith({ date: "2027-03-01", mealType: "snacks", quantity: 20, note: "Audit visit" });
    expect(onCreated).toHaveBeenCalled();
  });

  it("starts with sensible defaults, requires 11 or more meals and works without a callback", async () => {
    api.placeBulkOrder.mockResolvedValue({ tokenNumber: "TOK-B2" });
    wrap(<BulkOrderPanel />);
    expect(screen.getByLabelText("Quantity").value).toBe("12");
    expect(screen.getByLabelText("Quantity").getAttribute("min")).toBe("11");
    expect(screen.getByLabelText("Purpose").value).toBe("Guest hospitality booking");
    fireEvent.change(screen.getByLabelText("Booking Date"), { target: { value: "2027-03-01" } });
    fireEvent.click(screen.getByText("Create Bulk Booking"));
    expect(await screen.findByText(/TOK-B2/)).toBeTruthy();
  });

  it("shows the server error and does not call the parent", async () => {
    api.placeBulkOrder.mockRejectedValue(new Error("Quantity too small"));
    const onCreated = vi.fn();
    wrap(<BulkOrderPanel onCreated={onCreated} />);
    fireEvent.change(screen.getByLabelText("Booking Date"), { target: { value: "2027-03-01" } });
    fireEvent.click(screen.getByText("Create Bulk Booking"));
    expect(await screen.findByText("Quantity too small")).toBeTruthy();
    expect(onCreated).not.toHaveBeenCalled();
  });
});
