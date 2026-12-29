import React from "react";
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, renderHook, waitFor, act } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";

vi.mock("../../src/config/api", () => ({ api: { getDashboard: vi.fn() } }));

import { api } from "../../src/config/api";
import { useDashboardData } from "../../src/hooks/useDashboardData.js";
import { Header } from "../../src/components/Header.jsx";
import { MenuBoard } from "../../src/components/MenuBoard.jsx";
import { OverviewCards } from "../../src/components/OverviewCards.jsx";
import { PortalNav } from "../../src/components/PortalNav.jsx";
import { PortalSectionCards } from "../../src/components/PortalSectionCards.jsx";
import { RoleAccessCards } from "../../src/components/RoleAccessCards.jsx";
import { QrPreview } from "../../src/components/QrPreview.jsx";
import { CanteenShowcase } from "../../src/components/CanteenShowcase.jsx";
import { HrResponsesPanel } from "../../src/components/HrResponsesPanel.jsx";
import { PublicLayout } from "../../src/components/PublicLayout.jsx";
import { ShellLayout } from "../../src/components/ShellLayout.jsx";
import { PortalLayout } from "../../src/components/PortalLayout.jsx";
import { roleCards } from "../../src/data/roleCards.js";

beforeEach(() => { localStorage.clear(); vi.clearAllMocks(); });
afterEach(() => cleanup());

const dashboard = {
  mealConfig: { lunch: { label: "Lunch", startHour: 12, endHour: 14, cutoffMinutes: 30 } },
  weeklyMenu: { Monday: { lunch: ["Rice", "Dal"] } }
};

describe("static presentation components", () => {
  it("Header shows the product name and branding images", () => {
    render(<Header />);
    expect(screen.getByText(/Smart Canteen, Smarter Workforce/)).toBeTruthy();
    expect(screen.getAllByRole("img").length).toBe(2);
  });

  it("MenuBoard lists each day and meal with joined items", () => {
    render(<MenuBoard weeklyMenu={dashboard.weeklyMenu} />);
    expect(screen.getByText("Monday")).toBeTruthy();
    expect(screen.getByText("lunch")).toBeTruthy();
    expect(screen.getByText("Rice | Dal")).toBeTruthy();
  });

  it("OverviewCards shows the serving window and cutoff", () => {
    render(<OverviewCards dashboard={dashboard} />);
    expect(screen.getByText("Lunch")).toBeTruthy();
    expect(screen.getByText("12:00 - 14:00")).toBeTruthy();
    expect(screen.getByText("Cutoff: 30 minutes before serving")).toBeTruthy();
  });

  it("CanteenShowcase renders both photos and three highlights", () => {
    render(<CanteenShowcase />);
    expect(screen.getAllByRole("img").length).toBe(2);
    expect(screen.getByText("Disciplined Operations")).toBeTruthy();
  });

  it("QrPreview renders nothing without text and an encoded image with text", () => {
    const { container, rerender } = render(<QrPreview title="Token" text="" />);
    expect(container.firstChild).toBeNull();
    rerender(<QrPreview title="Token" text="TOK 1&2" caption="Show at counter" />);
    expect(screen.getByAltText("Token").getAttribute("src")).toContain(encodeURIComponent("TOK 1&2"));
    expect(screen.getByText("Show at counter")).toBeTruthy();
    rerender(<QrPreview title="Token" text="TOK-1" />);
    expect(screen.queryByText("Show at counter")).toBeNull();
  });

  it("roleCards defines employee, visitor and staff entry points", () => {
    expect(roleCards.map((card) => card.role)).toEqual(["employee", "visitor", "staff"]);
  });
});

describe("HrResponsesPanel", () => {
  it("shows the empty state when HR has not replied", () => {
    render(<HrResponsesPanel reviews={[{ id: 1, comment: "Cold food" }]} />);
    expect(screen.getByText("No responses from HR yet.")).toBeTruthy();
  });

  it("shows only reviews with a reply, with meal and reply date", () => {
    const reviews = [
      { id: 1, comment: "Cold food", hrResponse: "We will fix it", hrRespondedAt: "2027-01-05T10:00:00Z", createdAt: "2027-01-04T10:00:00Z", order: { mealLabel: "Lunch" } },
      { id: 2, comment: "Great", hrResponse: "Thanks", createdAt: "2027-01-04T10:00:00Z" },
      { id: 3, comment: "No reply yet" }
    ];
    render(<HrResponsesPanel reviews={reviews} />);
    expect(screen.getByText("We will fix it")).toBeTruthy();
    expect(screen.getByText("Thanks")).toBeTruthy();
    expect(screen.queryByText(/No reply yet/)).toBeNull();
    expect(screen.getByText("Meal: Lunch")).toBeTruthy();
    expect(screen.getByText("Meal: Unknown")).toBeTruthy();
    expect(screen.getAllByText(/Replied on:/).length).toBe(1);
  });
});

describe("navigation components", () => {
  it("PortalNav marks the current route active", () => {
    const items = [{ to: "/portal", label: "Home", end: true }, { to: "/portal/orders", label: "Orders" }];
    render(<MemoryRouter initialEntries={["/portal/orders"]}><PortalNav items={items} /></MemoryRouter>);
    expect(screen.getByText("Orders").className).toBe("active");
    expect(screen.getByText("Home").className).toBe("");
  });

  it("PortalSectionCards links each card to its section", () => {
    const items = [{ to: "/portal/a", kicker: "K", title: "Section A", description: "About A" }];
    render(<MemoryRouter><PortalSectionCards items={items} /></MemoryRouter>);
    expect(screen.getByText("Section A").closest("a").getAttribute("href")).toBe("/portal/a");
  });

  it("RoleAccessCards links to the login page of each role", () => {
    render(<MemoryRouter><RoleAccessCards roles={roleCards} /></MemoryRouter>);
    expect(screen.getByText("Visitors").closest("a").getAttribute("href")).toBe("/login/visitor");
  });
});

describe("layouts", () => {
  function inLayout(element, path = "/") {
    return render(
      <MemoryRouter initialEntries={[path]}>
        <Routes><Route element={element}><Route path="*" element={<p>child page</p>} /></Route></Routes>
      </MemoryRouter>
    );
  }

  it("PublicLayout renders the header by default and can hide it", () => {
    const { unmount } = inLayout(<PublicLayout shellClassName="x" />);
    expect(screen.getByText("child page")).toBeTruthy();
    expect(document.querySelector("main").className).toBe("app-shell x");
    expect(document.querySelector("header")).not.toBeNull();
    unmount();
    inLayout(<PublicLayout showHeader={false} />);
    expect(document.querySelector("header")).toBeNull();
  });

  it("ShellLayout shows the header, overview, menu and child route", () => {
    inLayout(<ShellLayout dashboard={dashboard} />);
    expect(document.querySelector("header")).not.toBeNull();
    expect(screen.getByText("Weekly meal plan")).toBeTruthy();
    expect(screen.getByText("Lunch")).toBeTruthy();
    expect(screen.getByText("child page")).toBeTruthy();
  });

  it("PortalLayout shows the header on the portal home for visitors only", () => {
    localStorage.setItem("tata-canteen-session", JSON.stringify({ user: { role: "visitor" } }));
    const { unmount } = inLayout(<PortalLayout />, "/portal");
    expect(document.querySelector("header")).not.toBeNull();
    unmount();
    inLayout(<PortalLayout />, "/portal/orders");
    expect(document.querySelector("header")).toBeNull();
  });

  it("PortalLayout hides the header for staff and employees and tags the staff shell", () => {
    localStorage.setItem("tata-canteen-session", JSON.stringify({ user: { role: "staff" } }));
    const { unmount } = inLayout(<PortalLayout />, "/portal/dashboard");
    expect(document.querySelector("header")).toBeNull();
    expect(document.querySelector("main").className).toContain("staff-shell-host");
    unmount();
    localStorage.setItem("tata-canteen-session", JSON.stringify({ user: { role: "employee" } }));
    inLayout(<PortalLayout />, "/portal");
    expect(document.querySelector("header")).toBeNull();
  });

  it("PortalLayout works with no session at all", () => {
    inLayout(<PortalLayout />, "/portal");
    expect(document.querySelector("header")).not.toBeNull();
  });
});

describe("useDashboardData", () => {
  it("does nothing without a token", () => {
    const { result } = renderHook(() => useDashboardData(""));
    expect(result.current.loading).toBe(false);
    expect(result.current.dashboard).toBeNull();
    expect(api.getDashboard).not.toHaveBeenCalled();
  });

  it("loads the dashboard for a token", async () => {
    api.getDashboard.mockResolvedValue({ mealConfig: {} });
    const { result } = renderHook(() => useDashboardData("t1"));
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.dashboard).toEqual({ mealConfig: {} });
    expect(result.current.error).toBe("");
  });

  it("reports an API failure as an error message", async () => {
    api.getDashboard.mockRejectedValue(new Error("Server down"));
    const { result } = renderHook(() => useDashboardData("t1"));
    await waitFor(() => expect(result.current.error).toBe("Server down"));
    expect(result.current.dashboard).toBeNull();
  });

  it("refresh() fetches again and shows the new data", async () => {
    api.getDashboard.mockResolvedValueOnce({ v: 1 }).mockResolvedValueOnce({ v: 2 });
    const { result } = renderHook(() => useDashboardData("t1"));
    await waitFor(() => expect(result.current.dashboard).toEqual({ v: 1 }));
    await act(async () => { await result.current.refresh(); });
    expect(result.current.dashboard).toEqual({ v: 2 });
    expect(api.getDashboard).toHaveBeenCalledTimes(2);
  });

  it("drops the previous user's data when the token changes", async () => {
    api.getDashboard.mockResolvedValueOnce({ user: "a" }).mockResolvedValueOnce({ user: "b" });
    const { result, rerender } = renderHook(({ token }) => useDashboardData(token), { initialProps: { token: "a" } });
    await waitFor(() => expect(result.current.dashboard).toEqual({ user: "a" }));
    rerender({ token: "b" });
    expect(result.current.dashboard).toBeNull();
    await waitFor(() => expect(result.current.dashboard).toEqual({ user: "b" }));
  });

  it("ignores a late response after logout", async () => {
    let resolveLate;
    api.getDashboard.mockReturnValue(new Promise((resolve) => { resolveLate = resolve; }));
    const { result, rerender } = renderHook(({ token }) => useDashboardData(token), { initialProps: { token: "a" } });
    rerender({ token: "" });
    await act(async () => { resolveLate({ secret: true }); });
    expect(result.current.dashboard).toBeNull();
    expect(result.current.loading).toBe(false);
  });

  it("refresh() without a token is a no-op", async () => {
    const { result } = renderHook(() => useDashboardData(null));
    await act(async () => { await result.current.refresh(); });
    expect(api.getDashboard).not.toHaveBeenCalled();
  });
});
