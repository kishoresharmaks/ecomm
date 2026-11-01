import * as ImagePicker from "expo-image-picker";
import { Alert } from "react-native";
import { apiBaseUrl, MobileApiError, type MobileAuthHeaders } from "../../lib/api";

export type ProofUploadResult = {
  provider: "local" | "s3";
  assetKey: string;
};

export type DeliveryProofUploadPurpose =
  | "DELIVERY_PROOF"
  | "RETURN_PICKUP_PROOF"
  | "RETURN_RECEIPT_PROOF"
  | "RETURN_QUALITY_IMAGE";

export type DeliveryProofSource = "camera" | "gallery" | "prompt";

type ProofUploadRequest =
  | {
      provider: "s3";
      method: "PUT";
      uploadUrl: string;
      assetKey: string;
      headers?: Record<string, string>;
    }
  | {
      provider: "local";
      method: "POST";
      uploadPath: string;
    };

/**
 * Capture a delivery or return proof photo directly using the device camera.
 */
export async function captureDeliveryProofCamera(): Promise<ImagePicker.ImagePickerAsset | null> {
  const permission = await ImagePicker.requestCameraPermissionsAsync();
  if (!permission.granted) {
    throw new Error(
      "Camera permission is required to capture delivery proof photos. Please allow camera access in device settings.",
    );
  }

  const result = await ImagePicker.launchCameraAsync({
    cameraType: ImagePicker.CameraType.back,
    quality: 0.8,
    allowsEditing: false,
  });
  if (result.canceled) return null;
  return result.assets[0] ?? null;
}

/**
 * Pick an existing delivery or return proof image from the photo library/gallery.
 */
export async function pickDeliveryProofGallery(): Promise<ImagePicker.ImagePickerAsset | null> {
  const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) {
    throw new Error("Photo library permission is required to choose proof from gallery.");
  }

  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images"],
    quality: 0.8,
    allowsEditing: false,
  });
  if (result.canceled) return null;
  return result.assets[0] ?? null;
}

/**
 * Pick delivery proof via camera, gallery, or an interactive native choice prompt.
 */
export async function pickDeliveryProofImage(
  source: DeliveryProofSource = "prompt",
): Promise<ImagePicker.ImagePickerAsset | null> {
  if (source === "camera") {
    return captureDeliveryProofCamera();
  }
  if (source === "gallery") {
    return pickDeliveryProofGallery();
  }

  return new Promise((resolve, reject) => {
    Alert.alert(
      "Upload Delivery Proof",
      "Take a live photo of the package with the camera or choose an existing photo from the gallery.",
      [
        {
          text: "Take Photo (Camera)",
          onPress: () => {
            captureDeliveryProofCamera().then(resolve).catch(reject);
          },
        },
        {
          text: "Choose from Gallery",
          onPress: () => {
            pickDeliveryProofGallery().then(resolve).catch(reject);
          },
        },
        {
          text: "Cancel",
          style: "cancel",
          onPress: () => resolve(null),
        },
      ],
      {
        cancelable: true,
        onDismiss: () => resolve(null),
      },
    );
  });
}

export async function uploadDeliveryProofImage(
  auth: MobileAuthHeaders,
  uri: string,
  fileName?: string | null,
  purpose: DeliveryProofUploadPurpose = "DELIVERY_PROOF",
) {
  const token = await bearerTokenForUpload(auth);
  const name = fileName?.trim() || `delivery-proof-${Date.now()}.jpg`;
  const contentType = contentTypeFromName(name);
  const uploadRequest = await createProofUploadRequest(auth, {
    purpose,
    fileName: name,
    contentType,
    sizeBytes: await fileSizeBytes(uri),
  });

  if (uploadRequest.provider === "s3") {
    await putProofFile(uploadRequest.uploadUrl, uri, uploadRequest.headers ?? { "Content-Type": contentType });
    return { provider: "s3" as const, assetKey: uploadRequest.assetKey };
  }

  const form = new FormData();
  form.append("purpose", purpose);
  form.append("file", {
    uri,
    name,
    type: contentType,
  } as unknown as Blob);

  const response = await fetch(`${apiBaseUrl()}${uploadRequest.uploadPath}`, {
    method: "POST",
    headers: {
      Accept: "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: form,
  });

  if (!response.ok) {
    throw new MobileApiError(await uploadErrorMessage(response), response.status);
  }

  return (await response.json()) as ProofUploadResult;
}

async function createProofUploadRequest(
  auth: MobileAuthHeaders,
  payload: { purpose: DeliveryProofUploadPurpose; fileName: string; contentType: string; sizeBytes: number },
) {
  const token = await bearerTokenForUpload(auth);
  const response = await fetch(`${apiBaseUrl()}/storage/delivery-proof/upload-request`, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw new MobileApiError(await uploadErrorMessage(response), response.status);
  }

  return (await response.json()) as ProofUploadRequest;
}

async function putProofFile(url: string, uri: string, headers: Record<string, string>) {
  const FileSystem = await import("expo-file-system/legacy");
  const result = await FileSystem.uploadAsync(url, uri, {
    httpMethod: "PUT",
    uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
    headers,
  });
  if (result.status < 200 || result.status >= 300) {
    throw new MobileApiError("Proof upload failed. Please try again.", result.status);
  }
}

async function fileSizeBytes(uri: string) {
  const FileSystem = await import("expo-file-system/legacy");
  const info = await FileSystem.getInfoAsync(uri);
  if (info.exists && typeof info.size === "number" && Number.isFinite(info.size) && info.size > 0) {
    return Math.round(info.size);
  }
  throw new Error("Could not read selected proof image size.");
}

async function bearerTokenForUpload(auth: MobileAuthHeaders) {
  if (auth.getBearerToken) {
    return (await auth.getBearerToken({ skipCache: true })) ?? auth.bearerToken ?? null;
  }
  return auth.bearerToken ?? null;
}

function contentTypeFromName(fileName: string) {
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  return "image/jpeg";
}

async function uploadErrorMessage(response: Response) {
  const details = await response.json().catch(() => null);
  if (details && typeof details === "object" && "message" in details) {
    const message = (details as { message?: unknown }).message;
    if (typeof message === "string") return message;
    if (Array.isArray(message)) return message.join(", ");
  }
  return "Proof upload failed. Please try again.";
}
