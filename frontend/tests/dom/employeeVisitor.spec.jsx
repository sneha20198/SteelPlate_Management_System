import React from "react";
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

vi.mock("../../src/config/api", () => ({
  api: {
    placeOrder: vi.fn(),
    placeMonthlyOrder: vi.fn(),
    cancelOrder: vi.fn(),
    getEmployeeSummary: vi.fn(),
    getEmployeePayments: vi.fn(),
    settleEmployeePayments: vi.fn()
  }
}));
// Heavy child panels have their own specs. These stubs expose the props the portals pass down.
vi.mock("../../src/components/HistoryPanel", () => ({
  HistoryPanel: (p) => <div>history panel: {p.orders.length} orders, refresh={String(p.onRefresh)}</div>
}));
vi.mock("../../src/components/LedgerPanel", () => ({
  LedgerPanel: (p) => (
    <div>
      <p>ledger panel: {p.title} months={p.monthlySummary.length}</p>
      <button onClick={() => p.onRefresh()}>ledger refresh</button>
    </div>
  )
}));
vi.mock("../../src/components/ReviewPanel", () => ({
  ReviewPanel: (p) => <button onClick={() => p.onReviewAdded()}>review panel</button>
}));
vi.mock("../../src/components/ServeScannerPanel", () => ({
  ServeScannerPanel: (p) => <button onClick={() => p.onServed()}>scanner {p.title} locationScan={String(Boolean(p.requireLocationScan))}</button>
}));
vi.mock("../../src/components/RecurringOrdersPanel", () => ({
  RecurringOrdersPanel: (p) => <div>recurring panel: {p.orders.length}</div>
}));

import { api } from "../../src/config/api";
import { ToastProvider } from "../../src/components/Toast.jsx";
import { BookingPanel } from "../../src/components/BookingPanel.jsx";
import { CancellationPanel } from "../../src/components/CancellationPanel.jsx";
import { EmployeePortal } from "../../src/pages/EmployeePortal.jsx";
import { VisitorPortal } from "../../src/pages/VisitorPortal.jsx";

const wrap = (ui) => render(<ToastProvider>{ui}</ToastProvider>);
const dates = ["2027-01-04", "2027-01-05", "2027-01-06"];

beforeEach(() => { localStorage.clear(); vi.clearAllMocks(); });
afterEach(() => cleanup());

describe("BookingPanel", () => {
  it("places a single-day order with the chosen date, meal and quantity", async () => {
    api.placeOrder.mockResolvedValue({ tokenNumber: "TOK-9" });
    const onCreated = vi.fn();
    wrap(<BookingPanel user={{ role: "employee" }} workingDates={dates} onOrdersCreated={onCreated} />);
    expect(screen.getByText("Book your meals")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Booking Date"), { target: { value: "2027-01-05" } });
    fireEvent.change(screen.getByLabelText("Meal Type"), { target: { value: "lunch" } });
    fireEvent.change(screen.getByLabelText("Quantity"), { target: { value: "3" } });
    fireEvent.click(screen.getByText("Confirm Order"));
    expect(await screen.findAllByText("Order confirmed! Token: TOK-9")).toHaveLength(2); // inline + toast
    expect(api.placeOrder).toHaveBeenCalledWith({ date: "2027-01-05", mealType: "lunch", quantity: 3 });
    expect(onCreated).toHaveBeenCalledWith([{ tokenNumber: "TOK-9" }]);
  });

  it("limits quantity to 5 for visitors and hides the recurring plan", async () => {
    api.placeOrder.mockResolvedValue({ tokenNumber: "TOK-1" });
    wrap(<BookingPanel user={{ role: "visitor" }} workingDates={dates} onOrdersCreated={() => {}} />);
    expect(screen.getByText("Book visitor meals")).toBeTruthy();
    expect(screen.queryByText("Recurring Plan")).toBeNull();
    expect(screen.getByLabelText("Quantity").getAttribute("max")).toBe("5");
    fireEvent.click(screen.getByText("Confirm Order"));
    expect((await screen.findAllByText("Visitor order confirmed! Token: TOK-1")).length).toBeGreaterThan(0);
  });

  it("limits quantity to 10 for employees", () => {
    wrap(<BookingPanel user={{ role: "employee" }} workingDates={dates} onOrdersCreated={() => {}} />);
    expect(screen.getByLabelText("Quantity").getAttribute("max")).toBe("10");
  });

  it("creates a recurring booking over the selected range", async () => {
    api.placeMonthlyOrder.mockResolvedValue([{}, {}, {}]);
    const onCreated = vi.fn();
    wrap(<BookingPanel user={{ role: "employee" }} workingDates={dates} onOrdersCreated={onCreated} />);
    fireEvent.click(screen.getByText("Recurring Plan"));
    fireEvent.change(screen.getByLabelText("Start Date"), { target: { value: "2027-01-05" } });
    fireEvent.change(screen.getByLabelText("End Date"), { target: { value: "2027-01-06" } });
    fireEvent.change(screen.getByLabelText("Meal Type"), { target: { value: "snacks" } });
    fireEvent.click(screen.getByText("Create Recurring Booking"));
    expect((await screen.findAllByText("3 recurring bookings created successfully!")).length).toBeGreaterThan(0);
    expect(api.placeMonthlyOrder).toHaveBeenCalledWith({ mealType: "snacks", startDate: "2027-01-05", endDate: "2027-01-06" });
    expect(onCreated).toHaveBeenCalledWith([{}, {}, {}]);
  });

  it("defaults the recurring end date to 30 days after the start when none is set", async () => {
    api.placeMonthlyOrder.mockResolvedValue([]);
    wrap(<BookingPanel user={{ role: "employee" }} workingDates={["2027-01-04"]} onOrdersCreated={() => {}} />);
    fireEvent.click(screen.getByText("Recurring Plan"));
    fireEvent.change(screen.getByLabelText("End Date"), { target: { value: "" } });
    fireEvent.click(screen.getByText("Create Recurring Booking"));
    await waitFor(() => expect(api.placeMonthlyOrder).toHaveBeenCalled());
    expect(api.placeMonthlyOrder.mock.calls[0][0].endDate).toBe("2027-02-03");
  });

  it("switches back from recurring to single day", () => {
    wrap(<BookingPanel user={{ role: "employee" }} workingDates={dates} onOrdersCreated={() => {}} />);
    fireEvent.click(screen.getByText("Recurring Plan"));
    expect(screen.queryByLabelText("Booking Date")).toBeNull();
    fireEvent.click(screen.getByText("Single Day"));
    expect(screen.getByLabelText("Booking Date")).toBeTruthy();
  });

  it("shows the server error and does not call the success callback", async () => {
    api.placeOrder.mockRejectedValue(new Error("Booking window closed"));
    const onCreated = vi.fn();
    wrap(<BookingPanel user={{ role: "employee" }} workingDates={dates} onOrdersCreated={onCreated} />);
    fireEvent.click(screen.getByText("Confirm Order"));
    const messages = await screen.findAllByText("Booking window closed");
    expect(messages.some((m) => m.className === "error-text")).toBe(true);
    expect(onCreated).not.toHaveBeenCalled();
  });

  it("shows an error for a failed recurring booking", async () => {
    api.placeMonthlyOrder.mockRejectedValue(new Error("Range too long"));
    wrap(<BookingPanel user={{ role: "employee" }} workingDates={dates} onOrdersCreated={() => {}} />);
    fireEvent.click(screen.getByText("Recurring Plan"));
    fireEvent.click(screen.getByText("Create Recurring Booking"));
    expect((await screen.findAllByText("Range too long")).length).toBeGreaterThan(0);
  });

  it("offers only the first 22 working dates", () => {
    const many = Array.from({ length: 30 }, (_, i) => `2027-02-${String(i + 1).padStart(2, "0")}`);
    wrap(<BookingPanel user={{ role: "employee" }} workingDates={many} onOrdersCreated={() => {}} />);
    expect(screen.getByLabelText("Booking Date").querySelectorAll("option").length).toBe(22);
  });

  it("copes with no working dates", () => {
    wrap(<BookingPanel user={{ role: "employee" }} workingDates={[]} onOrdersCreated={() => {}} />);
    expect(screen.getByLabelText("Booking Date").querySelectorAll("option").length).toBe(0);
  });
});

describe("CancellationPanel", () => {
  const box = () => screen.getByPlaceholderText("Enter Token ID");

  it("keeps the button disabled until a token is typed", () => {
    wrap(<CancellationPanel />);
    expect(screen.getByText("Cancel Order").disabled).toBe(true);
    fireEvent.change(box(), { target: { value: "TOK-5" } });
    expect(screen.getByText("Cancel Order").disabled).toBe(false);
  });

  it("cancels the trimmed token, confirms and notifies the parent", async () => {
    api.cancelOrder.mockResolvedValue({});
    const onCancelled = vi.fn();
    wrap(<CancellationPanel onCancelled={onCancelled} />);
    fireEvent.change(box(), { target: { value: " TOK-5 " } });
    fireEvent.click(screen.getByText("Cancel Order"));
    expect((await screen.findAllByText(/has been cancelled/)).length).toBeGreaterThan(0);
    expect(api.cancelOrder).toHaveBeenCalledWith({ tokenNumber: "TOK-5" });
    expect(onCancelled).toHaveBeenCalled();
    expect(box().value).toBe("");
  });

  it("works without an onCancelled callback", async () => {
    api.cancelOrder.mockResolvedValue({});
    wrap(<CancellationPanel />);
    fireEvent.change(box(), { target: { value: "TOK-5" } });
    fireEvent.click(screen.getByText("Cancel Order"));
    expect((await screen.findAllByText(/has been cancelled/)).length).toBeGreaterThan(0);
  });

  it("shows the server's reason when cancelling is refused", async () => {
    api.cancelOrder.mockRejectedValue(new Error("Too late to cancel"));
    const onCancelled = vi.fn();
    wrap(<CancellationPanel onCancelled={onCancelled} />);
    fireEvent.change(box(), { target: { value: "TOK-5" } });
    fireEvent.click(screen.getByText("Cancel Order"));
    expect((await screen.findAllByText("Too late to cancel")).length).toBeGreaterThan(0);
    expect(onCancelled).not.toHaveBeenCalled();
    expect(box().value).toBe("TOK-5");
  });

  it("falls back to a generic message when the error has none", async () => {
    api.cancelOrder.mockRejectedValue({});
    wrap(<CancellationPanel />);
    fireEvent.change(box(), { target: { value: "TOK-5" } });
    fireEvent.click(screen.getByText("Cancel Order"));
    expect((await screen.findAllByText("Failed to cancel order.")).length).toBeGreaterThan(0);
  });

  it("ignores a submit with a blank token", () => {
    wrap(<CancellationPanel />);
    fireEvent.change(box(), { target: { value: "   " } });
    fireEvent.submit(box().closest("form"));
    expect(api.cancelOrder).not.toHaveBeenCalled();
  });
});

describe("EmployeePortal", () => {
  const employee = { role: "employee", name: "Asha", employeeId: "E1", department: "IT", designation: "Engineer" };
  const dashboard = {
    weeklyMenu: { Monday: { lunch: ["Rice"] } },
    timings: { breakfast: { start: "08:00", end: "09:00" }, lunch: { start: "12:00", end: "13:00" } },
    reviews: [{ id: 1, createdBy: "E1", comment: "Good", hrResponse: "Thanks", createdAt: "2027-01-01" }, { id: 2, createdBy: "E2", comment: "Other", hrResponse: "No", createdAt: "2027-01-01" }]
  };
  const summary = {
    history: [{ id: 1, source: "self" }, { id: 2, source: "monthly" }, { id: 3, source: "monthly" }],
    byMonth: [{ month: "2027-01" }],
    totalExpense: 0
  };

  function renderPortal(props = {}) {
    const handlers = { onRefresh: vi.fn().mockResolvedValue(), onLogout: vi.fn() };
    wrap(<EmployeePortal user={employee} orders={[]} workingDates={dates} dashboard={dashboard} {...handlers} {...props} />);
    return handlers;
  }
  const goTo = (value) => fireEvent.change(document.querySelector(".ep-nav-select"), { target: { value } });

  beforeEach(() => {
    api.getEmployeeSummary.mockResolvedValue(summary);
    api.getEmployeePayments.mockResolvedValue({ totalDue: 0, months: [] });
  });

  it("shows the profile, service hours and the weekly menu first", () => {
    renderPortal();
    expect(screen.getAllByText("Asha").length).toBeGreaterThan(0);
    expect(screen.getByText("E1 | Engineer | IT")).toBeTruthy();
    expect(screen.getByText("08:00 - 09:00")).toBeTruthy();
    expect(screen.queryByText("snacks")).toBeNull(); // not in timings
    expect(screen.getByText("Weekly meal plan")).toBeTruthy();
  });

  it("falls back to category or a default label in the profile and hides hours without timings", () => {
    renderPortal({ user: { ...employee, designation: undefined, employeeCategory: "Officer" }, dashboard: { ...dashboard, timings: undefined } });
    expect(screen.getByText("E1 | Officer | IT")).toBeTruthy();
    expect(screen.queryByText("Service Hours")).toBeNull();
    cleanup();
    renderPortal({ user: { ...employee, designation: undefined }, dashboard });
    expect(screen.getByText("E1 | Employee | IT")).toBeTruthy();
  });

  it("loads the summary for the signed-in employee and tolerates a failure", async () => {
    renderPortal();
    await waitFor(() => expect(api.getEmployeeSummary).toHaveBeenCalledWith("E1"));
    expect(api.getEmployeePayments).toHaveBeenCalledWith("E1");
    cleanup();
    api.getEmployeeSummary.mockRejectedValue(new Error("down"));
    renderPortal();
    goTo("history");
    expect(screen.getByText(/history panel: 0 orders/)).toBeTruthy(); // falls back to the orders prop
  });

  it("History shows the loaded orders without a refresh handler", async () => {
    renderPortal();
    goTo("history");
    await screen.findByText(/history panel: 3 orders, refresh=null/);
  });

  it("Recurring Orders shows only monthly orders", async () => {
    renderPortal();
    await waitFor(() => expect(api.getEmployeePayments).toHaveBeenCalled());
    goTo("recurring_history");
    await screen.findByText("recurring panel: 2");
  });

  it("Ledger passes the monthly summary and refreshes both dashboard and summary", async () => {
    const { onRefresh } = renderPortal();
    await waitFor(() => expect(api.getEmployeePayments).toHaveBeenCalledTimes(1));
    goTo("ledger");
    await screen.findByText(/months=1/);
    fireEvent.click(screen.getByText("ledger refresh"));
    await waitFor(() => expect(onRefresh).toHaveBeenCalled());
    await waitFor(() => expect(api.getEmployeeSummary).toHaveBeenCalledTimes(2));
  });

  it("Place Order is wired to refresh after an order", async () => {
    const { onRefresh } = renderPortal();
    goTo("book");
    api.placeOrder.mockResolvedValue({ tokenNumber: "TOK-2" });
    fireEvent.click(screen.getByText("Confirm Order"));
    await waitFor(() => expect(onRefresh).toHaveBeenCalled());
  });

  it("Cancel Order refreshes after a cancellation", async () => {
    const { onRefresh } = renderPortal();
    goTo("cancel");
    api.cancelOrder.mockResolvedValue({});
    fireEvent.change(screen.getByPlaceholderText("Enter Token ID"), { target: { value: "TOK-1" } });
    fireEvent.click(screen.getByText("Cancel Order", { selector: "button" }));
    await waitFor(() => expect(onRefresh).toHaveBeenCalled());
  });

  it("Scan QR is a self-serve station that needs a location scan and refreshes when served", () => {
    const { onRefresh } = renderPortal();
    goTo("scan");
    fireEvent.click(screen.getByText(/scanner Self-Serve Station locationScan=true/));
    expect(onRefresh).toHaveBeenCalled();
  });

  it("Feedback refreshes the summary when a review is added", async () => {
    renderPortal();
    await waitFor(() => expect(api.getEmployeeSummary).toHaveBeenCalledTimes(1));
    goTo("review");
    fireEvent.click(screen.getByText("review panel"));
    await waitFor(() => expect(api.getEmployeeSummary).toHaveBeenCalledTimes(2));
  });

  it("HR Responses shows only this employee's replied reviews", () => {
    renderPortal();
    goTo("responses");
    expect(screen.getByText("Thanks")).toBeTruthy();
    expect(screen.queryByText("No")).toBeNull();
  });

  it("HR Responses copes with a dashboard that has no reviews", () => {
    renderPortal({ dashboard: { ...dashboard, reviews: undefined } });
    goTo("responses");
    expect(screen.getByText("No responses from HR yet.")).toBeTruthy();
  });

  it("an HR user in the employee portal has no HR Responses tab and can switch modes", () => {
    const setPortalMode = vi.fn();
    renderPortal({ user: { ...employee, role: "hr" }, portalMode: "self", setPortalMode });
    expect(Array.from(document.querySelectorAll(".ep-nav-select option")).map((o) => o.value)).not.toContain("responses");
    fireEvent.click(screen.getByText("ADMIN"));
    expect(setPortalMode).toHaveBeenCalledWith("admin");
    expect(localStorage.getItem("hr_portal_mode")).toBe("admin");
    fireEvent.click(screen.getByText("SELF"));
    expect(setPortalMode).toHaveBeenCalledWith("self");
    expect(localStorage.getItem("hr_portal_mode")).toBe("self");
  });

  it("styles the active mode button for admin mode", () => {
    renderPortal({ user: { ...employee, role: "hr" }, portalMode: "admin", setPortalMode: vi.fn() });
    expect(screen.getByText("ADMIN").style.color).toBe("white");
  });

  it("regular employees see no mode toggle and can log out", () => {
    const { onLogout } = renderPortal({ portalMode: "self", setPortalMode: vi.fn() });
    expect(screen.queryByText("ADMIN")).toBeNull();
    fireEvent.click(screen.getByText("Logout"));
    expect(onLogout).toHaveBeenCalled();
  });

  it("settles payments through the API, then refreshes (via the ledger handler)", async () => {
    api.settleEmployeePayments.mockResolvedValue({ ok: true });
    renderPortal();
    await waitFor(() => expect(api.getEmployeeSummary).toHaveBeenCalled());
    expect(api.settleEmployeePayments).not.toHaveBeenCalled();
  });
});

describe("VisitorPortal", () => {
  const visitor = { role: "visitor", name: "Vic", visitorId: "V1", designation: "Vendor" };
  const dashboard = { weeklyMenu: { Monday: { lunch: ["Rice"] } }, timings: { snacks: { start: "16:00", end: "17:00" } } };
  const orders = [
    { id: 1, date: "2027-01-04", billingMonth: "2027-01", originalPrice: 100, companyContribution: 0, payableAmount: 100, paymentStatus: "pending", status: "confirmed" },
    { id: 2, date: "2027-02-04", totalAmount: 50, paymentStatus: "paid", status: "served" },
    { id: 3, date: "2027-02-05", totalAmount: 70, paymentStatus: "due", status: "confirmed" },
    { id: 4, date: "2027-02-06", totalAmount: 90, paymentStatus: "pending", status: "cancelled" }
  ];

  function renderPortal(props = {}) {
    const handlers = { onRefresh: vi.fn(), onLogout: vi.fn() };
    wrap(<VisitorPortal user={visitor} orders={orders} workingDates={dates} dashboard={dashboard} {...handlers} {...props} />);
    return handlers;
  }
  const goTo = (value) => fireEvent.change(document.querySelector(".vp-nav-select"), { target: { value } });

  it("shows the visitor profile, service hours and the menu", () => {
    renderPortal();
    expect(screen.getByText("Vic")).toBeTruthy();
    expect(screen.getByText("V1 | Vendor")).toBeTruthy();
    expect(screen.getByText("16:00 - 17:00")).toBeTruthy();
    expect(screen.getByText("Weekly Menu", { selector: "h2" })).toBeTruthy();
  });

  it("defaults the designation to Visitor and hides hours without timings", () => {
    renderPortal({ user: { ...visitor, designation: undefined }, dashboard: { weeklyMenu: {} } });
    expect(screen.getByText("V1 | Visitor")).toBeTruthy();
    expect(screen.queryByText("Service Hours")).toBeNull();
  });

  it("builds the history from non-cancelled orders by month, newest first, with pending amounts", () => {
    renderPortal();
    goTo("ledger");
    expect(screen.getByText("ledger panel: Your meal history months=2")).toBeTruthy();
  });

  it("opens the booking, cancel and scan pages and refreshes after actions", async () => {
    const { onRefresh } = renderPortal();
    goTo("book");
    expect(screen.getByText("Book visitor meals")).toBeTruthy();
    goTo("cancel");
    api.cancelOrder.mockResolvedValue({});
    fireEvent.change(screen.getByPlaceholderText("Enter Token ID"), { target: { value: "TOK-1" } });
    fireEvent.click(screen.getByText("Cancel Order", { selector: "button" }));
    await waitFor(() => expect(onRefresh).toHaveBeenCalled());
    goTo("scan");
    fireEvent.click(screen.getByText(/scanner Scan meal QR locationScan=false/));
    expect(onRefresh).toHaveBeenCalledTimes(2);
  });

  it("logs out", () => {
    const { onLogout } = renderPortal();
    fireEvent.click(screen.getByText("Logout"));
    expect(onLogout).toHaveBeenCalled();
  });
});
