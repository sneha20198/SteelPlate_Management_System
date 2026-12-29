import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, act, cleanup } from "@testing-library/react";
import { SessionBanner } from "../../src/components/SessionBanner.jsx";
import { RoleSwitcher } from "../../src/components/RoleSwitcher.jsx";
import { ToastProvider, useToast } from "../../src/components/Toast.jsx";

afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("SessionBanner", () => {
  it("shows the user and calls onLogout", () => {
    const onLogout = vi.fn();
    render(<SessionBanner user={{ name: "Asha", employeeId: "E1", department: "QA", phone: "99" }} onLogout={onLogout} compact />);
    expect(screen.getByText("Asha")).toBeTruthy();
    expect(screen.getByText("E1")).toBeTruthy();
    fireEvent.click(screen.getByText("Logout"));
    expect(onLogout).toHaveBeenCalledTimes(1);
  });
  it("falls back to username and role", () => {
    render(<SessionBanner user={{ name: "Hr", username: "hr1", role: "hr" }} onLogout={() => {}} />);
    expect(screen.getByText("hr1")).toBeTruthy();
    expect(screen.getByText("hr")).toBeTruthy();
  });
});

describe("RoleSwitcher", () => {
  it("marks the active role and reports changes", () => {
    const onChange = vi.fn();
    const roles = [{ role: "a", title: "A", description: "da" }, { role: "b", title: "B", description: "db" }];
    render(<RoleSwitcher roles={roles} activeRole="a" onChange={onChange} />);
    expect(screen.getByText("A").closest("button").className).toBe("active");
    fireEvent.click(screen.getByText("B"));
    expect(onChange).toHaveBeenCalledWith("b");
  });
});

describe("Toast", () => {
  function Trigger({ type }) {
    const show = useToast();
    return <button onClick={() => show("Saved", type)}>go</button>;
  }
  it("shows then auto-hides a toast", () => {
    vi.useFakeTimers();
    render(<ToastProvider><Trigger /></ToastProvider>);
    fireEvent.click(screen.getByText("go"));
    expect(screen.getByText("Saved")).toBeTruthy();
    fireEvent.click(screen.getByText("go")); // resets timer
    act(() => { vi.advanceTimersByTime(4000); });
    expect(screen.queryByText("Saved")).toBeNull();
  });
  it("renders the error style", () => {
    render(<ToastProvider><Trigger type="error" /></ToastProvider>);
    fireEvent.click(screen.getByText("go"));
    expect(screen.getByText("⚠️")).toBeTruthy();
  });
  it("throws outside the provider", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => render(<Trigger />)).toThrow(/ToastProvider/);
    spy.mockRestore();
  });
});
