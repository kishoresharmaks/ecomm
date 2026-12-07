import { ClerkProvider, useAuth } from "@clerk/clerk-expo";
import { focusManager, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { Stack, useRouter, useSegments } from "expo-router";
import * as SecureStore from "expo-secure-store";
import { StatusBar } from "expo-status-bar";
import { useEffect, useMemo, useRef } from "react";
import { AppState, Linking, StyleSheet, Text, View } from "react-native";
import { MobileDeliveryAuthProvider, useMobileDeliveryAuth } from "../src/auth/mobile-delivery-auth-context";
import { Button, Card, Screen } from "../src/components/screen";
import { getDeliveryAccess } from "../src/features/delivery/delivery-api";
import { useDeliveryPushNotifications } from "../src/features/delivery/use-delivery-push-notifications";
import { deliveryVersionGate } from "../src/features/delivery/version-gate";
import { createQueryClient } from "../src/lib/query-client";
import { initMobileTelemetry, withMobileTelemetry } from "../src/lib/mobile-telemetry";

initMobileTelemetry();

const tokenCache = {
  async getToken(key: string) {
    return safeSecureStoreGet(key);
  },
  async saveToken(key: string, value: string) {
    return safeSecureStoreSet(key, value);
  },
};

const clerkPublishableKey = process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY?.trim();

function RootLayout() {
  const queryClient = useMemo(() => createQueryClient(), []);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (status) => {
      focusManager.setFocused(status === "active");
    });
    return () => subscription.remove();
  }, []);

  // No hardcoded fallback key: a missing env var must fail loudly at build
  // time instead of silently masking a misconfigured environment.
  if (!clerkPublishableKey) {
    return (
      <Screen>
        <Card>
          <Text style={{ color: "#123A5A", fontSize: 20, fontWeight: "900" }}>Configuration required</Text>
          <Text style={{ color: "#6B7280" }}>
            EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY is not set for this build. Add it to the build environment and rebuild.
          </Text>
        </Card>
      </Screen>
    );
  }

  return (
    <ClerkProvider publishableKey={clerkPublishableKey} tokenCache={tokenCache}>
      <QueryClientProvider client={queryClient}>
        <MobileDeliveryAuthProvider>
          <StatusBar style="dark" />
          <DeliveryRouteGate />
        </MobileDeliveryAuthProvider>
      </QueryClientProvider>
    </ClerkProvider>
  );
}

function DeliveryRouteGate() {
  const versionGate = deliveryVersionGate();
  const auth = useMobileDeliveryAuth();
  const clerkAuth = useAuth();
  const segments = useSegments();
  const router = useRouter();
  const lastRedirectTargetRef = useRef<string | null>(null);

  const rootSegment = String(segments[0] ?? "");
  const isAuthRoute = rootSegment === "auth";
  const isSsoCallbackRoute = rootSegment === "sso-callback";
  const isPublicAuthRoute = isAuthRoute || isSsoCallbackRoute;
  const isAccessBlockedRoute = segments[0] === "access-blocked";

  const accessQuery = useQuery({
    queryKey: ["delivery-access", auth.authKey],
    queryFn: () => getDeliveryAccess(auth.authHeaders),
    enabled: auth.enabled,
    retry: false,
  });

  // Registers this device for pushes once the partner is signed in and synced.
  // Approval gating happens server-side: assignment pushes only target the
  // partner the order/return is assigned to.
  useDeliveryPushNotifications({
    ...auth,
    enabled: auth.enabled && accessQuery.data?.isDeliveryPartner === true,
  });

  // ─── Navigation guard ────────────────────────────────────────────────────
  // IMPORTANT: Never render <Redirect> conditionally inside a component that
  // also calls useSegments(). Doing so creates a loop:
  //   Redirect → nav state change → useSegments() new ref → re-render → Redirect …
  // Instead, perform all redirects imperatively inside a useEffect.
  useEffect(() => {
    let target: string | null = null;

    if (auth.status === "signed-out" && !isPublicAuthRoute) {
      target = "/auth/sign-in";
    } else if ((auth.status === "error" || clerkAuth.isSignedIn === false) && !isPublicAuthRoute) {
      target = "/auth/sign-in";
    } else if (
      auth.enabled &&
      accessQuery.isSuccess &&
      !accessQuery.data.isDeliveryPartner &&
      !isAccessBlockedRoute
    ) {
      target = "/access-blocked";
    } else if (
      auth.enabled &&
      accessQuery.isSuccess &&
      accessQuery.data.isDeliveryPartner &&
      (isAccessBlockedRoute || isPublicAuthRoute)
    ) {
      target = "/(tabs)";
    }

    // Dedupe by destination instead of a time window: repeated effect runs for
    // the same target are no-ops, but a different required redirect fires
    // immediately, and there is no timer to leak on unmount.
    if (!target) {
      lastRedirectTargetRef.current = null;
      return;
    }
    if (lastRedirectTargetRef.current === target) return;
    lastRedirectTargetRef.current = target;
    router.replace(target as Parameters<typeof router.replace>[0]);
  }, [
    auth.status,
    auth.enabled,
    clerkAuth.isSignedIn,
    isPublicAuthRoute,
    isAccessBlockedRoute,
    accessQuery.isSuccess,
    accessQuery.data?.isDeliveryPartner,
    router,
  ]);

  // Overlay states that appear over the permanently mounted Stack
  // Keeping Stack mounted avoids unhandled fragment/navigator teardown during transition
  const isVersionBlocked = versionGate.status === "blocked";
  const isWorkspacePreparing = !isPublicAuthRoute && !isAccessBlockedRoute && (auth.status === "loading" || auth.status === "syncing");
  const isAccessChecking = auth.enabled && accessQuery.isLoading && !isPublicAuthRoute && !isAccessBlockedRoute;
  const isAccessError = auth.enabled && accessQuery.isError && !isPublicAuthRoute && !isAccessBlockedRoute;

  return (
    <View style={layoutStyles.container}>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="auth/sign-in" />
        <Stack.Screen name="sso-callback" />
        <Stack.Screen name="access-blocked" />
        <Stack.Screen name="account-privacy" />
        <Stack.Screen name="orders/[orderNumber]" />
        <Stack.Screen name="returns/[requestNumber]" />
      </Stack>

      {isVersionBlocked ? (
        <View style={StyleSheet.absoluteFill}>
          <Screen>
            <Card>
              <Text style={{ color: "#123A5A", fontSize: 24, fontWeight: "900" }}>Update required</Text>
              <Text style={{ color: "#6B7280", fontSize: 14, lineHeight: 20 }}>
                This delivery build is no longer supported. Install the latest app before continuing.
              </Text>
              <Text style={{ color: "#6B7280", fontSize: 12 }}>
                Current build {versionGate.currentVersionCode} / required {versionGate.minimumVersionCode}
              </Text>
              <Button title="Open update page" onPress={() => void Linking.openURL(versionGate.updateUrl)} />
            </Card>
          </Screen>
        </View>
      ) : null}

      {!isVersionBlocked && isWorkspacePreparing ? (
        <View style={StyleSheet.absoluteFill}>
          <LoadingMessage message="Preparing delivery workspace..." />
        </View>
      ) : null}

      {!isVersionBlocked && !isWorkspacePreparing && isAccessChecking ? (
        <View style={StyleSheet.absoluteFill}>
          <LoadingMessage message="Checking delivery partner approval..." />
        </View>
      ) : null}

      {!isVersionBlocked && !isWorkspacePreparing && isAccessError ? (
        <View style={StyleSheet.absoluteFill}>
          <Screen>
            <Card>
              <Text style={{ color: "#123A5A", fontSize: 20, fontWeight: "900" }}>Could not verify access</Text>
              <Text style={{ color: "#6B7280" }}>
                {accessQuery.error instanceof Error
                  ? accessQuery.error.message
                  : "We could not check your delivery partner approval. Check your connection and retry."}
              </Text>
              <Button title="Retry" onPress={() => void accessQuery.refetch()} />
            </Card>
          </Screen>
        </View>
      ) : null}
    </View>
  );
}

function LoadingMessage({ message }: { message: string }) {
  return (
    <Screen>
      <Card>
        <Text style={{ color: "#123A5A", fontSize: 20, fontWeight: "900" }}>{message}</Text>
        <Text style={{ color: "#6B7280" }}>This should only take a moment.</Text>
      </Card>
    </Screen>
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
