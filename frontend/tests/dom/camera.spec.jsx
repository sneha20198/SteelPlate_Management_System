import React from "react";
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, waitFor } from "@testing-library/react";
import { CameraQrScanner } from "../../src/components/CameraQrScanner.jsx";

let frames;
let detect;
let stopTrack;

function installCamera({ supported = true, stream } = {}) {
  stopTrack = vi.fn();
  detect = vi.fn().mockResolvedValue([]);
  if (supported) {
    window.BarcodeDetector = vi.fn(function Detector() { this.detect = detect; });
    globalThis.BarcodeDetector = window.BarcodeDetector;
  } else {
    delete window.BarcodeDetector;
    delete globalThis.BarcodeDetector;
  }
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: { getUserMedia: vi.fn().mockImplementation(async () => stream || { getTracks: () => [{ stop: stopTrack }] }) }
  });
}

// Runs the queued animation frames one by one
async function runFrame() {
  const queued = frames.splice(0);
  for (const callback of queued) await act(async () => { await callback(); });
}

beforeEach(() => {
  frames = [];
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => { frames.push(callback); return frames.length; });
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
  HTMLMediaElement.prototype.play = vi.fn().mockResolvedValue();
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("CameraQrScanner", () => {
  it("explains when the browser has no barcode support and still allows manual entry elsewhere", async () => {
    installCamera({ supported: false });
    render(<CameraQrScanner title="Scan" onDetected={() => {}} />);
    const message = await screen.findByText(/not supported in this browser/);
    expect(message.className).toBe("error-text");
  });

  it("starts the camera and prompts the user to point it at a QR code", async () => {
    installCamera();
    render(<CameraQrScanner title="Scan" description="Hold steady" onDetected={() => {}} />);
    expect(await screen.findByText("Point the camera at the QR code.")).toBeTruthy();
    expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledWith({ video: { facingMode: "environment" }, audio: false });
    expect(screen.getByText("Scan")).toBeTruthy();
    expect(screen.getByText("Hold steady")).toBeTruthy();
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalled();
  });

  it("shows the camera error message when access is denied", async () => {
    installCamera();
    navigator.mediaDevices.getUserMedia.mockRejectedValue(new Error("Permission denied"));
    render(<CameraQrScanner onDetected={() => {}} />);
    expect(await screen.findByText("Permission denied")).toBeTruthy();
  });

  it("falls back to a generic message for an error without text", async () => {
    installCamera();
    navigator.mediaDevices.getUserMedia.mockRejectedValue({});
    render(<CameraQrScanner onDetected={() => {}} />);
    expect(await screen.findByText("Unable to start the camera.")).toBeTruthy();
  });

  it("reports the first detected QR value", async () => {
    installCamera();
    const onDetected = vi.fn();
    render(<CameraQrScanner onDetected={onDetected} />);
    await screen.findByText("Point the camera at the QR code.");
    const video = document.querySelector("video");
    Object.defineProperty(video, "readyState", { value: 4 });
    detect.mockResolvedValue([{ rawValue: "TOK-12" }]);
    await runFrame();
    await runFrame();
    expect(onDetected).toHaveBeenCalledWith("TOK-12");
    expect(await screen.findByText("QR detected: TOK-12")).toBeTruthy();
  });

  it("keeps scanning while nothing is found and waits until the video is ready", async () => {
    installCamera();
    const onDetected = vi.fn();
    render(<CameraQrScanner onDetected={onDetected} />);
    await screen.findByText("Point the camera at the QR code.");
    await runFrame(); // video not ready yet: re-queues without detecting
    expect(detect).not.toHaveBeenCalled();
    expect(frames.length).toBe(1);
    Object.defineProperty(document.querySelector("video"), "readyState", { value: 4 });
    await runFrame(); // ready, no codes
    await runFrame(); // codes with an empty value are ignored
    detect.mockResolvedValue([{ rawValue: "" }]);
    await runFrame();
    expect(onDetected).not.toHaveBeenCalled();
    expect(detect).toHaveBeenCalled();
    expect(frames.length).toBe(1);
  });

  it("shows a hint when a scan attempt throws and keeps trying", async () => {
    installCamera();
    render(<CameraQrScanner onDetected={() => {}} />);
    await screen.findByText("Point the camera at the QR code.");
    Object.defineProperty(document.querySelector("video"), "readyState", { value: 4 });
    detect.mockRejectedValue(new Error("blur"));
    await runFrame();
    await runFrame();
    expect(await screen.findByText("Scanning... hold the QR steadily inside the frame.")).toBeTruthy();
    expect(frames.length).toBe(1);
  });

  it("stops the camera and the frame loop when it is removed", async () => {
    installCamera();
    const { unmount } = render(<CameraQrScanner onDetected={() => {}} />);
    await screen.findByText("Point the camera at the QR code.");
    unmount();
    expect(stopTrack).toHaveBeenCalled();
    expect(window.cancelAnimationFrame).toHaveBeenCalled();
  });

  it("releases a camera that was granted after the component was already removed", async () => {
    installCamera();
    let grant;
    const track = { stop: vi.fn() };
    navigator.mediaDevices.getUserMedia.mockReturnValue(new Promise((resolve) => { grant = resolve; }));
    const { unmount } = render(<CameraQrScanner onDetected={() => {}} />);
    unmount();
    await act(async () => { grant({ getTracks: () => [track] }); });
    await waitFor(() => expect(track.stop).toHaveBeenCalled());
  });
});
