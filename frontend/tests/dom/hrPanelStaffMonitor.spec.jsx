import React from "react";
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";

vi.mock("../../src/config/api", () => ({
  api: {
    getHrSummary: vi.fn(),
    placeBulkOrder: vi.fn(),
    exportHrReport: vi.fn(),
    getEmployeeSummary: vi.fn(),
    getStaffOrders: vi.fn(),
    verifyToken: vi.fn()
  }
}));

import { api } from "../../src/config/api";
import { HrPanel } from "../../src/components/HrPanel.jsx";
import { StaffMonitor } from "../../src/components/StaffMonitor.jsx";

beforeEach(() => vi.clearAllMocks());
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const hrSummary = {
  totalCompanyPayable: 1200,
  visitorMeals: 4,
  orderVolume: 30,
  payablesByEmployee: [
    { requesterId: "E1", requesterName: "Asha", department: "IT", orders: 3, amount: 300, paidAmount: 100, pendingAmount: 200 },
    { requesterId: "E2", requesterName: "Ravi", department: "Ops", orders: 1, amount: 50 }
  ],
  payablesByVisitor: [{ requesterId: "V1", requesterName: "Vic", orders: 2, amount: 80, paidAmount: 80, pendingAmount: 0 }]
};

describe("HrPanel", () => {
  it("shows a loading message, then the company figures", async () => {
    api.getHrSummary.mockResolvedValue(hrSummary);
    render(<HrPanel user={{ role: "hr" }} />);
    expect(screen.getByText("Loading HR data...")).toBeTruthy();
    expect(await screen.findByText("Rs. 1200")).toBeTruthy();
    expect(screen.getByText("Visitor Meals").nextSibling.textContent).toBe("4");
    expect(screen.getByText("Order Volume").nextSibling.textContent).toBe("30");
  });

  it("shows the error instead of loading forever when the summary cannot be fetched", async () => {
    api.getHrSummary.mockRejectedValue(new Error("HR service down"));
    render(<HrPanel />);
    const message = await screen.findByText("HR service down");
    expect(message.className).toBe("error-text");
    expect(screen.queryByText("Loading HR data...")).toBeNull();
  });

  it("lists employee payables with paid and pending defaults", async () => {
    api.getHrSummary.mockResolvedValue(hrSummary);
    render(<HrPanel />);
    const asha = (await screen.findByText("Asha")).closest("tr");
    expect(within(asha).getByText("Rs. 100")).toBeTruthy();
    expect(within(asha).getByText("Rs. 200")).toBeTruthy();
    const ravi = screen.getByText("Ravi").closest("tr");
    expect(within(ravi).getAllByText("Rs. 0")).toHaveLength(2);
  });

  it("shows the visitor report only when there are visitors", async () => {
    api.getHrSummary.mockResolvedValue(hrSummary);
    const first = render(<HrPanel />);
    expect(await screen.findByText("Visitor payment & transaction details")).toBeTruthy();
    first.unmount();
    api.getHrSummary.mockResolvedValue({ ...hrSummary, payablesByVisitor: [], payablesByEmployee: undefined });
    render(<HrPanel />);
    await screen.findByText("Rs. 1200");
    expect(screen.queryByText("Visitor payment & transaction details")).toBeNull();
  });

  describe("bulk order", () => {
    async function open() {
      api.getHrSummary.mockResolvedValue(hrSummary);
      render(<HrPanel />);
      await screen.findByText("Rs. 1200");
    }

    it("places an order and reloads the summary", async () => {
      api.placeBulkOrder.mockResolvedValue({ tokenNumber: "TOK-B" });
      await open();
      fireEvent.change(screen.getByLabelText("Booking Date"), { target: { value: "2027-03-01" } });
      fireEvent.change(screen.getByLabelText("Meal Type"), { target: { value: "snacks" } });
      fireEvent.change(screen.getByLabelText("Quantity"), { target: { value: "15" } });
      fireEvent.change(screen.getByLabelText("Purpose"), { target: { value: "Audit" } });
      fireEvent.click(screen.getByText("Create Bulk Order"));
      expect(await screen.findByText("Bulk order created. Token: TOK-B")).toBeTruthy();
      expect(api.placeBulkOrder).toHaveBeenCalledWith({ date: "2027-03-01", mealType: "snacks", quantity: 15, note: "Audit" });
      await waitFor(() => expect(api.getHrSummary).toHaveBeenCalledTimes(2));
    });

    it("shows the error from a rejected order", async () => {
      api.placeBulkOrder.mockRejectedValue(new Error("Past date"));
      await open();
      fireEvent.change(screen.getByLabelText("Booking Date"), { target: { value: "2020-01-01" } });
      fireEvent.click(screen.getByText("Create Bulk Order"));
      expect(await screen.findByText("Past date")).toBeTruthy();
      expect(api.getHrSummary).toHaveBeenCalledTimes(1);
    });
  });

  describe("employee search", () => {
    async function open() {
      api.getHrSummary.mockResolvedValue(hrSummary);
      render(<HrPanel />);
      await screen.findByText("Rs. 1200");
    }
    const search = (id) => {
      fireEvent.change(screen.getByPlaceholderText("Enter employee ID like TSC1001"), { target: { value: id } });
      fireEvent.click(screen.getByText("Search"));
    };

    it("upper-cases and trims the ID and shows the employee's history", async () => {
      api.getEmployeeSummary.mockResolvedValue({
        totalExpense: 150,
        byDay: { "2027-01-04": {}, "2027-01-05": {} },
        history: [
          { id: 1, date: "2027-01-04", mealLabel: "Lunch", quantity: 2, tokenNumber: "TOK-1", status: "served", totalAmount: 100, createdAt: "2027-01-04T08:30:00Z" },
          { id: 2, date: "2027-01-05", mealLabel: "Snacks", quantity: 1, tokenNumber: "TOK-2", status: "confirmed", totalAmount: 50 }
        ]
      });
      await open();
      search("tsc1001 ");
      expect(await screen.findByText("TOK-1")).toBeTruthy();
      expect(api.getEmployeeSummary).toHaveBeenCalledWith("TSC1001");
      expect(screen.getByText("Total Expense").nextSibling.textContent).toBe("Rs. 150");
      expect(screen.getByText("Booked Days").nextSibling.textContent).toBe("2");
      expect(within(screen.getByText("TOK-2").closest("tr")).getByText("N/A")).toBeTruthy();
    });

    it("tells the user when the employee has no history", async () => {
      api.getEmployeeSummary.mockResolvedValue({ totalExpense: 0, byDay: {}, history: [] });
      await open();
      search("TSC9");
      expect(await screen.findByText("No meal history found for this employee ID.")).toBeTruthy();
    });

    it("shows the error and drops the previous result when the search fails", async () => {
      api.getEmployeeSummary
        .mockResolvedValueOnce({ totalExpense: 10, byDay: {}, history: [{ id: 1, tokenNumber: "TOK-X", date: "d" }] })
        .mockRejectedValueOnce(new Error("Employee not found"));
      await open();
      search("TSC1");
      await screen.findByText("TOK-X");
      search("TSC2");
      expect(await screen.findByText("Employee not found")).toBeTruthy();
      expect(screen.queryByText("TOK-X")).toBeNull();
    });
  });

  describe("CSV export", () => {
    async function open() {
      api.getHrSummary.mockResolvedValue(hrSummary);
      render(<HrPanel />);
      await screen.findByText("Rs. 1200");
    }

    it("downloads the report as a CSV file", async () => {
      api.exportHrReport.mockResolvedValue("a,b\n1,2");
      URL.createObjectURL = vi.fn().mockReturnValue("blob:csv");
      URL.revokeObjectURL = vi.fn();
      const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
      await open();
      fireEvent.click(screen.getByText("Export CSV Report"));
      expect(await screen.findByText("HR report exported successfully.")).toBeTruthy();
      expect(click).toHaveBeenCalled();
      expect(URL.createObjectURL.mock.calls[0][0].type).toBe("text/csv;charset=utf-8;");
      expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:csv");
    });

    it("shows the error when the export fails", async () => {
      api.exportHrReport.mockRejectedValue(new Error("Export failed."));
      await open();
      fireEvent.click(screen.getByText("Export CSV Report"));
      expect(await screen.findByText("Export failed.")).toBeTruthy();
    });
  });
});

describe("StaffMonitor", () => {
  const staffData = {
    activeOrders: [
      { _id: "1", tokenNumber: "TOK-1", requesterName: "Asha", mealLabel: "Lunch", date: "2027-01-04", quantity: 2, status: "confirmed", createdAt: "2027-01-04T08:30:00Z" },
      { id: 2, tokenNumber: "TOK-2", requesterName: "Ravi", mealLabel: "Lunch", date: "2027-01-04", quantity: 1, status: "served", paymentStatus: "pending" },
      { tokenNumber: "TOK-3", requesterName: "Meena", mealLabel: "Snacks", date: "2027-01-04", quantity: 1, status: "not_taken" }
    ],
    futureOrders: [{ _id: "9", tokenNumber: "TOK-F", requesterName: "Zed", mealLabel: "Lunch", date: "2027-02-01", quantity: 1, status: "confirmed", createdAt: "2027-01-04T08:30:00Z" }],
    summary: { todayMealCount: 4, pendingVerification: 1, notTakenCount: 1, futureOrderCount: 1 }
  };

  it("shows the counters, today's queue and future orders", async () => {
    api.getStaffOrders.mockResolvedValue(staffData);
    render(<StaffMonitor />);
    expect(await screen.findByText("TOK-1")).toBeTruthy();
    expect(screen.getByText("Meals today:").querySelector("strong").textContent).toBe("4");
    expect(screen.getByText("Awaiting:").querySelector("strong").textContent).toBe("1");
    expect(screen.getByText("Expired:").querySelector("strong").textContent).toBe("1");
    expect(screen.getByText("Future: 1")).toBeTruthy();
    expect(screen.getByText("TOK-F")).toBeTruthy();
  });

  it("labels statuses for staff and defaults payment to paid", async () => {
    api.getStaffOrders.mockResolvedValue(staffData);
    render(<StaffMonitor />);
    await screen.findByText("TOK-1");
    expect(within(screen.getByText("TOK-1").closest("tr")).getByText("Awaiting")).toBeTruthy();
    expect(within(screen.getByText("TOK-2").closest("tr")).getByText("served")).toBeTruthy();
    expect(within(screen.getByText("TOK-3").closest("tr")).getByText("Expired")).toBeTruthy();
    expect(within(screen.getByText("TOK-1").closest("tr")).getByText("paid")).toBeTruthy();
    expect(within(screen.getByText("TOK-2").closest("tr")).getByText("pending")).toBeTruthy();
    expect(within(screen.getByText("TOK-2").closest("tr")).getByText("N/A")).toBeTruthy();
  });

  it("shows zero expired meals when the count is missing", async () => {
    api.getStaffOrders.mockResolvedValue({ ...staffData, summary: { todayMealCount: 1, pendingVerification: 0, futureOrderCount: 0 } });
    render(<StaffMonitor />);
    await screen.findByText("TOK-1");
    expect(screen.getByText("Expired:").querySelector("strong").textContent).toBe("0");
  });

  it("shows the error instead of an unhandled failure when loading fails", async () => {
    api.getStaffOrders.mockRejectedValue(new Error("Orders unavailable"));
    render(<StaffMonitor />);
    expect(await screen.findByText("Orders unavailable")).toBeTruthy();
  });

  it("verifies a token, confirms it, clears the box and reloads", async () => {
    api.getStaffOrders.mockResolvedValue(staffData);
    api.verifyToken.mockResolvedValue({ tokenNumber: "TOK-1" });
    render(<StaffMonitor />);
    await screen.findByText("TOK-1");
    fireEvent.change(screen.getByPlaceholderText("Enter token number"), { target: { value: "TOK-1" } });
    fireEvent.click(screen.getByText("Verify Token"));
    expect(await screen.findByText("Token TOK-1 verified and marked as served.")).toBeTruthy();
    expect(api.verifyToken).toHaveBeenCalledWith({ tokenNumber: "TOK-1" });
    expect(screen.getByPlaceholderText("Enter token number").value).toBe("");
    await waitFor(() => expect(api.getStaffOrders).toHaveBeenCalledTimes(2));
  });

  it("shows the server's error when verification fails and keeps the token", async () => {
    api.getStaffOrders.mockResolvedValue(staffData);
    api.verifyToken.mockRejectedValue(new Error("Token expired"));
    render(<StaffMonitor />);
    await screen.findByText("TOK-1");
    fireEvent.change(screen.getByPlaceholderText("Enter token number"), { target: { value: "TOK-3" } });
    fireEvent.click(screen.getByText("Verify Token"));
    expect(await screen.findByText("Token expired")).toBeTruthy();
    expect(screen.getByPlaceholderText("Enter token number").value).toBe("TOK-3");
  });

  it("prefills the token from its prop and follows changes to it", async () => {
    api.getStaffOrders.mockResolvedValue(staffData);
    const { rerender } = render(<StaffMonitor initialToken="TOK-9" />);
    expect(screen.getByPlaceholderText("Enter token number").value).toBe("TOK-9");
    rerender(<StaffMonitor initialToken="TOK-10" />);
    expect(screen.getByPlaceholderText("Enter token number").value).toBe("TOK-10");
    rerender(<StaffMonitor initialToken="" />);
    expect(screen.getByPlaceholderText("Enter token number").value).toBe("");
    await screen.findByText("TOK-1");
  });
});
