import React from "react";
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";

vi.mock("../../src/config/api", () => ({ api: { getPendingPaymentsSummary: vi.fn(), bulkSettlePayments: vi.fn() } }));

import { api } from "../../src/config/api";
import { ToastProvider } from "../../src/components/Toast.jsx";
import { BulkPaymentSettlement } from "../../src/components/BulkPaymentSettlement.jsx";

const pending = [
  { requesterId: "E1", name: "Asha", category: "Officer", department: "IT", designation: "Eng", orderCount: 3, totalPending: 300 },
  { requesterId: "E2", name: "Ravi", category: "Vendor", department: "Ops", designation: "Contractor", orderCount: 1, totalPending: 50.5 },
  { requesterId: "E3", name: "Meena", category: "Officer", department: "HR", designation: "Lead", orderCount: 2, totalPending: 120 }
];

const renderPanel = () => render(<ToastProvider><BulkPaymentSettlement /></ToastProvider>);
const pickMonth = (value = "2027-01") => fireEvent.change(document.querySelector("input[type=month]"), { target: { value } });
const topSettle = () => screen.getByText(/Settle Selected|Processing/);

beforeEach(() => {
  vi.clearAllMocks();
  api.getPendingPaymentsSummary.mockResolvedValue({ pending });
  vi.spyOn(window, "confirm").mockReturnValue(true);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("BulkPaymentSettlement loading", () => {
  it("asks for an audit month first and does not call the API", () => {
    renderPanel();
    expect(screen.getByText("Please select an Audit Month to view pending payments.")).toBeTruthy();
    expect(api.getPendingPaymentsSummary).not.toHaveBeenCalled();
    expect(topSettle().disabled).toBe(true);
  });

  it("loads the month's dues with everyone selected by default", async () => {
    renderPanel();
    pickMonth();
    expect(await screen.findByText("Asha")).toBeTruthy();
    expect(api.getPendingPaymentsSummary).toHaveBeenCalledWith("2027-01");
    expect(screen.getByText("Settle Selected (3)")).toBeTruthy();
    expect(screen.getByText("Employees with Dues").nextSibling.textContent).toBe("3");
    expect(screen.getByText("Selection Rate").nextSibling.textContent).toBe("100%");
    expect(screen.getByText("Total Pending Amount").nextSibling.textContent).toBe("Rs. 470.50");
    expect(screen.getByText("3 meals")).toBeTruthy();
  });

  it("shows a loading row while fetching", async () => {
    let finish;
    api.getPendingPaymentsSummary.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    renderPanel();
    pickMonth();
    expect(await screen.findByText("Fetching pending data...")).toBeTruthy();
    finish({ pending: [] });
    await screen.findByText("No pending payments found for 2027-01 in this category.");
  });

  it("clears the table when the month is cleared again", async () => {
    renderPanel();
    pickMonth();
    await screen.findByText("Asha");
    pickMonth("");
    expect(await screen.findByText("Please select an Audit Month to view pending payments.")).toBeTruthy();
    expect(screen.getByText("Settle Selected (0)")).toBeTruthy();
  });

  it("shows an error toast and leaves nothing to submit when loading fails", async () => {
    api.getPendingPaymentsSummary.mockResolvedValueOnce({ pending }).mockRejectedValueOnce(new Error("Report unavailable"));
    renderPanel();
    pickMonth();
    await screen.findByText("Asha");
    pickMonth("2027-02");
    expect(await screen.findByText("Report unavailable")).toBeTruthy();
    expect(screen.queryByText("Asha")).toBeNull();
    expect(topSettle().disabled).toBe(true);
  });

  it("explains partial settlement when some orders are already paid", async () => {
    api.getPendingPaymentsSummary.mockResolvedValue({ pending, hasSettled: true, settledCount: 7 });
    renderPanel();
    pickMonth();
    expect(await screen.findByText(/Partial Settlement Detected/)).toBeTruthy();
    expect(screen.getByText(/7 orders for this month have already been marked as PAID/)).toBeTruthy();
  });

  it("says everything is settled when nothing is left to pay", async () => {
    api.getPendingPaymentsSummary.mockResolvedValue({ pending: [], hasSettled: true, settledCount: 9 });
    renderPanel();
    pickMonth();
    expect(await screen.findByText("✓ All Payments Settled")).toBeTruthy();
    expect(screen.getByText("9 orders have already been paid and settled for 2027-01.")).toBeTruthy();
    expect(screen.getByText("Selection Rate").nextSibling.textContent).toBe("0%");
  });
});

describe("BulkPaymentSettlement selection and filtering", () => {
  async function loaded() {
    renderPanel();
    pickMonth();
    await screen.findByText("Asha");
  }
  const rowCheckbox = (name) => within(screen.getByText(name).closest("tr")).getByRole("checkbox");
  const headerCheckbox = () => document.querySelector("thead input[type=checkbox]");

  it("builds category tabs from the data and filters by them", async () => {
    await loaded();
    fireEvent.click(screen.getByText("Vendor", { selector: "button" }));
    expect(screen.queryByText("Asha")).toBeNull();
    expect(screen.getByText("Ravi")).toBeTruthy();
    expect(screen.getByText("Vendor Category")).toBeTruthy();
    expect(screen.getByText("Total Pending Amount").nextSibling.textContent).toBe("Rs. 50.50");
    fireEvent.click(screen.getByText("All", { selector: "button" }));
    expect(screen.getByText("Asha")).toBeTruthy();
  });

  it("searches by name or employee ID", async () => {
    await loaded();
    const search = screen.getByPlaceholderText("Search by Emp ID or Name...");
    fireEvent.change(search, { target: { value: "mee" } });
    expect(screen.getByText("Meena")).toBeTruthy();
    expect(screen.queryByText("Asha")).toBeNull();
    fireEvent.change(search, { target: { value: "e2" } });
    expect(screen.getByText("Ravi")).toBeTruthy();
    expect(screen.queryByText("Meena")).toBeNull();
    fireEvent.change(search, { target: { value: "nobody" } });
    expect(screen.getByText("No pending payments found for 2027-01 in this category.")).toBeTruthy();
  });

  it("toggles one employee by checkbox or by clicking the row", async () => {
    await loaded();
    fireEvent.click(rowCheckbox("Asha"));
    expect(screen.getByText("Settle Selected (2)")).toBeTruthy();
    expect(screen.getByText("Selection Rate").nextSibling.textContent).toBe("67%");
    fireEvent.click(screen.getByText("Asha").closest("tr"));
    expect(screen.getByText("Settle Selected (3)")).toBeTruthy();
  });

  it("the header checkbox deselects and reselects everything shown", async () => {
    await loaded();
    expect(headerCheckbox().checked).toBe(true);
    fireEvent.click(headerCheckbox());
    expect(screen.getByText("Settle Selected (0)")).toBeTruthy();
    expect(headerCheckbox().checked).toBe(false);
    fireEvent.click(headerCheckbox());
    expect(screen.getByText("Settle Selected (3)")).toBeTruthy();
  });

  it("the header checkbox affects only the current tab", async () => {
    await loaded();
    fireEvent.click(screen.getByText("Vendor", { selector: "button" }));
    fireEvent.click(headerCheckbox());
    fireEvent.click(screen.getByText("All", { selector: "button" }));
    expect(screen.getByText("Settle Selected (2)")).toBeTruthy();
    expect(rowCheckbox("Ravi").checked).toBe(false);
  });

  it("shows the total of the selected employees", async () => {
    await loaded();
    fireEvent.click(rowCheckbox("Asha"));
    expect(screen.getByText("Selected Total").nextSibling.textContent).toBe("Rs. 170.50");
  });
});

describe("BulkPaymentSettlement settling", () => {
  async function loaded() {
    renderPanel();
    pickMonth();
    await screen.findByText("Asha");
  }

  it("settles the selected employees after confirmation and reloads the list", async () => {
    api.bulkSettlePayments.mockResolvedValue({ message: "Settled 2 employees" });
    api.getPendingPaymentsSummary.mockResolvedValueOnce({ pending }).mockResolvedValueOnce({ pending: [pending[1]], hasSettled: true, settledCount: 5 });
    await loaded();
    fireEvent.click(within(screen.getByText("Asha").closest("tr")).getByRole("checkbox"));
    fireEvent.click(topSettle());
    expect(await screen.findByText("Settled 2 employees")).toBeTruthy();
    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining("settle payments for 2 employees for 2027-01"));
    expect(api.bulkSettlePayments).toHaveBeenCalledWith({ month: "2027-01", requesterIds: ["E2", "E3"] });
    await waitFor(() => expect(screen.queryByText("Meena")).toBeNull());
    expect(screen.getByText("Ravi")).toBeTruthy();
  });

  it("does nothing if the user declines the confirmation", async () => {
    window.confirm.mockReturnValue(false);
    await loaded();
    fireEvent.click(screen.getByText("Mark Selected as Paid"));
    expect(api.bulkSettlePayments).not.toHaveBeenCalled();
  });

  it("shows the server's error when settling fails and unlocks the buttons again", async () => {
    api.bulkSettlePayments.mockRejectedValue(new Error("Settlement rejected"));
    await loaded();
    fireEvent.click(screen.getByText("Mark Selected as Paid"));
    expect(await screen.findByText("Settlement rejected")).toBeTruthy();
    await waitFor(() => expect(screen.getByText("Mark Selected as Paid").disabled).toBe(false));
  });

  it("locks the form while settling and ignores a second click", async () => {
    let finish;
    api.bulkSettlePayments.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    await loaded();
    fireEvent.click(screen.getByText("Mark Selected as Paid"));
    const busy = await screen.findByText("Processing...");
    expect(busy.disabled).toBe(true);
    expect(document.querySelector("input[type=month]").disabled).toBe(true);
    fireEvent.click(screen.getByText("Settling..."));
    expect(api.bulkSettlePayments).toHaveBeenCalledTimes(1);
    finish({ message: "done" });
    await screen.findByText("done");
  });

  it("blocks settling when nothing is selected", async () => {
    await loaded();
    fireEvent.click(document.querySelector("thead input[type=checkbox]"));
    const button = screen.getByText("Mark Selected as Paid");
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(api.bulkSettlePayments).not.toHaveBeenCalled();
  });
});
