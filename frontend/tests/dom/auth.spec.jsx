import React from "react";
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Routes, Route, useLocation } from "react-router-dom";

vi.mock("../../src/config/api", () => ({
  api: {
    registerEmployee: vi.fn(),
    registerVisitor: vi.fn(),
    loginStaff: vi.fn(),
    getDashboard: vi.fn()
  },
  setAuthToken: vi.fn()
}));
// Portals are covered by their own specs; here we only check that the router picks the right one.
vi.mock("../../src/pages/EmployeePortal", () => ({ EmployeePortal: (p) => <p>employee portal for {p.user.name}</p> }));
vi.mock("../../src/pages/HrPortal", () => ({ HrPortal: (p) => <p>hr portal for {p.user.name}</p> }));
vi.mock("../../src/pages/StaffPortal", () => ({ StaffPortal: (p) => <p>staff portal for {p.user.name}</p> }));
vi.mock("../../src/pages/VisitorPortal", () => ({
  VisitorPortal: (p) => (
    <div>
      <p>visitor portal for {p.user.name}</p>
      <p>orders: {p.orders.length}</p>
      <button onClick={p.onLogout}>portal logout</button>
    </div>
  )
}));

import { api, setAuthToken } from "../../src/config/api";
import { LoginPanel } from "../../src/components/LoginPanel.jsx";
import { RoleLoginPage } from "../../src/pages/RoleLoginPage.jsx";
import { AccessPage } from "../../src/pages/AccessPage.jsx";
import { HomePage } from "../../src/pages/HomePage.jsx";
import { SplashPage } from "../../src/pages/SplashPage.jsx";
import { PortalRouter } from "../../src/pages/PortalRouter.jsx";
import App from "../../src/pages/App.jsx";

const SESSION_KEY = "tata-canteen-session";

beforeEach(() => { localStorage.clear(); vi.clearAllMocks(); });
afterEach(() => cleanup());

function Where() {
  const location = useLocation();
  return <p data-testid="where">{location.pathname}</p>;
}

describe("LoginPanel", () => {
  const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

  it("logs an employee in with department and ID, saves the session and reports it", async () => {
    const response = { token: "tok", user: { role: "employee", name: "Asha" } };
    api.registerEmployee.mockResolvedValue(response);
    const onAuth = vi.fn();
    render(<MemoryRouter><LoginPanel activeRole="employee" onAuth={onAuth} title="Employee Login" description="Pick one" /></MemoryRouter>);
    expect(screen.getByText("Employee Login")).toBeTruthy();
    expect(screen.getByText("Pick one")).toBeTruthy();

    type("Department", "IT");
    type("Employee ID", "E7");
    fireEvent.click(screen.getByText("Continue"));

    await waitFor(() => expect(onAuth).toHaveBeenCalledWith(response));
    expect(api.registerEmployee).toHaveBeenCalledWith({ employeeId: "E7", department: "IT" });
    expect(setAuthToken).toHaveBeenCalledWith("tok");
    expect(JSON.parse(localStorage.getItem(SESSION_KEY))).toEqual(response);
  });

  it("logs a visitor in with visitor ID and phone", async () => {
    api.registerVisitor.mockResolvedValue({ token: "v", user: { role: "visitor" } });
    const onAuth = vi.fn();
    const { container } = render(<MemoryRouter><LoginPanel activeRole="visitor" onAuth={onAuth} /></MemoryRouter>);
    expect(container.querySelector(".lp-visitor")).not.toBeNull();
    expect(screen.getByText("Access Portal")).toBeTruthy();
    type("Visitor ID", "V1");
    type("Phone", "9999999999");
    fireEvent.click(screen.getByText("Continue"));
    await waitFor(() => expect(onAuth).toHaveBeenCalled());
    expect(api.registerVisitor).toHaveBeenCalledWith({ visitorId: "V1", phone: "9999999999" });
  });

  it("logs staff in with username and password", async () => {
    api.loginStaff.mockResolvedValue({ token: "s", user: { role: "staff" } });
    const onAuth = vi.fn();
    const { container } = render(<MemoryRouter><LoginPanel activeRole="staff" onAuth={onAuth} /></MemoryRouter>);
    expect(container.querySelector(".lp-staff")).not.toBeNull();
    expect(screen.getByLabelText("Password").getAttribute("type")).toBe("password");
    type("Username", "chef");
    type("Password", "pw");
    fireEvent.click(screen.getByText("Continue"));
    await waitFor(() => expect(onAuth).toHaveBeenCalled());
    expect(api.loginStaff).toHaveBeenCalledWith({ username: "chef", password: "pw" });
  });

  it("shows the server's error, keeps the user signed out and re-enables the button", async () => {
    api.loginStaff.mockRejectedValue(new Error("Invalid staff or HR credentials."));
    const onAuth = vi.fn();
    render(<MemoryRouter><LoginPanel activeRole="staff" onAuth={onAuth} /></MemoryRouter>);
    type("Username", "chef");
    type("Password", "bad");
    fireEvent.click(screen.getByText("Continue"));
    expect(await screen.findByText("Invalid staff or HR credentials.")).toBeTruthy();
    expect(onAuth).not.toHaveBeenCalled();
    expect(localStorage.getItem(SESSION_KEY)).toBeNull();
    expect(screen.getByText("Continue").disabled).toBe(false);
  });

  it("disables the button and shows progress while verifying", async () => {
    let finish;
    api.registerVisitor.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    render(<MemoryRouter><LoginPanel activeRole="visitor" onAuth={() => {}} /></MemoryRouter>);
    type("Visitor ID", "V1");
    type("Phone", "1");
    fireEvent.click(screen.getByText("Continue"));
    const busy = await screen.findByText("Verifying...");
    expect(busy.disabled).toBe(true);
    finish({ token: "t", user: {} });
    await waitFor(() => expect(screen.getByText("Continue").disabled).toBe(false));
  });

  it("clears an earlier error when submitting again", async () => {
    api.registerVisitor.mockRejectedValueOnce(new Error("Nope")).mockResolvedValueOnce({ token: "t", user: {} });
    render(<MemoryRouter><LoginPanel activeRole="visitor" onAuth={() => {}} /></MemoryRouter>);
    type("Visitor ID", "V1");
    type("Phone", "1");
    fireEvent.click(screen.getByText("Continue"));
    await screen.findByText("Nope");
    fireEvent.click(screen.getByText("Continue"));
    await waitFor(() => expect(screen.queryByText("Nope")).toBeNull());
  });

  it("shows the back link only when asked", () => {
    const { rerender } = render(<MemoryRouter><LoginPanel activeRole="staff" onAuth={() => {}} /></MemoryRouter>);
    expect(screen.queryByText(/Back/)).toBeNull();
    rerender(<MemoryRouter><LoginPanel activeRole="staff" onAuth={() => {}} showBackLink /></MemoryRouter>);
    expect(screen.getByText(/Back/).getAttribute("href")).toBe("/");
  });
});

describe("login and landing pages", () => {
  it("RoleLoginPage gives each role its own heading and falls back for unknown roles", () => {
    const { unmount } = render(<MemoryRouter><RoleLoginPage role="employee" onAuth={() => {}} /></MemoryRouter>);
    expect(screen.getByText("Employee Login")).toBeTruthy();
    unmount();
    const visitor = render(<MemoryRouter><RoleLoginPage role="visitor" onAuth={() => {}} /></MemoryRouter>);
    expect(screen.getByText("Visitor Login")).toBeTruthy();
    visitor.unmount();
    const staff = render(<MemoryRouter><RoleLoginPage role="staff" onAuth={() => {}} /></MemoryRouter>);
    expect(screen.getByText("Staff Login")).toBeTruthy();
    staff.unmount();
    render(<MemoryRouter><RoleLoginPage role="other" onAuth={() => {}} /></MemoryRouter>);
    expect(screen.getByText("Login")).toBeTruthy();
  });

  it("AccessPage and HomePage offer the three role logins", () => {
    const { unmount } = render(<MemoryRouter><AccessPage /></MemoryRouter>);
    expect(screen.getByText("Choose Your Access Portal")).toBeTruthy();
    expect(screen.getByText("Canteen Staff").closest("a").getAttribute("href")).toBe("/login/staff");
    unmount();
    render(<MemoryRouter><HomePage /></MemoryRouter>);
    expect(screen.getByText("Select one of the three role access paths")).toBeTruthy();
    expect(screen.getByText("Employees").closest("a").getAttribute("href")).toBe("/login/employee");
    expect(screen.getByText("Disciplined Operations")).toBeTruthy();
  });

  it("SplashPage locks scrolling while shown and opens the access page", () => {
    const { unmount } = render(
      <MemoryRouter><Routes><Route path="/" element={<SplashPage />} /><Route path="/access" element={<Where />} /></Routes></MemoryRouter>
    );
    expect(document.body.classList.contains("no-scroll")).toBe(true);
    fireEvent.click(screen.getByText(/Access Portal System/));
    expect(screen.getByTestId("where").textContent).toBe("/access");
    unmount();
    expect(document.body.classList.contains("no-scroll")).toBe(false);
  });
});

describe("PortalRouter", () => {
  function route(session) {
    return render(
      <MemoryRouter initialEntries={["/portal"]}>
        <Routes>
          <Route path="/portal" element={<PortalRouter session={session} />} />
          <Route path="/" element={<p>landing</p>} />
        </Routes>
      </MemoryRouter>
    );
  }

  it.each([
    ["employee", "employee portal for Sam"],
    ["visitor", "visitor portal for Sam"],
    ["staff", "staff portal for Sam"],
    ["hr", "hr portal for Sam"]
  ])("shows the %s portal for that role", (role, text) => {
    localStorage.clear();
    // VisitorPortal mock reads orders, so pass them in through props for that role
    render(
      <MemoryRouter>
        <PortalRouter session={{ user: { role, name: "Sam" } }} orders={[]} />
      </MemoryRouter>
    );
    expect(screen.getByText(text)).toBeTruthy();
  });

  it("sends signed-out users and unknown roles back to the landing page", () => {
    const { unmount } = route(null);
    expect(screen.getByText("landing")).toBeTruthy();
    unmount();
    route({ user: { role: "alien" } });
    expect(screen.getByText("landing")).toBeTruthy();
  });
});

describe("App", () => {
  const dashboard = { orders: [{ requesterId: "V1" }, { requesterId: "other" }], workingDates: ["2027-01-04"] };

  function renderApp(path) {
    return render(<MemoryRouter initialEntries={[path]}><App /><Where /></MemoryRouter>);
  }

  it("shows the splash page at /", () => {
    renderApp("/");
    expect(screen.getByText("Canteen Management System")).toBeTruthy();
  });

  it("shows the access page and each login page", () => {
    const { unmount } = renderApp("/access");
    expect(screen.getByText("Choose Your Access Portal")).toBeTruthy();
    unmount();
    const employee = renderApp("/login/employee");
    expect(screen.getByText("Employee Login")).toBeTruthy();
    employee.unmount();
    const visitor = renderApp("/login/visitor");
    expect(screen.getByText("Visitor Login")).toBeTruthy();
    visitor.unmount();
    renderApp("/login/staff");
    expect(screen.getByText("Staff Login")).toBeTruthy();
  });

  it("redirects unknown URLs to the splash page", () => {
    renderApp("/does-not-exist");
    expect(screen.getByTestId("where").textContent).toBe("/");
  });

  it("without a session, the portal reports an integrity failure and goes back to login", () => {
    renderApp("/portal");
    expect(screen.getByText("Session integrity check failed. Please log in again.")).toBeTruthy();
    fireEvent.click(screen.getByText("Back to Login"));
    expect(screen.getByTestId("where").textContent).toBe("/");
    expect(setAuthToken).toHaveBeenLastCalledWith("");
  });

  it("restores a saved session, loads its dashboard and shows only that user's orders", async () => {
    localStorage.setItem(SESSION_KEY, JSON.stringify({ token: "tok", user: { role: "visitor", visitorId: "V1", name: "Vic" } }));
    api.getDashboard.mockResolvedValue(dashboard);
    renderApp("/portal");
    expect(screen.getByText("Loading portal data...")).toBeTruthy();
    expect(await screen.findByText("visitor portal for Vic")).toBeTruthy();
    expect(screen.getByText("orders: 1")).toBeTruthy();
    expect(setAuthToken).toHaveBeenCalledWith("tok");
  });

  it("shows the dashboard error and lets the user log out", async () => {
    localStorage.setItem(SESSION_KEY, JSON.stringify({ token: "tok", user: { role: "visitor", visitorId: "V1" } }));
    api.getDashboard.mockRejectedValue(new Error("Dashboard unavailable"));
    renderApp("/portal");
    expect(await screen.findByText("Dashboard unavailable")).toBeTruthy();
    fireEvent.click(screen.getByText("Back to Login"));
    expect(localStorage.getItem(SESSION_KEY)).toBeNull();
    expect(screen.getByTestId("where").textContent).toBe("/");
  });

  it("logging in moves to the portal, and logging out clears the session", async () => {
    api.registerVisitor.mockResolvedValue({ token: "new", user: { role: "visitor", visitorId: "V1", name: "Vic" } });
    api.getDashboard.mockResolvedValue(dashboard);
    renderApp("/login/visitor");
    fireEvent.change(screen.getByLabelText("Visitor ID"), { target: { value: "V1" } });
    fireEvent.change(screen.getByLabelText("Phone"), { target: { value: "9999999999" } });
    fireEvent.click(screen.getByText("Continue"));
    expect(await screen.findByText("visitor portal for Vic")).toBeTruthy();
    expect(screen.getByTestId("where").textContent).toBe("/portal");

    fireEvent.click(screen.getByText("portal logout"));
    expect(localStorage.getItem(SESSION_KEY)).toBeNull();
    expect(screen.getByTestId("where").textContent).toBe("/");
  });

  it("handles a dashboard with no orders for a user without an ID field", async () => {
    localStorage.setItem(SESSION_KEY, JSON.stringify({ token: "tok", user: { role: "staff", username: "chef", name: "Chef" } }));
    api.getDashboard.mockResolvedValue({ orders: [{ requesterId: "chef" }], workingDates: [] });
    renderApp("/portal");
    expect(await screen.findByText("staff portal for Chef")).toBeTruthy();
  });
});
