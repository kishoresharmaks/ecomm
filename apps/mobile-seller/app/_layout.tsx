import { ClerkProvider } from "@clerk/clerk-expo";
import { QueryClientProvider } from "@tanstack/react-query";
import { Stack, useRouter, useSegments } from "expo-router";
import * as SecureStore from "expo-secure-store";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect, useMemo, useRef } from "react";
import { StyleSheet, View } from "react-native";
import { MobileSellerAuthProvider, useMobileSellerAuth } from "../src/auth/mobile-seller-auth-context";
import { LoadingState } from "../src/components/screen";
import { useSellerPushNotifications } from "../src/features/seller/use-seller-push-notifications";
import { initMobileTelemetry, withMobileTelemetry } from "../src/lib/mobile-telemetry";
import { createQueryClient } from "../src/lib/query-client";

SplashScreen.preventAutoHideAsync();

initMobileTelemetry();

const tokenCache = {
  async getToken(key: string) {
    return safeSecureStoreGet(key);
  },
  async saveToken(key: string, value: string) {
    return safeSecureStoreSet(key, value);
  },
};

const clerkPublishableKey = process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY?.trim() || "";

function RootLayout() {
  const queryClient = useMemo(() => createQueryClient(), []);

  return (
    <ClerkProvider publishableKey={clerkPublishableKey} tokenCache={tokenCache}>
      <QueryClientProvider client={queryClient}>
        <MobileSellerAuthProvider>
          <StatusBar style="dark" />
          <SellerRouteGate />
        </MobileSellerAuthProvider>
      </QueryClientProvider>
    </ClerkProvider>
  );
}

function SellerRouteGate() {
  const auth = useMobileSellerAuth();
  const router = useRouter();
  const segments = useSegments();
  const rootSegment = String(segments[0] ?? "");
  const isAuthRoute = rootSegment === "auth";
  const isSsoCallbackRoute = rootSegment === "sso-callback";
  const isPublicAuthRoute = isAuthRoute || isSsoCallbackRoute;
  useSellerPushNotifications(auth);

  const lastRedirectTargetRef = useRef<string | null>(null);

  useEffect(() => {
    let target: string | null = null;
    if (auth.status === "signed-out" || auth.status === "error") {
      if (!isPublicAuthRoute) {
        target = "/auth/sign-in";
      }
    } else if (auth.status === "ready") {
      if (isPublicAuthRoute) {
        target = "/(tabs)";
      }
    }

    if (!target) {
      lastRedirectTargetRef.current = null;
      return;
    }
    if (lastRedirectTargetRef.current === target) return;
    lastRedirectTargetRef.current = target;
    router.replace(target as Parameters<typeof router.replace>[0]);
  }, [auth.status, isPublicAuthRoute, router]);

  useEffect(() => {
    if (auth.status !== "loading") {
      void SplashScreen.hideAsync().catch(() => {});
    }
  }, [auth.status]);

  const isWorkspacePreparing = !isPublicAuthRoute && (auth.status === "loading" || auth.status === "syncing");

  return (
    <View style={layoutStyles.container}>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="auth/sign-in" />
        <Stack.Screen name="sso-callback" />
        <Stack.Screen name="products/new" />
        <Stack.Screen name="products/new-comprehensive" />
        <Stack.Screen name="products/[id]" />
        <Stack.Screen name="products/detail/[id]" />
        <Stack.Screen name="services/new" />
        <Stack.Screen name="services/[id]" />
        <Stack.Screen name="service-bookings/[bookingNumber]" />
        <Stack.Screen name="service-calendar" />
        <Stack.Screen name="account-privacy" />
        <Stack.Screen name="orders/[orderNumber]" />
        <Stack.Screen name="b2b-enquiries/index" />
        <Stack.Screen name="b2b-enquiries/[id]" />
        <Stack.Screen name="b2b-orders/index" />
        <Stack.Screen name="b2b-orders/[orderNumber]" />
        <Stack.Screen name="coupons/index" />
        <Stack.Screen name="deals/index" />
        <Stack.Screen name="deals/[id]" />
        <Stack.Screen name="returns/index" />
        <Stack.Screen name="returns/[requestNumber]" />
        <Stack.Screen name="reviews/index" />
        <Stack.Screen name="subscription/index" />
      </Stack>

      {isWorkspacePreparing ? (
        <View style={StyleSheet.absoluteFill}>
          <LoadingState message="Preparing seller workspace..." />
        </View>
      ) : null}
    </View>
  );
}

async function safeSecureStoreGet(key: string) {
  if (!isValidSecureStoreKey(key)) {
    return null;
  }

  try {
    return await SecureStore.getItemAsync(key);
  } catch {
    return null;
  }
}

async function safeSecureStoreSet(key: string, value: string) {
  if (!isValidSecureStoreKey(key)) {
    return;
  }

  try {
    await SecureStore.setItemAsync(key, value);
  } catch {
    // Clerk can recover by requesting a fresh session token.
  }
}

function isValidSecureStoreKey(key: string) {
  return /^[A-Za-z0-9._-]+$/.test(key);
}

const layoutStyles = StyleSheet.create({
  container: {
    flex: 1,
  },
});

export default withMobileTelemetry(RootLayout);
