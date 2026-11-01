import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockImagePicker,
  mockAlert,
  mockFileSystem,
} = vi.hoisted(() => ({
  mockImagePicker: {
    requestCameraPermissionsAsync: vi.fn(),
    launchCameraAsync: vi.fn(),
    requestMediaLibraryPermissionsAsync: vi.fn(),
    launchImageLibraryAsync: vi.fn(),
    CameraType: { back: "back", front: "front" },
  },
  mockAlert: {
    alert: vi.fn(),
  },
  mockFileSystem: {
    getInfoAsync: vi.fn(),
    uploadAsync: vi.fn(),
    FileSystemUploadType: { BINARY_CONTENT: 0 },
  },
}));

vi.mock("expo-image-picker", () => mockImagePicker);

vi.mock("react-native", () => ({
  Alert: mockAlert,
}));

vi.mock("expo-file-system/legacy", () => mockFileSystem);

import {
  captureDeliveryProofCamera,
  pickDeliveryProofGallery,
  pickDeliveryProofImage,
  uploadDeliveryProofImage,
} from "./proof-upload";

describe("proof-upload", () => {
  const fakeAsset = {
    uri: "file:///data/user/0/com.onehandindia.delivery/cache/proof.jpg",
    width: 1920,
    height: 1080,
    fileName: "proof.jpg",
  };

  const fakeAuth = {
    bearerToken: "test-auth-token",
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("captureDeliveryProofCamera", () => {
    it("requests camera permissions and returns asset when captured", async () => {
      mockImagePicker.requestCameraPermissionsAsync.mockResolvedValueOnce({
        granted: true,
        status: "granted",
      });
      mockImagePicker.launchCameraAsync.mockResolvedValueOnce({
        canceled: false,
        assets: [fakeAsset],
      });

      const result = await captureDeliveryProofCamera();
      expect(mockImagePicker.requestCameraPermissionsAsync).toHaveBeenCalled();
      expect(mockImagePicker.launchCameraAsync).toHaveBeenCalledWith({
        cameraType: "back",
        quality: 0.8,
        allowsEditing: false,
      });
      expect(result).toEqual(fakeAsset);
    });

    it("returns null when user cancels camera capture", async () => {
      mockImagePicker.requestCameraPermissionsAsync.mockResolvedValueOnce({
        granted: true,
        status: "granted",
      });
      mockImagePicker.launchCameraAsync.mockResolvedValueOnce({
        canceled: true,
        assets: [],
      });

      const result = await captureDeliveryProofCamera();
      expect(result).toBeNull();
    });

    it("throws descriptive error when camera permission is denied", async () => {
      mockImagePicker.requestCameraPermissionsAsync.mockResolvedValueOnce({
        granted: false,
        status: "denied",
      });

      await expect(captureDeliveryProofCamera()).rejects.toThrow(
        /Camera permission is required to capture delivery proof photos/i,
      );
      expect(mockImagePicker.launchCameraAsync).not.toHaveBeenCalled();
    });
  });

  describe("pickDeliveryProofGallery", () => {
    it("requests media library permissions and returns asset when selected", async () => {
      mockImagePicker.requestMediaLibraryPermissionsAsync.mockResolvedValueOnce({
        granted: true,
        status: "granted",
      });
      mockImagePicker.launchImageLibraryAsync.mockResolvedValueOnce({
        canceled: false,
        assets: [fakeAsset],
      });

      const result = await pickDeliveryProofGallery();
      expect(mockImagePicker.requestMediaLibraryPermissionsAsync).toHaveBeenCalled();
      expect(mockImagePicker.launchImageLibraryAsync).toHaveBeenCalledWith({
        mediaTypes: ["images"],
        quality: 0.8,
        allowsEditing: false,
      });
      expect(result).toEqual(fakeAsset);
    });

    it("returns null when user cancels gallery picker", async () => {
      mockImagePicker.requestMediaLibraryPermissionsAsync.mockResolvedValueOnce({
        granted: true,
        status: "granted",
      });
      mockImagePicker.launchImageLibraryAsync.mockResolvedValueOnce({
        canceled: true,
        assets: [],
      });

      const result = await pickDeliveryProofGallery();
      expect(result).toBeNull();
    });

    it("throws descriptive error when photo library permission is denied", async () => {
      mockImagePicker.requestMediaLibraryPermissionsAsync.mockResolvedValueOnce({
        granted: false,
        status: "denied",
      });

      await expect(pickDeliveryProofGallery()).rejects.toThrow(
        /Photo library permission is required to choose proof from gallery/i,
      );
      expect(mockImagePicker.launchImageLibraryAsync).not.toHaveBeenCalled();
    });
  });

  describe("pickDeliveryProofImage", () => {
    it("routes directly to camera when source='camera'", async () => {
      mockImagePicker.requestCameraPermissionsAsync.mockResolvedValueOnce({ granted: true });
      mockImagePicker.launchCameraAsync.mockResolvedValueOnce({ canceled: false, assets: [fakeAsset] });

      const result = await pickDeliveryProofImage("camera");
      expect(mockImagePicker.launchCameraAsync).toHaveBeenCalled();
      expect(mockImagePicker.launchImageLibraryAsync).not.toHaveBeenCalled();
      expect(result).toEqual(fakeAsset);
    });

    it("routes directly to gallery when source='gallery'", async () => {
      mockImagePicker.requestMediaLibraryPermissionsAsync.mockResolvedValueOnce({ granted: true });
      mockImagePicker.launchImageLibraryAsync.mockResolvedValueOnce({ canceled: false, assets: [fakeAsset] });

      const result = await pickDeliveryProofImage("gallery");
      expect(mockImagePicker.launchImageLibraryAsync).toHaveBeenCalled();
      expect(mockImagePicker.launchCameraAsync).not.toHaveBeenCalled();
      expect(result).toEqual(fakeAsset);
    });

    it("presents Alert prompt when source='prompt' and allows choosing Camera", async () => {
      mockImagePicker.requestCameraPermissionsAsync.mockResolvedValueOnce({ granted: true });
      mockImagePicker.launchCameraAsync.mockResolvedValueOnce({ canceled: false, assets: [fakeAsset] });

      mockAlert.alert.mockImplementationOnce((_title, _message, buttons) => {
        // Find and trigger the "Take Photo (Camera)" button
        const cameraBtn = buttons.find((b: { text: string }) => b.text.includes("Camera"));
        cameraBtn?.onPress();
      });

      const result = await pickDeliveryProofImage("prompt");
      expect(mockAlert.alert).toHaveBeenCalled();
      expect(result).toEqual(fakeAsset);
    });

    it("presents Alert prompt and resolves null when Cancel is chosen", async () => {
      mockAlert.alert.mockImplementationOnce((_title, _message, buttons) => {
        const cancelBtn = buttons.find((b: { style?: string }) => b.style === "cancel");
        cancelBtn?.onPress();
      });

      const result = await pickDeliveryProofImage("prompt");
      expect(mockAlert.alert).toHaveBeenCalled();
      expect(result).toBeNull();
    });
  });

  describe("uploadDeliveryProofImage", () => {
    it("uploads to S3 via PUT when s3 presigned request is returned", async () => {
      mockFileSystem.getInfoAsync.mockResolvedValueOnce({
        exists: true,
        size: 1048576,
      });

      const mockFetch = vi.fn().mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          provider: "s3",
          method: "PUT",
          uploadUrl: "https://s3.ap-south-1.amazonaws.com/bucket/proofs/delivery-123.jpg",
          assetKey: "proofs/delivery-123.jpg",
          headers: { "Content-Type": "image/jpeg" },
        }),
      });
      globalThis.fetch = mockFetch;

      mockFileSystem.uploadAsync.mockResolvedValueOnce({
        status: 200,
      });

      const result = await uploadDeliveryProofImage(fakeAuth, fakeAsset.uri, "proof.jpg");
      expect(result).toEqual({ provider: "s3", assetKey: "proofs/delivery-123.jpg" });
      expect(mockFileSystem.uploadAsync).toHaveBeenCalledWith(
        "https://s3.ap-south-1.amazonaws.com/bucket/proofs/delivery-123.jpg",
        fakeAsset.uri,
        {
          httpMethod: "PUT",
          uploadType: 0,
          headers: { "Content-Type": "image/jpeg" },
        },
      );
    });

    it("uploads via FormData when local storage provider is returned", async () => {
      mockFileSystem.getInfoAsync.mockResolvedValueOnce({
        exists: true,
        size: 204800,
      });

      const mockFetch = vi
        .fn()
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            provider: "local",
            method: "POST",
            uploadPath: "/storage/delivery-proof/local-upload",
          }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            provider: "local",
            assetKey: "local-proof-abc",
          }),
        });
      globalThis.fetch = mockFetch;

      const result = await uploadDeliveryProofImage(fakeAuth, fakeAsset.uri, "proof.png");
      expect(result).toEqual({ provider: "local", assetKey: "local-proof-abc" });
      expect(mockFetch).toHaveBeenCalledTimes(2);
    });

    it("throws error when file info indicates missing file", async () => {
      mockFileSystem.getInfoAsync.mockResolvedValueOnce({
        exists: false,
      });

      await expect(uploadDeliveryProofImage(fakeAuth, "file:///missing.jpg")).rejects.toThrow(
        /Could not read selected proof image size/i,
      );
    });
  });
});
