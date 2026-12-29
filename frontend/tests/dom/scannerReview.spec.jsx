import React from "react";
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

vi.mock("../../src/config/api", () => ({ api: { verifyToken: vi.fn(), addReview: vi.fn() } }));
// The camera has its own spec; this stub lets a test "scan" any value.
vi.mock("../../src/components/CameraQrScanner", () => ({
  CameraQrScanner: ({ onDetected }) => (
    <div>
      <button onClick={() => onDetected("TOK-77")}>scan token</button>
      <button onClick={() => onDetected("https://canteen/location")}>scan location</button>
      <button onClick={() => onDetected("garbage")}>scan garbage</button>
    </div>
  )
}));

import { api } from "../../src/config/api";
import { ToastProvider } from "../../src/components/Toast.jsx";
import { ServeScannerPanel } from "../../src/components/ServeScannerPanel.jsx";
import { ReviewPanel } from "../../src/components/ReviewPanel.jsx";

const wrap = (ui) => render(<ToastProvider>{ui}</ToastProvider>);
beforeEach(() => vi.clearAllMocks());
afterEach(() => cleanup());

describe("ServeScannerPanel", () => {
  const box = () => screen.getByPlaceholderText("Enter Token ID");

  it("serves a manually entered token and notifies the parent", async () => {
    api.verifyToken.mockResolvedValue({ tokenNumber: "TOK-5" });
    const onServed = vi.fn();
    wrap(<ServeScannerPanel title="Serve" onServed={onServed} />);
    expect(screen.getByText("Serve")).toBeTruthy();
    fireEvent.change(box(), { target: { value: " TOK-5 " } });
    fireEvent.click(screen.getByText("Serve Now"));
    expect((await screen.findAllByText("Success! Token TOK-5 marked as served.")).length).toBeGreaterThan(0);
    expect(api.verifyToken).toHaveBeenCalledWith({ tokenNumber: "TOK-5" });
    expect(onServed).toHaveBeenCalledWith({ tokenNumber: "TOK-5" });
    expect(box().value).toBe("");
  });

  it("uses a default title and works without onServed", async () => {
    api.verifyToken.mockResolvedValue({ tokenNumber: "TOK-5" });
    wrap(<ServeScannerPanel />);
    expect(screen.getByText("Serve Meal")).toBeTruthy();
    fireEvent.change(box(), { target: { value: "TOK-5" } });
    fireEvent.click(screen.getByText("Serve Now"));
    expect((await screen.findAllByText(/marked as served/)).length).toBeGreaterThan(0);
  });

  it("disables Serve Now until a token is typed and ignores blank submits", () => {
    wrap(<ServeScannerPanel />);
    expect(screen.getByText("Serve Now").disabled).toBe(true);
    fireEvent.change(box(), { target: { value: "  " } });
    fireEvent.submit(box().closest("form"));
    expect(api.verifyToken).not.toHaveBeenCalled();
  });

  it("shows the server error when serving fails, with a fallback message", async () => {
    api.verifyToken.mockRejectedValueOnce(new Error("Already served")).mockRejectedValueOnce({});
    wrap(<ServeScannerPanel />);
    fireEvent.change(box(), { target: { value: "TOK-5" } });
    fireEvent.click(screen.getByText("Serve Now"));
    expect((await screen.findAllByText("Already served")).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByText("Serve Now"));
    expect((await screen.findAllByText("Verification failed.")).length).toBeGreaterThan(0);
  });

  it("toggles the camera scanner on and off", () => {
    wrap(<ServeScannerPanel />);
    expect(screen.queryByText("scan token")).toBeNull();
    fireEvent.click(screen.getByText("📷 Use Camera Scanner"));
    expect(screen.getByText("scan token")).toBeTruthy();
    fireEvent.click(screen.getByText("✕ Close Scanner"));
    expect(screen.queryByText("scan token")).toBeNull();
  });

  it("serves a token read from the camera and closes the scanner", async () => {
    api.verifyToken.mockResolvedValue({ tokenNumber: "TOK-77" });
    wrap(<ServeScannerPanel />);
    fireEvent.click(screen.getByText("📷 Use Camera Scanner"));
    fireEvent.click(screen.getByText("scan token"));
    expect((await screen.findAllByText("Success! Token TOK-77 marked as served.")).length).toBeGreaterThan(0);
    await waitFor(() => expect(screen.queryByText("scan token")).toBeNull());
  });

  it("reports a scanned QR that holds no token", async () => {
    wrap(<ServeScannerPanel />);
    fireEvent.click(screen.getByText("📷 Use Camera Scanner"));
    fireEvent.click(screen.getByText("scan garbage"));
    expect(await screen.findByText("Could not find a valid token in the scanned QR.")).toBeTruthy();
    expect(api.verifyToken).not.toHaveBeenCalled();
  });

  it("with location scanning required, locks token entry until the location QR is scanned", async () => {
    api.verifyToken.mockResolvedValue({ tokenNumber: "TOK-77" });
    wrap(<ServeScannerPanel requireLocationScan />);
    expect(screen.getByText("Please scan the canteen QR code to verify your location.")).toBeTruthy();
    const locked = screen.getByPlaceholderText("Scan location QR to unlock...");
    expect(locked.disabled).toBe(true);
    expect(screen.getByText("scan token")).toBeTruthy(); // scanner opens automatically

    fireEvent.click(screen.getByText("scan location"));
    expect(await screen.findByText("Location verified! You can now enter your token.")).toBeTruthy();
    expect(box().disabled).toBe(false);
    expect(api.verifyToken).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText("📷 Use Camera Scanner"));
    fireEvent.click(screen.getByText("scan token"));
    await waitFor(() => expect(api.verifyToken).toHaveBeenCalledWith({ tokenNumber: "TOK-77" }));
  });
});

describe("ReviewPanel", () => {
  const tokenBox = () => screen.getByPlaceholderText("Enter Token ID");

  it("submits a trimmed token, the chosen rating and the comment", async () => {
    api.addReview.mockResolvedValue({});
    const onReviewAdded = vi.fn();
    wrap(<ReviewPanel onReviewAdded={onReviewAdded} />);
    fireEvent.click(screen.getByText("snacks"));
    fireEvent.click(screen.getAllByText("★")[2]); // 3 stars
    fireEvent.change(tokenBox(), { target: { value: " TOK-3 " } });
    fireEvent.change(screen.getByPlaceholderText("Enter Comments"), { target: { value: " Tasty " } });
    fireEvent.click(screen.getByText("Submit Verified Review"));
    expect(await screen.findByText("Review for SNACKS Submitted Successfully!")).toBeTruthy();
    expect(api.addReview).toHaveBeenCalledWith({ tokenNumber: "TOK-3", rating: 3, comment: "Tasty" });
    expect(onReviewAdded).toHaveBeenCalled();
    expect(tokenBox().value).toBe("");
    expect(screen.getByPlaceholderText("Enter Comments").value).toBe("");
  });

  it("defaults to 5 stars and 'No comments.' and works without a callback", async () => {
    api.addReview.mockResolvedValue({});
    wrap(<ReviewPanel />);
    fireEvent.change(tokenBox(), { target: { value: "TOK-3" } });
    fireEvent.click(screen.getByText("Submit Verified Review"));
    await screen.findByText("Review for LUNCH Submitted Successfully!");
    expect(api.addReview).toHaveBeenCalledWith({ tokenNumber: "TOK-3", rating: 5, comment: "No comments." });
  });

  it("rejects a blank token before calling the API", async () => {
    wrap(<ReviewPanel />);
    fireEvent.change(tokenBox(), { target: { value: "   " } });
    fireEvent.submit(tokenBox().closest("form"));
    expect(await screen.findByText("Please enter a valid Token Number.")).toBeTruthy();
    expect(api.addReview).not.toHaveBeenCalled();
  });

  it("shows the server error and keeps what the user typed", async () => {
    api.addReview.mockRejectedValue(new Error("Token not served yet"));
    wrap(<ReviewPanel />);
    fireEvent.change(tokenBox(), { target: { value: "TOK-3" } });
    fireEvent.click(screen.getByText("Submit Verified Review"));
    expect(await screen.findByText("Token not served yet")).toBeTruthy();
    expect(tokenBox().value).toBe("TOK-3");
    expect(screen.getByText("Submit Verified Review").disabled).toBe(false);
  });

  it("falls back to a generic message when the error has none", async () => {
    api.addReview.mockRejectedValue({});
    wrap(<ReviewPanel />);
    fireEvent.change(tokenBox(), { target: { value: "TOK-3" } });
    fireEvent.click(screen.getByText("Submit Verified Review"));
    expect(await screen.findByText("Failed to submit feedback.")).toBeTruthy();
  });

  it("disables the button while submitting", async () => {
    let finish;
    api.addReview.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    wrap(<ReviewPanel />);
    fireEvent.change(tokenBox(), { target: { value: "TOK-3" } });
    fireEvent.click(screen.getByText("Submit Verified Review"));
    expect((await screen.findByText("Verifying & Submitting...")).disabled).toBe(true);
    finish({});
    await waitFor(() => expect(screen.getByText("Submit Verified Review").disabled).toBe(false));
  });
});
