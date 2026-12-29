import React from "react";
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

vi.mock("../../src/config/api", () => ({
  api: { updateWeeklyMenu: vi.fn(), updateRolePricing: vi.fn(), updateMealConfig: vi.fn() }
}));

import { api } from "../../src/config/api";
import { ToastProvider } from "../../src/components/Toast.jsx";
import { SettingsEditor } from "../../src/components/SettingsEditor.jsx";

const dashboard = {
  weeklyMenu: {
    Monday: { breakfast: ["Idli", "Vada"], lunch: "Rice, Dal" },
    Tuesday: { breakfast: ["Poha"], lunch: ["Roti"] }
  },
  mealConfig: { breakfast: { label: "Breakfast", startHour: 7, endHour: 9, cutoffMinutes: 30 } },
  rolePricing: { Officer: { breakfast: 10, lunch: 20, snacks: 5, subsidy: 0.5 } }
};

const renderIt = (mode) =>
  render(<ToastProvider><SettingsEditor dashboard={dashboard} mode={mode} /></ToastProvider>);

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

describe("SettingsEditor", () => {
  it("renders nothing for unknown mode", () => {
    const { container } = renderIt("x");
    expect(container.querySelector("section")).toBeNull();
  });

  it("edits and saves menu with split items, switches day", async () => {
    api.updateWeeklyMenu.mockResolvedValue({});
    renderIt("menu");
    const areas = document.querySelectorAll("textarea");
    expect(areas[0].value).toBe("Idli, Vada");
    fireEvent.change(areas[0], { target: { value: "Dosa, , Upma" } });
    fireEvent.change(screen.getByLabelText(/select day/i), { target: { value: "Tuesday" } });
    expect(document.querySelector("textarea").value).toBe("Poha");
    fireEvent.click(screen.getByText(/Save Tuesday Menu/));
    await waitFor(() => expect(api.updateWeeklyMenu).toHaveBeenCalled());
    const sent = api.updateWeeklyMenu.mock.calls[0][0].weeklyMenu;
    expect(sent.Monday.breakfast).toEqual(["Dosa", "Upma"]);
    expect(sent.Monday.lunch).toEqual(["Rice", "Dal"]);
    expect(await screen.findByText(/Weekly menu updated/)).toBeTruthy();
  });

  it("shows error toast when menu save fails", async () => {
    api.updateWeeklyMenu.mockRejectedValue(new Error("boom"));
    renderIt("menu");
    fireEvent.click(screen.getByText(/Save Monday Menu/));
    expect(await screen.findByText("boom")).toBeTruthy();
  });

  it("edits and saves pricing", async () => {
    api.updateRolePricing.mockResolvedValue({});
    renderIt("pricing");
    const inputs = document.querySelectorAll("input[type=number]");
    inputs.forEach((i, idx) => fireEvent.change(i, { target: { value: String(idx + 1) } }));
    fireEvent.click(screen.getByText("Save Pricing Matrix"));
    await waitFor(() => expect(api.updateRolePricing).toHaveBeenCalled());
    expect(api.updateRolePricing.mock.calls[0][0].rolePricing.Officer).toEqual({
      breakfast: 1, lunch: 2, snacks: 3, subsidy: 4
    });
    expect(await screen.findByText(/pricing matrix updated/i)).toBeTruthy();
  });

  it("pricing save error", async () => {
    api.updateRolePricing.mockRejectedValue(new Error("nope"));
    renderIt("pricing");
    fireEvent.click(screen.getByText("Save Pricing Matrix"));
    expect(await screen.findByText("nope")).toBeTruthy();
  });

  it("edits and saves timings", async () => {
    api.updateMealConfig.mockResolvedValue({});
    renderIt("timings");
    fireEvent.change(screen.getByLabelText("Label"), { target: { value: "Morning" } });
    fireEvent.change(screen.getByLabelText("Start"), { target: { value: "6" } });
    fireEvent.change(screen.getByLabelText("End"), { target: { value: "10" } });
    fireEvent.change(screen.getByLabelText(/Cutoff/), { target: { value: "15" } });
    fireEvent.click(screen.getByText("Save Timings"));
    await waitFor(() => expect(api.updateMealConfig).toHaveBeenCalled());
    expect(api.updateMealConfig.mock.calls[0][0].mealConfig.breakfast).toEqual({
      label: "Morning", startHour: 6, endHour: 10, cutoffMinutes: 15
    });
    expect(await screen.findByText(/Meal timings updated/)).toBeTruthy();
  });

  it("timings save error", async () => {
    api.updateMealConfig.mockRejectedValue(new Error("bad"));
    renderIt("timings");
    fireEvent.click(screen.getByText("Save Timings"));
    expect(await screen.findByText("bad")).toBeTruthy();
  });
});
