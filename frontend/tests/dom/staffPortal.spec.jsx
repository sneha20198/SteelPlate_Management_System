import React from "react";
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";

vi.mock("../../src/config/api", () => ({
  api: { getStaffOrders: vi.fn(), verifyToken: vi.fn(), updateWeeklyMenu: vi.fn(), updateMealConfig: vi.fn() }
}));

import { api } from "../../src/config/api";
import { ToastProvider } from "../../src/components/Toast.jsx";
import { StaffPortal } from "../../src/pages/StaffPortal.jsx";

const dashboard = {
  weeklyMenu: { Monday: { lunch: ["Rice", "Dal"] }, Tuesday: { lunch: ["Roti"] } },
  mealConfig: {
    lunch: { label: "Lunch", startHour: 12, endHour: 14, cutoffMinutes: 30 },
    snacks: { label: "Snacks", startHour: 16, endHour: 17, cutoffMinutes: 15 }
  }
};

const staffData = {
  activeOrders: [
    { _id: "1", tokenNumber: "TOK-1", requesterName: "Asha", mealLabel: "Lunch", requesterCategory: "Officer", status: "confirmed", quantity: 2 },
    { tokenNumber: "TOK-2", requesterName: "Ravi", mealType: "lunch", status: "served", quantity: 1 }
  ],
  futureOrders: [{ _id: "3", tokenNumber: "TOK-3", requesterName: "Meena", mealLabel: "Snacks", requesterCategory: "Vendor", status: "confirmed", quantity: 1 }],
  summary: {
    todayMealCount: 3, breakfastCount: 0, lunchCount: 3, snacksCount: 0,
    confirmedCount: 1, servedCount: 1, cancelledCount: 0, notTakenCount: 0,
    officer: { total: 2, bf: 0, ln: 2, sn: 0 }
  }
};

function renderPortal(props = {}) {
  const onRefresh = vi.fn();
  const onLogout = vi.fn();
  render(
    <ToastProvider>
      <StaffPortal user={{ name: "Chef" }} dashboard={dashboard} onRefresh={onRefresh} onLogout={onLogout} {...props} />
    </ToastProvider>
  );
  return { onRefresh, onLogout };
}

beforeEach(() => {
  sessionStorage.clear();
  vi.clearAllMocks();
  api.getStaffOrders.mockResolvedValue(staffData);
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("StaffPortal shell and navigation", () => {
  it("shows the user, opens on the overview and logs out", () => {
    const { onLogout } = renderPortal();
    expect(screen.getByText("Chef")).toBeTruthy();
    expect(screen.getByText("Quick access console")).toBeTruthy();
    fireEvent.click(screen.getByText("Logout"));
    expect(onLogout).toHaveBeenCalledTimes(1);
  });

  it("overview cards navigate and the page is remembered for the session", async () => {
    renderPortal();
    fireEvent.click(screen.getByText("Token Desk", { selector: "strong" }));
    expect(await screen.findByText("Verify and serve")).toBeTruthy();
    expect(sessionStorage.getItem("staffActivePage")).toBe("orders");
  });

  it("restores the remembered page and falls back to the overview for an unknown one", () => {
    sessionStorage.setItem("staffActivePage", "menu");
    const first = render(
      <ToastProvider><StaffPortal user={{ name: "Chef" }} dashboard={dashboard} onLogout={() => {}} /></ToastProvider>
    );
    expect(screen.getByText("Edit day menu")).toBeTruthy();
    first.unmount();
    sessionStorage.setItem("staffActivePage", "bogus");
    render(<ToastProvider><StaffPortal user={{ name: "Chef" }} dashboard={dashboard} onLogout={() => {}} /></ToastProvider>);
    expect(screen.getByText("Quick access console")).toBeTruthy();
  });

  it("the dropdown switches pages", () => {
    renderPortal();
    fireEvent.change(document.querySelector(".sp-nav-dropdown"), { target: { value: "timings" } });
    expect(screen.getByText("Adjust service window")).toBeTruthy();
  });
});

describe("Token desk", () => {
  async function openDesk() {
    sessionStorage.setItem("staffActivePage", "orders");
    renderPortal();
    await screen.findByText("TOK-1");
  }

  it("groups today's orders by meal and category and shows counts", async () => {
    await openDesk();
    expect(screen.getByText("Today (2)")).toBeTruthy();
    expect(screen.getByText("Future (1)")).toBeTruthy();
    expect(screen.getByText("Officer (1)")).toBeTruthy();
    expect(screen.getByText("Visitor (1)")).toBeTruthy(); // no category defaults to Visitor
    expect(screen.getByText("Officer", { selector: ".sp-stat-label" }).previousSibling.textContent).toBe("2 [0, 2, 0]");
    expect(screen.getByText("Non-Off").previousSibling.textContent).toBe("0 [0, 0, 0]");
  });

  it("switches to the future queue", async () => {
    await openDesk();
    fireEvent.click(screen.getByText("Future (1)"));
    expect(screen.getByText("TOK-3")).toBeTruthy();
    expect(screen.queryByText("TOK-1")).toBeNull();
  });

  it("shows an empty state when there are no orders", async () => {
    api.getStaffOrders.mockResolvedValue({ ...staffData, activeOrders: [], futureOrders: [] });
    sessionStorage.setItem("staffActivePage", "orders");
    renderPortal();
    expect(await screen.findByText("No orders in this view.")).toBeTruthy();
  });

  it("clicking a confirmed order fills the token box but a served one does not", async () => {
    await openDesk();
    fireEvent.click(screen.getByText("TOK-2").closest("button"));
    expect(screen.getByPlaceholderText("Enter Token ID").value).toBe("");
    fireEvent.click(screen.getByText("TOK-1").closest("button"));
    expect(screen.getByPlaceholderText("Enter Token ID").value).toBe("TOK-1");
  });

  it("verifies a token, confirms it and clears the box", async () => {
    api.verifyToken.mockResolvedValue({ tokenNumber: "TOK-1" });
    await openDesk();
    fireEvent.change(screen.getByPlaceholderText("Enter Token ID"), { target: { value: "TOK-1" } });
    fireEvent.click(screen.getByText("Verify"));
    expect(await screen.findByText("Token TOK-1 verified and served.")).toBeTruthy();
    expect(api.verifyToken).toHaveBeenCalledWith({ tokenNumber: "TOK-1" });
    expect(screen.getByPlaceholderText("Enter Token ID").value).toBe("");
    expect(api.getStaffOrders.mock.calls.length).toBeGreaterThan(1);
  });

  it("shows the server error when verification fails", async () => {
    api.verifyToken.mockRejectedValue(new Error("Token already served"));
    await openDesk();
    fireEvent.change(screen.getByPlaceholderText("Enter Token ID"), { target: { value: "TOK-2" } });
    fireEvent.click(screen.getByText("Verify"));
    const message = await screen.findByText("Token already served");
    expect(message.className).toBe("error-text");
    expect(screen.getByPlaceholderText("Enter Token ID").value).toBe("TOK-2");
  });

  it("ignores a blank token", async () => {
    await openDesk();
    fireEvent.change(screen.getByPlaceholderText("Enter Token ID"), { target: { value: "   " } });
    fireEvent.submit(screen.getByPlaceholderText("Enter Token ID").closest("form"));
    expect(api.verifyToken).not.toHaveBeenCalled();
  });

  it("does not submit twice while a verification is in flight", async () => {
    let finish;
    api.verifyToken.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    await openDesk();
    const input = screen.getByPlaceholderText("Enter Token ID");
    fireEvent.change(input, { target: { value: "TOK-1" } });
    const form = input.closest("form");
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(api.verifyToken).toHaveBeenCalledTimes(1);
    expect(screen.getByText("...").disabled).toBe(true);
    await act(async () => { finish({ tokenNumber: "TOK-1" }); });
  });

  it("keeps the last good data when a refresh fails", async () => {
    await openDesk();
    api.getStaffOrders.mockRejectedValue(new Error("offline"));
    api.verifyToken.mockResolvedValue({ tokenNumber: "TOK-1" });
    fireEvent.change(screen.getByPlaceholderText("Enter Token ID"), { target: { value: "TOK-1" } });
    fireEvent.click(screen.getByText("Verify"));
    await screen.findByText("Token TOK-1 verified and served.");
    expect(screen.getByText("TOK-1")).toBeTruthy();
  });

  it("polls every five seconds and stops after leaving the page", async () => {
    vi.useFakeTimers();
    sessionStorage.setItem("staffActivePage", "orders");
    const { unmount } = render(<ToastProvider><StaffPortal user={{ name: "C" }} dashboard={dashboard} onLogout={() => {}} /></ToastProvider>);
    await act(async () => { await Promise.resolve(); });
    const before = api.getStaffOrders.mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(api.getStaffOrders.mock.calls.length).toBe(before + 1);
    unmount();
    await act(async () => { await vi.advanceTimersByTimeAsync(10000); });
    expect(api.getStaffOrders.mock.calls.length).toBe(before + 1);
  });
});

describe("Menu editor", () => {
  beforeEach(() => sessionStorage.setItem("staffActivePage", "menu"));

  it("shows the selected day's meals and switches day", () => {
    renderPortal();
    expect(screen.getByDisplayValue("Rice, Dal")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Day"), { target: { value: "Tuesday" } });
    expect(screen.getByDisplayValue("Roti")).toBeTruthy();
  });

  it("saves edited items, trimming blanks, and refreshes", async () => {
    api.updateWeeklyMenu.mockResolvedValue({});
    const { onRefresh } = renderPortal();
    fireEvent.change(screen.getByDisplayValue("Rice, Dal"), { target: { value: " Paneer , ,Naan " } });
    fireEvent.click(screen.getByText("Save Menu"));
    expect(await screen.findByText("Menu saved successfully!")).toBeTruthy();
    expect(api.updateWeeklyMenu).toHaveBeenCalledWith({
      weeklyMenu: { Monday: { lunch: ["Paneer", "Naan"] }, Tuesday: { lunch: ["Roti"] } }
    });
    expect(onRefresh).toHaveBeenCalled();
  });

  it("shows a toast with the error when saving fails", async () => {
    api.updateWeeklyMenu.mockRejectedValue(new Error("Menu rejected"));
    renderPortal();
    fireEvent.click(screen.getByText("Save Menu"));
    expect(await screen.findByText("Menu rejected")).toBeTruthy();
  });

  it("saves without an onRefresh handler", async () => {
    api.updateWeeklyMenu.mockResolvedValue({});
    render(<ToastProvider><StaffPortal user={{ name: "C" }} dashboard={dashboard} onLogout={() => {}} /></ToastProvider>);
    fireEvent.click(screen.getByText("Save Menu"));
    expect(await screen.findByText("Menu saved successfully!")).toBeTruthy();
  });

  it("handles a dashboard with no menu days", () => {
    renderPortal({ dashboard: { ...dashboard, weeklyMenu: {} } });
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getByText("Save Menu")).toBeTruthy();
  });
});

describe("Meal timings editor", () => {
  const labelInput = () => document.querySelector(".sp-timing-field input[type=text]");
  beforeEach(() => sessionStorage.setItem("staffActivePage", "timings"));

  it("shows the selected meal's settings and switches meal", () => {
    renderPortal();
    expect(labelInput().value).toBe("Lunch");
    expect(screen.getByDisplayValue("12")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Meal"), { target: { value: "snacks" } });
    expect(labelInput().value).toBe("Snacks");
    expect(screen.getByDisplayValue("16")).toBeTruthy();
  });

  it("saves numeric fields as numbers and the label as text", async () => {
    api.updateMealConfig.mockResolvedValue({});
    const { onRefresh } = renderPortal();
    fireEvent.change(labelInput(), { target: { value: "Late Lunch" } });
    fireEvent.change(screen.getByDisplayValue("12"), { target: { value: "13" } });
    fireEvent.click(screen.getByText("Save Timings"));
    expect(await screen.findByText("Timings saved successfully!")).toBeTruthy();
    expect(api.updateMealConfig.mock.calls[0][0].mealConfig.lunch).toEqual({ label: "Late Lunch", startHour: 13, endHour: 14, cutoffMinutes: 30 });
    expect(onRefresh).toHaveBeenCalled();
  });

  it("shows a toast with the error when saving fails", async () => {
    api.updateMealConfig.mockRejectedValue(new Error("Timing rejected"));
    renderPortal();
    fireEvent.click(screen.getByText("Save Timings"));
    expect(await screen.findByText("Timing rejected")).toBeTruthy();
  });

  it("renders nothing when no meals are configured", () => {
    renderPortal({ dashboard: { ...dashboard, mealConfig: {} } });
    expect(screen.queryByText("Save Timings")).toBeNull();
  });
});
