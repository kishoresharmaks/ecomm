import { useAuth, useSignIn, useSSO } from "@clerk/clerk-expo";
import {
  ArrowRight01Icon,
  CheckmarkCircle02Icon,
  DeliveryTruck01Icon,
  LockPasswordIcon,
  Mail01Icon,
  ViewIcon,
  ViewOffSlashIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react-native";
import * as Linking from "expo-linking";
import { Stack } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import Svg, { Path } from "react-native-svg";
import {
  canResendSecondFactor,
  preferredSecondFactor,
  secondFactorAttemptParams,
  secondFactorKey,
  secondFactorOptions,
  secondFactorPrepareParams,
  type SecondFactorOption,
  type SupportedSecondFactor,
} from "../../src/auth/clerk-second-factor";
import { mobileDeliveryAuthErrorMessage, useMobileDeliveryAuth } from "../../src/auth/mobile-delivery-auth-context";
import { revokeCurrentDeliveryPushToken } from "../../src/features/delivery/use-delivery-push-notifications";
import { webBaseUrl } from "../../src/lib/api";

WebBrowser.maybeCompleteAuthSession();

function GoogleIcon({ size = 20 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
        fill="#4285F4"
      />
      <Path
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
        fill="#34A853"
      />
      <Path
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
        fill="#FBBC05"
      />
      <Path
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
        fill="#EA4335"
      />
    </Svg>
  );
}

const colors = {
  primary: "#ED3500",
  primaryDark: "#C92A00",
  primaryLight: "#FF6B42",
  primaryMuted: "#FFF4EF",
  navy: "#101828",
  navyLight: "#1D2939",
  ink: "#111827",
  body: "#475467",
  muted: "#667085",
  mutedLight: "#98A2B3",
  border: "#E4E7EC",
  borderActive: "#ED3500",
  surface: "#FFFFFF",
  softSurface: "#F8FAFC",
  bg: "#FFFCFB",
  success: "#0F8A5F",
  successLight: "#F0FDF4",
  danger: "#D64545",
  dangerLight: "#FEF2F2",
  warning: "#D97706",
  warningLight: "#FFFBEB",
};

type ClerkSignInResource = {
  status?: string | null;
  createdSessionId?: string | null;
  supportedSecondFactors?: SupportedSecondFactor[] | null;
  prepareSecondFactor: (params: Record<string, unknown>) => Promise<ClerkSignInResource>;
  attemptSecondFactor: (params: Record<string, unknown>) => Promise<ClerkSignInResource>;
};

export default function DeliverySignInScreen() {
  const deliveryAuth = useMobileDeliveryAuth();
  const { isSignedIn, signOut } = useAuth();
  const signIn = useSignIn();
  const { startSSOFlow } = useSSO();

  const [authMode, setAuthMode] = useState<"sign-in" | "register">("sign-in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [focusedInput, setFocusedInput] = useState<"email" | "password" | "code" | null>(null);

  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<"email" | "google" | "sign-out" | null>(null);
  const [availableSecondFactors, setAvailableSecondFactors] = useState<SecondFactorOption[]>([]);
  const [selectedSecondFactor, setSelectedSecondFactor] = useState<SecondFactorOption | null>(null);

  const clerkPublishableKey = process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY?.trim();
  const hasClerkKey = Boolean(clerkPublishableKey);
  const verificationMode = selectedSecondFactor !== null;

  async function activateSession(resource: ClerkSignInResource) {
    if (!resource.createdSessionId || !signIn.setActive) {
      return false;
    }

    await signIn.setActive({ session: resource.createdSessionId });
    return true;
  }

  async function prepareSecondFactor(resource: ClerkSignInResource, option: SecondFactorOption) {
    const params = secondFactorPrepareParams(option);
    if (params) {
      await resource.prepareSecondFactor(params);
    }
  }

  async function beginSecondFactor(resource: ClerkSignInResource) {
    const options = secondFactorOptions(resource.supportedSecondFactors);
    const preferred = preferredSecondFactor(options);
    if (!preferred) {
      setError("This account requires a verification method that is not supported in the app. Contact support for help.");
      return;
    }

    await prepareSecondFactor(resource, preferred);
    setAvailableSecondFactors(options);
    setSelectedSecondFactor(preferred);
    setCode("");
    setNotice(secondFactorNotice(preferred));
  }

  async function continueSignIn(resource: ClerkSignInResource) {
    if (await activateSession(resource)) {
      return;
    }
    if (resource.status === "needs_second_factor") {
      await beginSecondFactor(resource);
      setBusy(null);
      return;
    }

    setError(
      resource.status === "needs_new_password"
        ? "This account requires a new password before sign in. Reset the password and try again."
        : "Sign in could not be completed. Please try again.",
    );
    setBusy(null);
  }

  async function handleSignIn() {
    if (!signIn.isLoaded) return;
    setError(null);
    setNotice(null);
    setBusy("email");
    try {
      const result = await signIn.signIn.create({ identifier: email.trim(), password });
      await continueSignIn(result as unknown as ClerkSignInResource);
    } catch (caught) {
      setError(mobileDeliveryAuthErrorMessage(caught));
      setBusy(null);
    }
  }

  async function handleSecondFactor() {
    if (!signIn.isLoaded || !selectedSecondFactor) {
      return;
    }
    if (!code.trim()) {
      setError(selectedSecondFactor.strategy === "backup_code" ? "Enter a backup code." : "Enter the verification code.");
      return;
    }

    setError(null);
    setNotice(null);
    setBusy("email");
    try {
      const resource = await (signIn.signIn as unknown as ClerkSignInResource).attemptSecondFactor(
        secondFactorAttemptParams(selectedSecondFactor, code),
      );
      await continueSignIn(resource);
    } catch (caught) {
      setError(mobileDeliveryAuthErrorMessage(caught));
      setBusy(null);
    }
  }

  async function selectSecondFactor(option: SecondFactorOption) {
    if (
      !signIn.isLoaded
      || (selectedSecondFactor && secondFactorKey(option) === secondFactorKey(selectedSecondFactor))
    ) {
      return;
    }

    setError(null);
    setNotice(null);
    setBusy("email");
    try {
      await prepareSecondFactor(signIn.signIn as unknown as ClerkSignInResource, option);
      setSelectedSecondFactor(option);
      setCode("");
      setNotice(secondFactorNotice(option));
    } catch (caught) {
      setError(mobileDeliveryAuthErrorMessage(caught));
    } finally {
      setBusy(null);
    }
  }

  async function resendSecondFactor() {
    if (!signIn.isLoaded || !selectedSecondFactor || !canResendSecondFactor(selectedSecondFactor)) {
      return;
    }

    setError(null);
    setNotice(null);
    setBusy("email");
    try {
      await prepareSecondFactor(signIn.signIn as unknown as ClerkSignInResource, selectedSecondFactor);
      setNotice(secondFactorNotice(selectedSecondFactor, true));
    } catch (caught) {
      setError(mobileDeliveryAuthErrorMessage(caught));
    } finally {
      setBusy(null);
    }
  }

  function returnToSignIn() {
    setCode("");
    setError(null);
    setNotice(null);
    setAvailableSecondFactors([]);
    setSelectedSecondFactor(null);
  }

  async function handleGoogleSignIn() {
    if (!hasClerkKey) {
      setError("Clerk publishable key is missing.");
      return;
    }
    setError(null);
    setBusy("google");
    try {
      const result = await startSSOFlow({
        strategy: "oauth_google",
        redirectUrl: Linking.createURL("sso-callback"),
      });
      if (result.createdSessionId && result.setActive) {
        await result.setActive({ session: result.createdSessionId });
        return;
      }
      if (result.authSessionResult?.type === "cancel") setError("Google sign in was cancelled.");
      else setError("Google sign in could not be completed.");
    } catch (caught) {
      setError(mobileDeliveryAuthErrorMessage(caught));
    } finally {
      setBusy(null);
    }
  }

  async function handleSignOut() {
    setError(null);
    setBusy("sign-out");
    try {
      await revokeCurrentDeliveryPushToken();
      await signOut();
    } catch (caught) {
      setError(mobileDeliveryAuthErrorMessage(caught));
    } finally {
      setBusy(null);
    }
  }

  function openRegistration() {
    void Linking.openURL(`${webBaseUrl()}/delivery/register`);
  }

  if (isSignedIn) {
    return (
      <View style={styles.signedInContainer}>
        <Stack.Screen options={{ headerShown: false }} />
        <View style={styles.brandBadge}>
          <HugeiconsIcon icon={DeliveryTruck01Icon} size={32} color="#FFFFFF" strokeWidth={2.2} />
        </View>
        <ActivityIndicator color={colors.primary} size="large" style={{ marginTop: 24, marginBottom: 16 }} />
        <Text style={[styles.heroTitle, { textAlign: "center", marginBottom: 8 }]}>
          Signing in to Delivery Hub
        </Text>
        <Text style={[styles.heroSubtitle, { textAlign: "center", marginBottom: 24 }]}>
          {deliveryAuth.error ?? "Preparing your workspace and verifying partner access..."}
        </Text>
        {deliveryAuth.error ? (
          <View style={{ flexDirection: "row", gap: 12 }}>
            <Pressable
              onPress={deliveryAuth.refresh}
              style={[styles.pillButton, { borderColor: colors.border, backgroundColor: colors.surface }]}
            >
              <Text style={styles.pillButtonText}>Retry</Text>
            </Pressable>
            <Pressable
              onPress={handleSignOut}
              disabled={busy === "sign-out"}
              style={[styles.pillButton, { borderColor: colors.danger, backgroundColor: colors.dangerLight }]}
            >
              {busy === "sign-out" ? (
                <ActivityIndicator color={colors.danger} size="small" />
              ) : (
                <Text style={[styles.pillButtonText, { color: colors.danger }]}>Sign out</Text>
              )}
            </Pressable>
          </View>
        ) : null}
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      style={{ backgroundColor: colors.bg, flex: 1 }}
    >
      <Stack.Screen options={{ headerShown: false }} />

      <ScrollView
        automaticallyAdjustKeyboardInsets
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* ─── Brand & Header Area ────────────────────────── */}
        <View style={styles.headerArea}>
          <View style={styles.brandRow}>
            <View style={styles.brandBadge}>
              <HugeiconsIcon icon={DeliveryTruck01Icon} size={30} color="#FFFFFF" strokeWidth={2.3} />
            </View>
            <View style={styles.brandBadgeTag}>
              <View style={styles.brandDot} />
              <Text style={styles.brandTagText}>LOGISTICS HUB</Text>
            </View>
          </View>

          <Text style={styles.heroTitle}>
            {verificationMode ? "Verify identity" : "1HandIndia Delivery"}
          </Text>
          <Text style={styles.heroSubtitle}>
            {verificationMode
              ? secondFactorInstruction(selectedSecondFactor)
              : "Enterprise workspace for delivery partners, route pickups, and real-time handovers."}
          </Text>
        </View>

        {/* ─── Mode Switcher (Sign in vs Register) ───────── */}
        {!verificationMode ? (
          <View style={styles.segmentedContainer}>
            <Pressable
              onPress={() => {
                setAuthMode("sign-in");
                setError(null);
              }}
              style={[styles.segmentTab, authMode === "sign-in" ? styles.segmentTabActive : null]}
            >
              <Text style={[styles.segmentTabText, authMode === "sign-in" ? styles.segmentTabTextActive : null]}>
                Sign In
              </Text>
            </Pressable>
            <Pressable
              onPress={() => {
                setAuthMode("register");
                setError(null);
              }}
              style={[styles.segmentTab, authMode === "register" ? styles.segmentTabActive : null]}
            >
              <Text style={[styles.segmentTabText, authMode === "register" ? styles.segmentTabTextActive : null]}>
                Register & Apply
              </Text>
            </Pressable>
          </View>
        ) : null}

        {/* ─── Setup Warning Banner ──────────────────────── */}
        {!hasClerkKey ? (
          <View style={styles.warningCard}>
            <Text style={styles.warningTitle}>Configuration required</Text>
            <Text style={styles.warningText}>Set EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY to enable partner login.</Text>
          </View>
        ) : null}

        {/* ─── MODE: SIGN IN ─────────────────────────────── */}
        {authMode === "sign-in" ? (
          <View style={styles.cardContainer}>
            <View style={styles.cardHeader}>
              <Text style={styles.cardTitle}>
                {verificationMode ? "Two-Factor Verification" : "Partner Account Sign In"}
              </Text>
              <Text style={styles.cardSubtitle}>
                {verificationMode ? "Enter the verification code" : "Enter your registered partner credentials"}
              </Text>
            </View>

            {verificationMode ? (
              <>
                {availableSecondFactors.length > 1 ? (
                  <View style={styles.factorSection}>
                    <Text style={styles.fieldLabel}>Verification method</Text>
                    {availableSecondFactors.map((factor) => {
                      const active = selectedSecondFactor
                        ? secondFactorKey(factor) === secondFactorKey(selectedSecondFactor)
                        : false;
                      return (
                        <Pressable
                          accessibilityRole="radio"
                          accessibilityState={{ checked: active }}
                          disabled={busy !== null}
                          key={secondFactorKey(factor)}
                          onPress={() => void selectSecondFactor(factor)}
                          style={[styles.factorButton, active ? styles.factorButtonActive : null]}
                        >
                          <Text style={[styles.factorButtonText, active ? styles.factorButtonTextActive : null]}>
                            {factor.label}
                          </Text>
                          {factor.destination ? <Text style={styles.factorDestination}>{factor.destination}</Text> : null}
                        </Pressable>
                      );
                    })}
                  </View>
                ) : null}

                <View style={styles.fieldGroup}>
                  <Text style={styles.fieldLabel}>
                    {selectedSecondFactor?.strategy === "backup_code" ? "Backup code" : "6-Digit code"}
                  </Text>
                  <View style={[styles.inputWrapper, focusedInput === "code" ? styles.inputWrapperFocused : null]}>
                    <TextInput
                      accessibilityLabel="Verification code"
                      autoCapitalize="none"
                      autoComplete="one-time-code"
                      keyboardType={selectedSecondFactor?.strategy === "backup_code" ? "default" : "number-pad"}
                      maxLength={selectedSecondFactor?.strategy === "backup_code" ? 32 : 6}
                      onBlur={() => setFocusedInput(null)}
                      onFocus={() => setFocusedInput("code")}
                      onChangeText={(value) => setCode(
                        selectedSecondFactor?.strategy === "backup_code" ? value : value.replace(/\D/g, ""),
                      )}
                      placeholder={selectedSecondFactor?.strategy === "backup_code" ? "Enter backup code" : "000000"}
                      placeholderTextColor={colors.mutedLight}
                      selectionColor={colors.primary}
                      style={[styles.inputField, { flex: 1, letterSpacing: 4, fontWeight: "800" }]}
                      textContentType="oneTimeCode"
                      value={code}
                    />
                  </View>
                </View>
              </>
            ) : null}

            {/* Email Field */}
            <View style={[styles.fieldGroup, verificationMode ? styles.hidden : null]}>
              <Text style={styles.fieldLabel}>Registered Email or Phone</Text>
              <View style={[styles.inputWrapper, focusedInput === "email" ? styles.inputWrapperFocused : null]}>
                <View style={styles.inputIconBox}>
                  <HugeiconsIcon icon={Mail01Icon} size={18} color={focusedInput === "email" ? colors.primary : colors.muted} strokeWidth={2} />
                </View>
                <TextInput
                  autoCapitalize="none"
                  autoComplete="email"
                  editable={busy === null}
                  keyboardType="email-address"
                  onBlur={() => setFocusedInput(null)}
                  onFocus={() => setFocusedInput("email")}
                  placeholder="partner@example.com"
                  placeholderTextColor={colors.mutedLight}
                  selectionColor={colors.primary}
                  style={styles.inputField}
                  value={email}
                  onChangeText={setEmail}
                />
              </View>
            </View>

            {/* Password Field */}
            <View style={[styles.fieldGroup, verificationMode ? styles.hidden : null]}>
              <Text style={styles.fieldLabel}>Password</Text>
              <View style={[styles.inputWrapper, focusedInput === "password" ? styles.inputWrapperFocused : null]}>
                <View style={styles.inputIconBox}>
                  <HugeiconsIcon icon={LockPasswordIcon} size={18} color={focusedInput === "password" ? colors.primary : colors.muted} strokeWidth={2} />
                </View>
                <TextInput
                  editable={busy === null}
                  onBlur={() => setFocusedInput(null)}
                  onFocus={() => setFocusedInput("password")}
                  placeholder="Enter your secret password"
                  placeholderTextColor={colors.mutedLight}
                  secureTextEntry={!showPassword}
                  selectionColor={colors.primary}
                  style={styles.inputField}
                  value={password}
                  onChangeText={setPassword}
                />
                <Pressable
                  onPress={() => setShowPassword(!showPassword)}
                  style={styles.eyeToggle}
                  hitSlop={8}
                >
                  <HugeiconsIcon
                    icon={showPassword ? ViewOffSlashIcon : ViewIcon}
                    size={20}
                    color={colors.muted}
                    strokeWidth={1.8}
                  />
                </Pressable>
              </View>
            </View>

            {/* Notice banner */}
            {notice ? (
              <View style={styles.noticeBanner}>
                <Text style={styles.noticeText}>{notice}</Text>
              </View>
            ) : null}

            {/* Error banner */}
            {error ? (
              <View style={styles.errorBanner}>
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}

            {/* Sign in Button */}
            <Pressable
              onPress={verificationMode ? handleSecondFactor : handleSignIn}
              disabled={verificationMode ? !code.trim() || busy !== null : !email.trim() || !password || busy !== null}
              style={[
                styles.primaryButton,
                (verificationMode ? !code.trim() || busy !== null : !email.trim() || !password || busy !== null)
                  ? styles.primaryButtonDisabled
                  : null,
              ]}
            >
              {busy === "email" ? (
                <ActivityIndicator color="#FFFFFF" size="small" />
              ) : (
                <View style={styles.buttonInner}>
                  <Text style={styles.primaryButtonText}>
                    {verificationMode ? "Verify & Sign In" : "Sign In to Workspace"}
                  </Text>
                  <HugeiconsIcon icon={ArrowRight01Icon} size={18} color="#FFFFFF" strokeWidth={2.2} />
                </View>
              )}
            </Pressable>

            {/* Resend & Back in Verification Mode */}
            {verificationMode && canResendSecondFactor(selectedSecondFactor) ? (
              <Pressable
                accessibilityRole="button"
                disabled={busy !== null}
                onPress={resendSecondFactor}
                style={[styles.secondaryAction, busy !== null ? styles.primaryButtonDisabled : null]}
              >
                <Text style={styles.secondaryActionText}>Resend verification code</Text>
              </Pressable>
            ) : null}

            {verificationMode ? (
              <Pressable
                accessibilityRole="button"
                disabled={busy !== null}
                onPress={returnToSignIn}
                style={[styles.backAction, busy !== null ? styles.primaryButtonDisabled : null]}
              >
                <Text style={styles.backActionText}>← Return to email & password</Text>
              </Pressable>
            ) : null}

            {/* Divider */}
            <View style={[styles.dividerRow, verificationMode ? styles.hidden : null]}>
              <View style={styles.dividerLine} />
              <Text style={styles.dividerLabel}>OR SINGLE SIGN-ON</Text>
              <View style={styles.dividerLine} />
            </View>

            {/* Google SSO */}
            <Pressable
              onPress={handleGoogleSignIn}
              disabled={busy !== null}
              style={[styles.googleButton, busy !== null ? styles.googleButtonDisabled : null, verificationMode ? styles.hidden : null]}
            >
              {busy === "google" ? (
                <ActivityIndicator color={colors.navy} size="small" />
              ) : (
                <View style={styles.googleInner}>
                  <GoogleIcon size={20} />
                  <Text style={styles.googleButtonText}>Continue with Google</Text>
                </View>
              )}
            </Pressable>
          </View>
        ) : (
          /* ─── MODE: REGISTER / ONBOARDING ───────────── */
          <View style={styles.cardContainer}>
            <View style={styles.cardHeader}>
              <Text style={styles.cardTitle}>Become a Delivery Partner</Text>
              <Text style={styles.cardSubtitle}>Join 1HandIndia's local logistics fleet and start earning weekly.</Text>
            </View>

            {/* Perks Grid */}
            <View style={styles.perksList}>
              <View style={styles.perkRow}>
                <View style={styles.perkIconWrap}>
                  <HugeiconsIcon icon={CheckmarkCircle02Icon} size={18} color={colors.primary} strokeWidth={2.4} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.perkTitle}>Direct Bank Payouts</Text>
                  <Text style={styles.perkDesc}>Base pay + road distance pay + COD bonuses paid weekly to your wallet.</Text>
                </View>
              </View>

              <View style={styles.perkRow}>
                <View style={styles.perkIconWrap}>
                  <HugeiconsIcon icon={CheckmarkCircle02Icon} size={18} color={colors.primary} strokeWidth={2.4} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.perkTitle}>Turn-by-Turn Navigation</Text>
                  <Text style={styles.perkDesc}>Instant launch into native Google Maps with geofenced delivery verification.</Text>
                </View>
              </View>

              <View style={styles.perkRow}>
                <View style={styles.perkIconWrap}>
                  <HugeiconsIcon icon={CheckmarkCircle02Icon} size={18} color={colors.primary} strokeWidth={2.4} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.perkTitle}>Local Neighborhood Clusters</Text>
                  <Text style={styles.perkDesc}>Optimized pickup batches from local vendors to minimize idle travel.</Text>
                </View>
              </View>
            </View>

            {/* Requirements Box */}
            <View style={styles.reqBox}>
              <Text style={styles.reqHeader}>REQUIREMENTS TO JOIN</Text>
              <Text style={styles.reqItem}>• Two-wheeler / EV with valid RC</Text>
              <Text style={styles.reqItem}>• Active Driving License & Aadhaar / PAN</Text>
              <Text style={styles.reqItem}>• Bank account for direct payouts</Text>
              <Text style={styles.reqItem}>• Android / iOS smartphone with GPS</Text>
            </View>

            {/* Register Action CTA */}
            <Pressable onPress={openRegistration} style={styles.primaryButton}>
              <View style={styles.buttonInner}>
                <Text style={styles.primaryButtonText}>Complete Partner Application</Text>
                <HugeiconsIcon icon={ArrowRight01Icon} size={18} color="#FFFFFF" strokeWidth={2.2} />
              </View>
            </Pressable>

            {/* Switch back link */}
            <Pressable
              onPress={() => setAuthMode("sign-in")}
              style={{ alignItems: "center", marginTop: 8 }}
            >
              <Text style={styles.footerPrompt}>
                Already registered? <Text style={styles.footerLink}>Sign in here</Text>
              </Text>
            </Pressable>
          </View>
        )}

        <LegalFooter />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/* ─── Styles ────────────────────────────────────────── */

const styles = StyleSheet.create({
  scrollContent: {
    backgroundColor: colors.bg,
    flexGrow: 1,
    paddingBottom: 48,
    paddingHorizontal: 22,
    paddingTop: Platform.OS === "ios" ? 56 : 40,
  },
  headerArea: {
    marginBottom: 24,
  },
  brandRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: 12,
    marginBottom: 16,
  },
  brandBadge: {
    alignItems: "center",
    backgroundColor: colors.primary,
    borderRadius: 16,
    height: 54,
    justifyContent: "center",
    shadowColor: colors.primary,
    shadowOffset: { height: 6, width: 0 },
    shadowOpacity: 0.28,
    shadowRadius: 12,
    width: 54,
  },
  brandBadgeTag: {
    alignItems: "center",
    backgroundColor: colors.primaryMuted,
    borderColor: "#FFD4C2",
    borderRadius: 999,
    borderWidth: 1,
    flexDirection: "row",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  brandDot: {
    backgroundColor: colors.primary,
    borderRadius: 999,
    height: 7,
    width: 7,
  },
  brandTagText: {
    color: colors.primary,
    fontSize: 11,
    fontWeight: "900",
    letterSpacing: 0.6,
  },
  heroTitle: {
    color: colors.navy,
    fontSize: 28,
    fontWeight: "900",
    letterSpacing: -0.4,
    lineHeight: 34,
    marginBottom: 6,
  },
  heroSubtitle: {
    color: colors.muted,
    fontSize: 14,
    fontWeight: "500",
    lineHeight: 20,
  },

  /* Segmented Control */
  segmentedContainer: {
    backgroundColor: "#F1F5F9",
    borderRadius: 12,
    flexDirection: "row",
    marginBottom: 20,
    padding: 4,
  },
  segmentTab: {
    alignItems: "center",
    borderRadius: 10,
    flex: 1,
    paddingVertical: 10,
  },
  segmentTabActive: {
    backgroundColor: "#FFFFFF",
    shadowColor: "#000",
    shadowOffset: { height: 2, width: 0 },
    shadowOpacity: 0.08,
    shadowRadius: 6,
  },
  segmentTabText: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: "700",
  },
  segmentTabTextActive: {
    color: colors.navy,
    fontWeight: "900",
  },

  /* Card Container */
  cardContainer: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: 20,
    borderWidth: 1,
    gap: 16,
    padding: 22,
    shadowColor: "#0F172A",
    shadowOffset: { height: 4, width: 0 },
    shadowOpacity: 0.04,
    shadowRadius: 16,
  },
  cardHeader: {
    gap: 3,
    marginBottom: 2,
  },
  cardTitle: {
    color: colors.navy,
    fontSize: 18,
    fontWeight: "900",
  },
  cardSubtitle: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: "500",
  },

  /* Form Elements */
  fieldGroup: {
    gap: 6,
  },
  fieldLabel: {
    color: colors.navyLight,
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 0.2,
  },
  inputWrapper: {
    alignItems: "center",
    backgroundColor: colors.softSurface,
    borderColor: colors.border,
    borderRadius: 12,
    borderWidth: 1.5,
    flexDirection: "row",
    height: 52,
    paddingHorizontal: 14,
  },
  inputWrapperFocused: {
    backgroundColor: "#FFFFFF",
    borderColor: colors.primary,
    shadowColor: colors.primary,
    shadowOffset: { height: 2, width: 0 },
    shadowOpacity: 0.1,
    shadowRadius: 6,
  },
  inputIconBox: {
    marginRight: 10,
  },
  inputField: {
    color: colors.ink,
    flex: 1,
    fontSize: 15,
    fontWeight: "600",
    height: "100%",
    padding: 0,
  },
  eyeToggle: {
    padding: 4,
  },

  /* Banners */
  errorBanner: {
    backgroundColor: colors.dangerLight,
    borderColor: "#FECACA",
    borderRadius: 10,
    borderWidth: 1,
    padding: 12,
  },
  errorText: {
    color: colors.danger,
    fontSize: 13,
    fontWeight: "700",
    lineHeight: 18,
  },
  noticeBanner: {
    backgroundColor: colors.successLight,
    borderColor: "#BBF7D0",
    borderRadius: 10,
    borderWidth: 1,
    padding: 12,
  },
  noticeText: {
    color: colors.success,
    fontSize: 13,
    fontWeight: "700",
    lineHeight: 18,
  },

  /* Buttons */
  primaryButton: {
    alignItems: "center",
    backgroundColor: colors.primary,
    borderRadius: 12,
    height: 52,
    justifyContent: "center",
    marginTop: 4,
    shadowColor: colors.primary,
    shadowOffset: { height: 6, width: 0 },
    shadowOpacity: 0.22,
    shadowRadius: 12,
  },
  primaryButtonDisabled: {
    opacity: 0.5,
  },
  buttonInner: {
    alignItems: "center",
    flexDirection: "row",
    gap: 8,
    justifyContent: "center",
  },
  primaryButtonText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontWeight: "900",
    letterSpacing: 0.2,
  },
  secondaryAction: {
    alignItems: "center",
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: 10,
    borderWidth: 1,
    justifyContent: "center",
    minHeight: 46,
  },
  secondaryActionText: {
    color: colors.navy,
    fontSize: 13,
    fontWeight: "800",
  },
  backAction: {
    alignItems: "center",
    justifyContent: "center",
    minHeight: 40,
  },
  backActionText: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: "700",
  },

  /* Divider */
  dividerRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: 14,
    marginVertical: 4,
  },
  dividerLine: {
    backgroundColor: colors.border,
    flex: 1,
    height: 1,
  },
  dividerLabel: {
    color: colors.mutedLight,
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 0.5,
  },

  /* Google Button */
  googleButton: {
    alignItems: "center",
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: 12,
    borderWidth: 1.5,
    height: 50,
    justifyContent: "center",
  },
  googleButtonDisabled: {
    opacity: 0.5,
  },
  googleInner: {
    alignItems: "center",
    flexDirection: "row",
    gap: 10,
  },
  googleButtonText: {
    color: colors.navy,
    fontSize: 14,
    fontWeight: "800",
  },

  /* Registration Perks */
  perksList: {
    gap: 14,
    marginVertical: 4,
  },
  perkRow: {
    alignItems: "flex-start",
    flexDirection: "row",
    gap: 12,
  },
  perkIconWrap: {
    alignItems: "center",
    backgroundColor: colors.primaryMuted,
    borderRadius: 8,
    height: 28,
    justifyContent: "center",
    marginTop: 2,
    width: 28,
  },
  perkTitle: {
    color: colors.navy,
    fontSize: 14,
    fontWeight: "800",
    marginBottom: 2,
  },
  perkDesc: {
    color: colors.body,
    fontSize: 12,
    fontWeight: "500",
    lineHeight: 17,
  },

  reqBox: {
    backgroundColor: colors.softSurface,
    borderColor: colors.border,
    borderRadius: 12,
    borderWidth: 1,
    gap: 4,
    padding: 14,
  },
  reqHeader: {
    color: colors.muted,
    fontSize: 11,
    fontWeight: "900",
    letterSpacing: 0.5,
    marginBottom: 4,
  },
  reqItem: {
    color: colors.navy,
    fontSize: 12,
    fontWeight: "600",
    lineHeight: 18,
  },

  /* 2FA Factors */
  factorSection: {
    gap: 8,
  },
  factorButton: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: 10,
    borderWidth: 1,
    minHeight: 46,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  factorButtonActive: {
    backgroundColor: colors.primaryMuted,
    borderColor: colors.primary,
  },
  factorButtonText: {
    color: colors.ink,
    fontSize: 13,
    fontWeight: "800",
  },
  factorButtonTextActive: {
    color: colors.primary,
  },
  factorDestination: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: "500",
    marginTop: 2,
  },

  /* Other States */
  signedInContainer: {
    alignItems: "center",
    backgroundColor: colors.bg,
    flex: 1,
    justifyContent: "center",
    paddingHorizontal: 28,
  },
  pillButton: {
    alignItems: "center",
    borderRadius: 10,
    borderWidth: 1.5,
    flex: 1,
    height: 42,
    justifyContent: "center",
  },
  pillButtonText: {
    color: colors.navy,
    fontSize: 13,
    fontWeight: "800",
  },
  footerPrompt: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: "600",
  },
  footerLink: {
    color: colors.primary,
    fontSize: 14,
    fontWeight: "900",
  },
  warningCard: {
    backgroundColor: colors.dangerLight,
    borderColor: "#FECACA",
    borderRadius: 12,
    borderWidth: 1,
    gap: 4,
    marginBottom: 16,
    padding: 14,
  },
  warningTitle: {
    color: colors.danger,
    fontSize: 14,
    fontWeight: "900",
  },
  warningText: {
    color: colors.danger,
    fontSize: 12,
    fontWeight: "600",
    lineHeight: 17,
  },
  hidden: {
    display: "none",
  },
});

function secondFactorInstruction(option: SecondFactorOption | null) {
  if (option?.destination) {
    return `Enter the verification code sent to ${option.destination}.`;
  }
  if (option?.strategy === "totp") {
    return "Enter the current code from your authenticator app.";
  }
  if (option?.strategy === "backup_code") {
    return "Enter one of your unused backup codes.";
  }
  return "Enter the verification code required for this account.";
}

function secondFactorNotice(option: SecondFactorOption, resent = false) {
  if (option.strategy === "email_code") {
    return resent ? "A new code was sent to your email." : "We sent a sign-in code to your email.";
  }
  if (option.strategy === "phone_code") {
    return resent ? "A new code was sent by text message." : "We sent a sign-in code by text message.";
  }
  if (option.strategy === "totp") {
    return "Open your authenticator app to get the current code.";
  }
  return "Use one of the backup codes saved when verification was enabled.";
}

function LegalFooter() {
  return (
    <View style={{ marginTop: 24, paddingHorizontal: 12, alignItems: "center" }}>
      <Text style={{ color: colors.mutedLight, fontSize: 11, fontWeight: "600", textAlign: "center", lineHeight: 17 }}>
        By continuing, you agree to 1HandIndia's{" "}
        <Text style={{ color: colors.primary, fontWeight: "800" }} onPress={() => void WebBrowser.openBrowserAsync("https://1handindia.com/terms-and-conditions")}>Terms</Text>,{" "}
        <Text style={{ color: colors.primary, fontWeight: "800" }} onPress={() => void WebBrowser.openBrowserAsync("https://1handindia.com/privacy-policy")}>Privacy</Text>, and{" "}
        <Text style={{ color: colors.primary, fontWeight: "800" }} onPress={() => void WebBrowser.openBrowserAsync("https://1handindia.com/seller-policy")}>Partner Policies</Text>.
      </Text>
    </View>
  );
}
