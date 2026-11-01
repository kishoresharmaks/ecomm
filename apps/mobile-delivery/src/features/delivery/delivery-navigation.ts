import { Linking, Platform } from "react-native";

export type Coordinates = {
  latitude: number;
  longitude: number;
};

export function fallbackMapsDirectionsUrl(coordinates: Coordinates): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${coordinates.latitude},${coordinates.longitude}`;
}

export function googleMapsDirectionsUrl(coordinates: Coordinates): string {
  if (Platform.OS === "android") {
    return `google.navigation:q=${coordinates.latitude},${coordinates.longitude}`;
  }
  if (Platform.OS === "ios") {
    return `maps://?daddr=${coordinates.latitude},${coordinates.longitude}`;
  }
  return fallbackMapsDirectionsUrl(coordinates);
}

export function googleMapsSearchUrl(coordinates: Coordinates): string {
  return `https://www.google.com/maps/search/?api=1&query=${coordinates.latitude},${coordinates.longitude}`;
}

export function googleMapsAddressSearchUrl(addressText: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(addressText)}`;
}

export async function openDirectionsUrl(
  primaryUrl: string,
  fallbackUrl?: string | null,
): Promise<void> {
  try {
    await Linking.openURL(primaryUrl);
  } catch {
    if (fallbackUrl && fallbackUrl !== primaryUrl) {
      try {
        await Linking.openURL(fallbackUrl);
      } catch {
        // Fallback open failed; suppress unhandled rejection
      }
    }
  }
}
