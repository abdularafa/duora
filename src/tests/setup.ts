import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";

vi.mock("@vladmandic/face-api", () => ({
  nets: {
    tinyFaceDetector: { loadFromUri: vi.fn() },
    ssdMobilenetv1: { loadFromUri: vi.fn() },
    faceLandmark68Net: { loadFromUri: vi.fn() },
    faceRecognitionNet: { loadFromUri: vi.fn() },
  },
  TinyFaceDetectorOptions: vi.fn(),
  SsdMobilenetv1Options: vi.fn(),
  euclideanDistance: vi.fn(() => 0.3),
}));

afterEach(() => {
  cleanup();
});
