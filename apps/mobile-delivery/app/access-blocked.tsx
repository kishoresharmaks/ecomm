import { useAuth } from "@clerk/clerk-expo";
import {
  CheckmarkCircle02Icon,
  DeliveryTruck01Icon,
  HelpCircleIcon,
  RefreshIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { useQueryClient } from "@tanstack/react-query";
import * as Linking from "expo-linking";
import { Stack } from "expo-router";
import { useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { mobileDeliveryAuthErrorMessage } from "../src/auth/mobile-delivery-auth-context";
import { Screen } from "../src/components/screen";
import { revokeCurrentDeliveryPushToken } from "../src/features/delivery/use-delivery-push-notifications";
import { webBaseUrl } from "../src/lib/api";

const colors = {
  primary: "#ED3500",
  primaryMuted: "#FFF4EF",
  navy: "#101828",
  navyLight: "#1D2939",
  ink: "#111827",
  body: "#475467",
  muted: "#667085",
  mutedLight: "#98A2B3",
  border: "#E4E7EC",
  surface: "#FFFFFF",
  softSurface: "#F8FAFC",
  bg: "#FFFCFB",
  success: "#0F8A5F",
  successLight: "#F0FDF4",
  warning: "#D97706",
  warningLight: "#FFFBEB",
  danger: "#D64545",
  dangerLight: "#FEF2F2",
};

export default function AccessBlockedScreen() {
  const { signOut } = useAuth();
  const queryClient = useQueryClient();
  const [signOutError, setSignOutError] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [checkingAccess, setCheckingAccess] = useState(false);

  const checkAccess = async () => {
    setCheckingAccess(true);
    try {
      await queryClient.refetchQueries({ queryKey: ["delivery-access"], type: "active" });
    } finally {
      setCheckingAccess(false);
    }
  };

  const handleSignOut = async () => {
    setSignOutError(null);
    setSigningOut(true);
    try {
      await revokeCurrentDeliveryPushToken();
      await signOut();
    } catch (error) {
      setSignOutError(mobileDeliveryAuthErrorMessage(error));
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <Screen onRefresh={checkAccess} refreshing={checkingAccess}>
      <Stack.Screen options={{ headerShown: false }} />

      <View style={styles.container}>
        {/* ─── Hero Icon & Badge ──────────────────────────── */}
        <View style={styles.heroCenter}>
          <View style={styles.iconPulseOuter}>
            <View style={styles.iconPulseInner}>
              <HugeiconsIcon icon={DeliveryTruck01Icon} size={36} color={colors.primary} strokeWidth={2.2} />
            </View>
          </View>

          <View style={styles.statusBadge}>
            <View style={styles.statusDot} />
            <Text style={styles.statusBadgeText}>UNDER OPERATIONAL REVIEW</Text>
          </View>

          <Text style={styles.title}>Delivery Partner Activation</Text>
          <Text style={styles.subtitle}>
            Your partner application is registered and currently being verified by 1HandIndia fleet dispatch.
          </Text>
        </View>

        {/* ─── Verification Progress Stepper ──────────────── */}
        <View style={styles.card}>
          <Text style={styles.cardHeaderTitle}>ACTIVATION ROADMAP</Text>

          {/* Step 1: Complete */}
          <View style={styles.stepRow}>
            <View style={[styles.stepDot, styles.stepDotDone]}>
              <HugeiconsIcon icon={CheckmarkCircle02Icon} size={16} color="#FFFFFF" strokeWidth={2.4} />
            </View>
            <View style={styles.stepContent}>
              <Text style={styles.stepTitle}>Account Profile Created</Text>
              <Text style={styles.stepDesc}>Login credentials and contact info registered.</Text>
            </View>
          </View>

          <View style={styles.stepLine} />

          {/* Step 2: In Progress */}
          <View style={styles.stepRow}>
            <View style={[styles.stepDot, styles.stepDotActive]}>
              <ActivityIndicator size="small" color={colors.warning} />
            </View>
            <View style={styles.stepContent}>
              <Text style={[styles.stepTitle, { color: colors.warning }]}>Document & Vehicle Verification</Text>
              <Text style={styles.stepDesc}>Operations verifying Driving License & local delivery zone.</Text>
            </View>
          </View>

          <View style={styles.stepLine} />

          {/* Step 3: Pending */}
          <View style={styles.stepRow}>
            <View style={[styles.stepDot, styles.stepDotPending]}>
              <Text style={styles.stepNumber}>3</Text>
            </View>
            <View style={styles.stepContent}>
              <Text style={[styles.stepTitle, { color: colors.muted }]}>Route & Order Assignments</Text>
              <Text style={styles.stepDesc}>Unlock live pickups, customer navigation, and daily payouts.</Text>
            </View>
          </View>
        </View>

        {/* ─── Information Note ───────────────────────────── */}
        <View style={styles.infoBox}>
          <HugeiconsIcon icon={HelpCircleIcon} size={20} color={colors.body} strokeWidth={2} />
          <Text style={styles.infoText}>
            Approval usually completes within 1-2 hours during business hours. Tap below once approved to enter your workspace.
          </Text>
        </View>

        {/* ─── Action Buttons ─────────────────────────────── */}
        <View style={styles.actions}>
          <Pressable
            accessibilityRole="button"
            disabled={checkingAccess}
            onPress={() => void checkAccess()}
            style={[styles.primaryButton, checkingAccess ? styles.buttonDisabled : null]}
          >
            {checkingAccess ? (
              <ActivityIndicator color="#FFFFFF" size="small" />
            ) : (
              <View style={styles.buttonInner}>
                <HugeiconsIcon icon={RefreshIcon} size={18} color="#FFFFFF" strokeWidth={2.2} />
                <Text style={styles.primaryButtonText}>Check Approval Status</Text>
              </View>
            )}
          </Pressable>

          <Pressable
            accessibilityRole="button"
            onPress={() => void Linking.openURL(`${webBaseUrl()}/delivery/register`)}
            style={styles.secondaryButton}
          >
            <Text style={styles.secondaryButtonText}>Review Application Details</Text>
          </Pressable>

          {signOutError ? (
            <View style={styles.errorBanner}>
              <Text style={styles.errorText}>{signOutError}</Text>
            </View>
          ) : null}

          <Pressable
            accessibilityRole="button"
            disabled={signingOut}
            onPress={() => void handleSignOut()}
            style={styles.signOutButton}
          >
            {signingOut ? (
              <ActivityIndicator color={colors.danger} size="small" />
            ) : (
              <Text style={styles.signOutButtonText}>Sign out / Switch account</Text>
            )}
          </Pressable>
        </View>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 20,
    paddingHorizontal: 20,
    paddingTop: 24,
  },
  heroCenter: {
    alignItems: "center",
    gap: 8,
  },
  iconPulseOuter: {
    alignItems: "center",
    backgroundColor: colors.primaryMuted,
    borderRadius: 999,
    height: 80,
    justifyContent: "center",
    marginBottom: 8,
    width: 80,
  },
  iconPulseInner: {
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    borderColor: "#FFD4C2",
    borderRadius: 999,
    borderWidth: 2,
    height: 60,
    justifyContent: "center",
    width: 60,
  },
  statusBadge: {
    alignItems: "center",
    backgroundColor: colors.warningLight,
    borderColor: "#FDE68A",
    borderRadius: 999,
    borderWidth: 1,
    flexDirection: "row",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  statusDot: {
    backgroundColor: colors.warning,
    borderRadius: 999,
    height: 7,
    width: 7,
  },
  statusBadgeText: {
    color: colors.warning,
    fontSize: 11,
    fontWeight: "900",
    letterSpacing: 0.6,
  },
  title: {
    color: colors.navy,
    fontSize: 24,
    fontWeight: "900",
    letterSpacing: -0.3,
    textAlign: "center",
  },
  subtitle: {
    color: colors.body,
    fontSize: 14,
    fontWeight: "500",
    lineHeight: 20,
    textAlign: "center",
  },
  card: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: 18,
    borderWidth: 1,
    padding: 20,
    shadowColor: "#0F172A",
    shadowOffset: { height: 4, width: 0 },
    shadowOpacity: 0.04,
    shadowRadius: 14,
  },
  cardHeaderTitle: {
    color: colors.muted,
    fontSize: 11,
    fontWeight: "900",
    letterSpacing: 0.6,
    marginBottom: 16,
  },
  stepRow: {
    alignItems: "flex-start",
    flexDirection: "row",
    gap: 14,
  },
  stepDot: {
    alignItems: "center",
    borderRadius: 999,
    height: 28,
    justifyContent: "center",
    width: 28,
  },
  stepDotDone: {
    backgroundColor: colors.success,
  },
  stepDotActive: {
    backgroundColor: colors.warningLight,
    borderColor: colors.warning,
    borderWidth: 2,
  },
  stepDotPending: {
    backgroundColor: "#F1F5F9",
    borderColor: colors.border,
    borderWidth: 1,
  },
  stepNumber: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: "800",
  },
  stepLine: {
    backgroundColor: colors.border,
    height: 20,
    marginLeft: 13,
    marginVertical: 4,
    width: 2,
  },
  stepContent: {
    flex: 1,
    gap: 2,
  },
  stepTitle: {
    color: colors.navy,
    fontSize: 14,
    fontWeight: "800",
  },
  stepDesc: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: "500",
    lineHeight: 16,
  },
  infoBox: {
    alignItems: "flex-start",
    backgroundColor: colors.softSurface,
    borderColor: colors.border,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: "row",
    gap: 10,
    padding: 14,
  },
  infoText: {
    color: colors.body,
    flex: 1,
    fontSize: 12,
    fontWeight: "500",
    lineHeight: 18,
  },
  actions: {
    gap: 12,
    marginTop: 4,
  },
  primaryButton: {
    alignItems: "center",
    backgroundColor: colors.primary,
    borderRadius: 12,
    height: 52,
    justifyContent: "center",
    shadowColor: colors.primary,
    shadowOffset: { height: 6, width: 0 },
    shadowOpacity: 0.22,
    shadowRadius: 12,
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  buttonInner: {
    alignItems: "center",
    flexDirection: "row",
    gap: 8,
  },
  primaryButtonText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontWeight: "900",
  },
  secondaryButton: {
    alignItems: "center",
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: 12,
    borderWidth: 1.5,
    height: 50,
    justifyContent: "center",
  },
  secondaryButtonText: {
    color: colors.navy,
    fontSize: 14,
    fontWeight: "800",
  },
  signOutButton: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 10,
  },
  signOutButtonText: {
    color: colors.danger,
    fontSize: 13,
    fontWeight: "800",
  },
  errorBanner: {
    backgroundColor: colors.dangerLight,
    borderColor: "#FECACA",
    borderRadius: 10,
    borderWidth: 1,
    padding: 10,
  },
  errorText: {
    color: colors.danger,
    fontSize: 12,
    fontWeight: "700",
    textAlign: "center",
  },
});
