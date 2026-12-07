import { useAuth } from "@clerk/clerk-expo";
import {
  AlertCircleIcon,
  ArrowRight01Icon,
  Call02Icon,
  CheckmarkCircle02Icon,
  DeliveryTruck01Icon,
  InformationCircleIcon,
  Location01Icon,
  Logout03Icon,
  MapsLocation01Icon,
  Notification02Icon,
  Settings02Icon,
  Shield01Icon,
  UserCircle02Icon,
  Wallet01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as Location from "expo-location";
import { useRouter } from "expo-router";
import React, { useRef, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  type TextInputProps,
  View,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { mobileDeliveryAuthErrorMessage, useMobileDeliveryAuth } from "../../src/auth/mobile-delivery-auth-context";
import { ConfirmDialog, QueryState, formatPaise } from "../../src/components/screen";
import { getDeliveryProfile, updateDeliveryProfile } from "../../src/features/delivery/delivery-api";
import {
  revokeCurrentDeliveryPushToken,
  useDeliveryPushNotificationStatus,
  type DeliveryPushPermissionState,
} from "../../src/features/delivery/use-delivery-push-notifications";
import { useServerSync } from "../../src/lib/use-server-sync";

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
  blue: "#2563EB",
  blueLight: "#EFF6FF",
};

interface ProfileInputFieldProps extends TextInputProps {
  label: string;
  icon?: IconSvgElement | undefined;
  error?: string | undefined;
  hint?: string | undefined;
}

function ProfileInputField({ label, icon, error, hint, style, ...props }: ProfileInputFieldProps) {
  const [isFocused, setIsFocused] = useState(false);
  const inputRef = useRef<TextInput>(null);

  return (
    <View style={styles.inputGroup}>
      <Text style={styles.inputLabel}>{label}</Text>
      <Pressable
        onPress={() => inputRef.current?.focus()}
        style={[
          styles.inputContainer,
          isFocused ? styles.inputContainerFocused : null,
          error ? styles.inputContainerError : null,
        ]}
      >
        {icon ? (
          <View style={styles.inputIconBox} pointerEvents="none">
            <HugeiconsIcon
              icon={icon}
              size={18}
              color={error ? colors.danger : isFocused ? colors.primary : colors.muted}
              strokeWidth={2}
            />
          </View>
        ) : null}
        <TextInput
          ref={inputRef}
          onFocus={(e) => {
            setIsFocused(true);
            props.onFocus?.(e);
          }}
          onBlur={(e) => {
            setIsFocused(false);
            props.onBlur?.(e);
          }}
          placeholderTextColor={colors.mutedLight}
          selectionColor={colors.primary}
          style={[styles.inputField, style]}
          {...props}
        />
      </Pressable>
      {error ? (
        <Text style={styles.errorText}>{error}</Text>
      ) : hint ? (
        <Text style={styles.hintText}>{hint}</Text>
      ) : null}
    </View>
  );
}

export default function DeliveryProfileScreen() {
  const auth = useMobileDeliveryAuth();
  const { signOut } = useAuth();
  const router = useRouter();
  const queryClient = useQueryClient();
  const insets = useSafeAreaInsets();
  const pushStatus = useDeliveryPushNotificationStatus();

  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);
  const [phone, setPhone] = useState("");
  const [vehicleNumber, setVehicleNumber] = useState("");
  const [isAvailable, setIsAvailable] = useState(true);
  const [baseLatitude, setBaseLatitude] = useState("");
  const [baseLongitude, setBaseLongitude] = useState("");
  const [serviceRadiusKm, setServiceRadiusKm] = useState("");
  const [notes, setNotes] = useState("");
  const [locationState, setLocationState] = useState<{
    loading: boolean;
    tone: "info" | "success" | "danger";
    message: string;
  }>({
    loading: false,
    tone: "info",
    message: "Stand at your normal dispatch or home location, then capture GPS. This positions you accurately for nearby order assignment.",
  });

  const profileQuery = useQuery({
    queryKey: ["delivery-profile", auth.authKey],
    queryFn: () => getDeliveryProfile(auth.authHeaders),
    enabled: auth.enabled,
  });

  const updateMutation = useMutation({
    mutationFn: () => {
      const location = deliveryProfileLocationPayload(baseLatitude, baseLongitude, serviceRadiusKm);
      return updateDeliveryProfile(auth.authHeaders, {
        phone: phone.trim() || null,
        vehicleNumber: vehicleNumber.trim() || null,
        isAvailable,
        ...location,
        notes: notes.trim() || null,
      });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["delivery-profile"] });
    },
  });

  useServerSync(
    profileQuery.data ?? null,
    (data) => {
      const profileData = data?.deliveryProfile;
      if (!profileData) return;
      setPhone(profileData.phone ?? data?.phone ?? "");
      setVehicleNumber(profileData.vehicleNumber ?? "");
      setIsAvailable(profileData.isAvailable ?? true);
      setBaseLatitude(profileData.baseLatitude != null ? String(profileData.baseLatitude) : "");
      setBaseLongitude(profileData.baseLongitude != null ? String(profileData.baseLongitude) : "");
      setServiceRadiusKm(profileData.serviceRadiusKm ? String(profileData.serviceRadiusKm) : "");
      setNotes(profileData.notes ?? "");
    },
    Boolean(profileQuery.data),
  );

  const profile = profileQuery.data;
  const hasBaseLocation = Boolean(baseLatitude && baseLongitude);
  const serviceRadiusError = serviceRadiusValidationError(serviceRadiusKm);

  const useCurrentLocation = async () => {
    setLocationState({
      loading: true,
      tone: "info",
      message: "Checking device location permissions...",
    });

    try {
      const servicesEnabled = await Location.hasServicesEnabledAsync();
      if (!servicesEnabled) {
        setLocationState({
          loading: false,
          tone: "danger",
          message: "Turn on device location services in system settings, then try again.",
        });
        return;
      }

      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== Location.PermissionStatus.GRANTED) {
        setLocationState({
          loading: false,
          tone: "danger",
          message: "Location permission is required to save your dispatch base. Allow access in Android settings.",
        });
        return;
      }

      let position = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.High,
      });

      if (!Number.isFinite(position.coords.latitude) || !Number.isFinite(position.coords.longitude)) {
        const lastKnown = await Location.getLastKnownPositionAsync({ maxAge: 5 * 60 * 1000 });
        if (
          lastKnown
          && Number.isFinite(lastKnown.coords.latitude)
          && Number.isFinite(lastKnown.coords.longitude)
        ) {
          position = lastKnown;
        } else {
          setLocationState({
            loading: false,
            tone: "danger",
            message: "Could not read GPS location. Try moving near a window or stepping outdoors.",
          });
          return;
        }
      }

      const latitude = position.coords.latitude.toFixed(6);
      const longitude = position.coords.longitude.toFixed(6);
      setBaseLatitude(latitude);
      setBaseLongitude(longitude);
      setLocationState({
        loading: false,
        tone: "success",
        message: `GPS location captured (~${Math.round(position.coords.accuracy ?? 0)}m accuracy). Tap "Save Profile Changes" below to apply.`,
      });
    } catch (caught) {
      setLocationState({
        loading: false,
        tone: "danger",
        message: caught instanceof Error ? caught.message : "Could not acquire GPS position. Please check phone permissions.",
      });
    }
  };

  const bottomPadding = 100 + Math.max(0, insets.bottom);
  const pushBadge = pushStatusDisplay(pushStatus.state);

  const handleSignOut = async () => {
    setSignOutError(null);
    setSigningOut(true);
    try {
      await revokeCurrentDeliveryPushToken();
      await signOut();
      setConfirmSignOut(false);
    } catch (caught) {
      setConfirmSignOut(false);
      setSignOutError(mobileDeliveryAuthErrorMessage(caught));
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={["left", "right", "top"]}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        enabled={Platform.OS === "ios"}
        style={{ flex: 1 }}
      >
        <ScrollView
          contentContainerStyle={[styles.scrollContent, { paddingBottom: bottomPadding }]}
          automaticallyAdjustKeyboardInsets={Platform.OS === "ios"}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={profileQuery.isRefetching}
              tintColor={colors.primary}
              onRefresh={() => void profileQuery.refetch()}
            />
          }
        >
          {/* ─── Apple Header & Hero Card ────────────────────── */}
          <View style={styles.heroCard}>
            <View style={styles.heroTopRow}>
              <View style={styles.avatarWrap}>
                <HugeiconsIcon icon={UserCircle02Icon} size={34} color="#FFFFFF" strokeWidth={2.2} />
              </View>
              <View style={{ flex: 1 }}>
                <View style={styles.partnerTagRow}>
                  <Text style={styles.partnerTagText}>LOGISTICS PARTNER</Text>
                  <View style={styles.verifiedBadge}>
                    <HugeiconsIcon icon={CheckmarkCircle02Icon} size={12} color={colors.success} strokeWidth={2.5} />
                    <Text style={styles.verifiedText}>Active Fleet</Text>
                  </View>
                </View>
                <Text style={styles.partnerName} numberOfLines={1}>
                  {profile?.fullName || profile?.email || "Delivery Partner"}
                </Text>
                <Text style={styles.partnerSubtitle}>
                  {phone || "No phone registered"} • {vehicleNumber || "No vehicle set"}
                </Text>
              </View>
            </View>

            {/* Apple Segmented Availability Toggle */}
            <View style={styles.availabilityCard}>
              <View style={styles.availabilityHeader}>
                <Text style={styles.availabilityLabel}>DISPATCH STATUS</Text>
                <Text style={[styles.availabilityStatusText, { color: isAvailable ? colors.success : colors.muted }]}>
                  {isAvailable ? "Online & Ready for Runs" : "Offline / On Break"}
                </Text>
              </View>

              <View style={styles.segmentedControl}>
                <Pressable
                  onPress={() => setIsAvailable(true)}
                  style={[styles.segmentBtn, isAvailable ? styles.segmentBtnActive : null]}
                >
                  <View style={[styles.statusDot, { backgroundColor: isAvailable ? colors.success : colors.mutedLight }]} />
                  <Text style={[styles.segmentText, isAvailable ? styles.segmentTextActive : null]}>
                    Available
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() => setIsAvailable(false)}
                  style={[styles.segmentBtn, !isAvailable ? styles.segmentBtnActive : null]}
                >
                  <View style={[styles.statusDot, { backgroundColor: !isAvailable ? colors.warning : colors.mutedLight }]} />
                  <Text style={[styles.segmentText, !isAvailable ? styles.segmentTextActive : null]}>
                    Unavailable
                  </Text>
                </Pressable>
              </View>
            </View>
          </View>

          {/* ─── Query State Fallbacks ───────────────────────── */}
          <QueryState
            loading={profileQuery.isLoading}
            error={profileQuery.error}
            onRetry={() => void profileQuery.refetch()}
          />

          {/* ─── Apple Bento Metrics Grid ────────────────────── */}
          <View style={styles.bentoSection}>
            <Text style={styles.sectionTitle}>OPERATIONAL PERFORMANCE</Text>

            <View style={styles.bentoGrid}>
              {/* Tile 1: Workload */}
              <View style={styles.bentoTile}>
                <View style={styles.bentoTop}>
                  <Text style={styles.bentoCategory}>ACTIVE RUN</Text>
                  <HugeiconsIcon icon={DeliveryTruck01Icon} size={16} color={colors.primary} strokeWidth={2.2} />
                </View>
                <Text style={styles.bentoValue}>{profile?.activeWorkload ?? 0}</Text>
                <Text style={styles.bentoCaption}>Assigned orders</Text>
              </View>

              {/* Tile 2: COD Exposure */}
              <View style={styles.bentoTile}>
                <View style={styles.bentoTop}>
                  <Text style={styles.bentoCategory}>COD EXPOSURE</Text>
                  <HugeiconsIcon icon={Wallet01Icon} size={16} color={colors.warning} strokeWidth={2.2} />
                </View>
                <Text style={styles.bentoValue}>
                  {formatPaise(profile?.pendingCodCashPaise ?? 0)}
                </Text>
                <Text style={styles.bentoCaption} numberOfLines={1}>
                  Limit {formatPaise(profile?.deliveryProfile?.effectiveCodCashLimitPaise ?? 0)}
                </Text>
              </View>

              {/* Tile 3: Wallet Available */}
              <View style={styles.bentoTile}>
                <View style={styles.bentoTop}>
                  <Text style={styles.bentoCategory}>WALLET EARNINGS</Text>
                  <HugeiconsIcon icon={Wallet01Icon} size={16} color={colors.success} strokeWidth={2.2} />
                </View>
                <Text style={styles.bentoValue}>
                  {formatPaise(profile?.wallet?.availableBalancePaise ?? 0, profile?.wallet?.currency ?? "INR")}
                </Text>
                <Text style={styles.bentoCaption}>Available for payout</Text>
              </View>

              {/* Tile 4: Service Radius */}
              <View style={styles.bentoTile}>
                <View style={styles.bentoTop}>
                  <Text style={styles.bentoCategory}>SERVICE ZONE</Text>
                  <HugeiconsIcon icon={MapsLocation01Icon} size={16} color={colors.blue} strokeWidth={2.2} />
                </View>
                <Text style={styles.bentoValue}>
                  {serviceRadiusKm ? `${serviceRadiusKm} km` : "Standard"}
                </Text>
                <Text style={styles.bentoCaption}>Dispatch radius</Text>
              </View>
            </View>
          </View>

          {/* ─── COD Smart Collect UPI Handover Card ─────────── */}
          <View style={styles.card}>
            <View style={styles.cardHeaderRow}>
              <View style={[styles.cardHeaderIconBox, { backgroundColor: colors.primaryMuted }]}>
                <HugeiconsIcon icon={Wallet01Icon} size={18} color={colors.primary} strokeWidth={2.2} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.cardHeading}>COD Handover UPI</Text>
                <Text style={styles.cardSubheading}>Razorpay Smart Collect Virtual Account</Text>
              </View>
            </View>

            {profile?.deliveryProfile?.razorpayVirtualUpiId ? (
              <View style={styles.upiBox}>
                <Text style={styles.upiLabel}>VIRTUAL UPI ID FOR CASH DEPOSIT</Text>
                <Text selectable style={styles.upiIdText}>
                  {profile.deliveryProfile.razorpayVirtualUpiId}
                </Text>
                <Text style={styles.upiHelpText}>
                  Deposit collected cash to this UPI address from GPay, PhonePe, or Paytm. Exposure clears automatically when the bank webhook confirms payment.
                </Text>
              </View>
            ) : (
              <View style={styles.pendingUpiBox}>
                <View style={styles.pendingUpiHeader}>
                  <HugeiconsIcon icon={InformationCircleIcon} size={16} color={colors.warning} strokeWidth={2.2} />
                  <Text style={styles.pendingUpiTitle}>Virtual UPI Setup Pending</Text>
                </View>
                <Text style={styles.pendingUpiText}>
                  Your dedicated COD deposit UPI ID is being provisioned by finance. You can continue fulfilling orders; cash handovers will be verified via manual reconciliation until activated.
                </Text>
              </View>
            )}
          </View>

          {/* ─── Delivery Base GPS Station Card ──────────────── */}
          <View style={styles.card}>
            <View style={styles.cardHeaderRow}>
              <View style={[styles.cardHeaderIconBox, { backgroundColor: colors.blueLight }]}>
                <HugeiconsIcon icon={Location01Icon} size={18} color={colors.blue} strokeWidth={2.2} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.cardHeading}>Delivery Base Station</Text>
                <Text style={styles.cardSubheading}>Proximity origin for order dispatch algorithms</Text>
              </View>
            </View>

            {hasBaseLocation ? (
              <View style={styles.coordsBadge}>
                <View style={styles.coordsDot} />
                <Text selectable style={styles.coordsText}>
                  {baseLatitude}, {baseLongitude}
                </Text>
              </View>
            ) : null}

            {/* Diagnostic Message */}
            <View
              style={[
                styles.locationMessageCard,
                locationState.tone === "success"
                  ? styles.locSuccess
                  : locationState.tone === "danger"
                    ? styles.locDanger
                    : styles.locInfo,
              ]}
            >
              <View style={{ marginTop: 1 }}>
                <HugeiconsIcon
                  icon={
                    locationState.tone === "success"
                      ? CheckmarkCircle02Icon
                      : locationState.tone === "danger"
                        ? AlertCircleIcon
                        : InformationCircleIcon
                  }
                  size={16}
                  color={
                    locationState.tone === "success"
                      ? colors.success
                      : locationState.tone === "danger"
                        ? colors.danger
                        : colors.blue
                  }
                  strokeWidth={2.2}
                />
              </View>
              <Text
                style={[
                  styles.locationMessageText,
                  locationState.tone === "success"
                    ? { color: colors.success }
                    : locationState.tone === "danger"
                      ? { color: colors.danger }
                      : { color: colors.navyLight },
                ]}
              >
                {locationState.message}
              </Text>
            </View>

            {/* Actions Row */}
            <View style={styles.gpsActions}>
              <Pressable
                onPress={useCurrentLocation}
                disabled={locationState.loading}
                style={[styles.primaryActionBtn, locationState.loading ? styles.btnDisabled : null]}
              >
                {locationState.loading ? (
                  <ActivityIndicator color="#FFFFFF" size="small" />
                ) : (
                  <View style={styles.btnRow}>
                    <HugeiconsIcon icon={Location01Icon} size={18} color="#FFFFFF" strokeWidth={2.2} />
                    <Text style={styles.primaryActionBtnText}>
                      {hasBaseLocation ? "Update Base GPS" : "Capture Live GPS"}
                    </Text>
                  </View>
                )}
              </Pressable>

              {hasBaseLocation ? (
                <Pressable
                  onPress={() => {
                    setBaseLatitude("");
                    setBaseLongitude("");
                    setLocationState({
                      loading: false,
                      tone: "info",
                      message: "Base GPS coordinates cleared. Tap Save Profile to apply.",
                    });
                  }}
                  style={styles.secondaryActionBtn}
                >
                  <Text style={styles.secondaryActionBtnText}>Clear Base GPS</Text>
                </Pressable>
              ) : null}

              {locationState.tone === "danger" ? (
                <Pressable
                  onPress={() => void Linking.openSettings()}
                  style={styles.settingsActionBtn}
                >
                  <View style={styles.btnRow}>
                    <HugeiconsIcon icon={Settings02Icon} size={16} color={colors.navy} strokeWidth={2} />
                    <Text style={styles.settingsActionBtnText}>Open Device Settings</Text>
                  </View>
                </Pressable>
              ) : null}
            </View>
          </View>

          {/* ─── Vehicle & Contact Details Form ──────────────── */}
          <View style={styles.card}>
            <View style={styles.cardHeaderRow}>
              <View style={[styles.cardHeaderIconBox, { backgroundColor: colors.primaryMuted }]}>
                <HugeiconsIcon icon={DeliveryTruck01Icon} size={18} color={colors.primary} strokeWidth={2.2} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.cardHeading}>Vehicle & Contact Details</Text>
                <Text style={styles.cardSubheading}>Partner vehicle registration and communication</Text>
              </View>
            </View>

            <ProfileInputField
              label="Contact Phone Number"
              icon={Call02Icon}
              value={phone}
              onChangeText={setPhone}
              keyboardType="phone-pad"
              placeholder="+91 98765 43210"
              hint="Customer & vendor contact number for deliveries"
            />

            <ProfileInputField
              label="Vehicle Registration Plate"
              icon={DeliveryTruck01Icon}
              value={vehicleNumber}
              onChangeText={setVehicleNumber}
              autoCapitalize="characters"
              placeholder="TS 09 FW 7460"
              hint="Plate number matching your physical vehicle"
            />

            <ProfileInputField
              label="Service Radius (km)"
              icon={MapsLocation01Icon}
              value={serviceRadiusKm}
              onChangeText={setServiceRadiusKm}
              keyboardType="number-pad"
              placeholder="e.g. 15"
              error={serviceRadiusError ?? undefined}
              hint="Max operational distance from your base (1–500 km)"
            />

            <ProfileInputField
              label="Delivery Notes & Availability Preferences"
              value={notes}
              onChangeText={setNotes}
              multiline
              numberOfLines={3}
              placeholder="Preferred delivery corridors, morning run notes, or gate instructions..."
              style={styles.textArea}
            />

            {/* Error or Success Notice */}
            {updateMutation.isSuccess ? (
              <View style={styles.successBanner}>
                <HugeiconsIcon icon={CheckmarkCircle02Icon} size={18} color={colors.success} strokeWidth={2.2} />
                <Text style={styles.successBannerText}>Profile changes saved successfully.</Text>
              </View>
            ) : null}

            {updateMutation.error ? (
              <View style={styles.errorBanner}>
                <HugeiconsIcon icon={AlertCircleIcon} size={18} color={colors.danger} strokeWidth={2.2} />
                <Text style={styles.errorBannerText}>{updateMutation.error.message}</Text>
              </View>
            ) : null}

            {/* Save Profile Button */}
            <Pressable
              onPress={() => updateMutation.mutate()}
              disabled={Boolean(serviceRadiusError) || updateMutation.isPending}
              style={[
                styles.saveButton,
                Boolean(serviceRadiusError) || updateMutation.isPending ? styles.btnDisabled : null,
              ]}
            >
              {updateMutation.isPending ? (
                <ActivityIndicator color="#FFFFFF" size="small" />
              ) : (
                <View style={styles.btnRow}>
                  <Text style={styles.saveButtonText}>Save Profile Changes</Text>
                  <HugeiconsIcon icon={ArrowRight01Icon} size={18} color="#FFFFFF" strokeWidth={2.2} />
                </View>
              )}
            </Pressable>
          </View>

          {/* ─── Account, Notifications & Session ────────────── */}
          <View style={styles.card}>
            <View style={styles.cardHeaderRow}>
              <View style={[styles.cardHeaderIconBox, { backgroundColor: colors.softSurface }]}>
                <HugeiconsIcon icon={Notification02Icon} size={18} color={colors.navy} strokeWidth={2.2} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.cardHeading}>Account & Notifications</Text>
                <Text style={styles.cardSubheading}>Delivery alerts, privacy controls, and session</Text>
              </View>
            </View>

            <View style={styles.accountInfoRow}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={styles.accountRowTitle}>Push notifications</Text>
                <Text style={styles.accountRowSubtitle}>{pushBadge.message}</Text>
              </View>
              {pushStatus.state === "permission-denied" ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void Linking.openSettings()}
                  style={styles.inlineActionChip}
                >
                  <Text style={styles.inlineActionChipText}>Settings</Text>
                </Pressable>
              ) : (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => pushStatus.refresh()}
                  style={styles.inlineActionChip}
                >
                  <Text style={styles.inlineActionChipText}>{pushBadge.label}</Text>
                </Pressable>
              )}
            </View>

            <Pressable
              accessibilityRole="button"
              onPress={() => router.push("/account-privacy")}
              style={styles.navActionRow}
            >
              <View style={[styles.cardHeaderIconBox, { backgroundColor: colors.primaryMuted }]}>
                <HugeiconsIcon icon={Shield01Icon} size={18} color={colors.primary} strokeWidth={2.2} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.accountRowTitle}>Account & privacy</Text>
                <Text style={styles.accountRowSubtitle}>Privacy policy, terms, and account deletion</Text>
              </View>
              <HugeiconsIcon icon={ArrowRight01Icon} size={18} color={colors.muted} strokeWidth={2} />
            </Pressable>

            {signOutError ? (
              <View style={styles.errorBanner}>
                <HugeiconsIcon icon={AlertCircleIcon} size={18} color={colors.danger} strokeWidth={2.2} />
                <Text style={styles.errorBannerText}>{signOutError}</Text>
              </View>
            ) : null}

            <Pressable
              accessibilityRole="button"
              disabled={signingOut}
              onPress={() => setConfirmSignOut(true)}
              style={[styles.signOutBtn, signingOut ? styles.btnDisabled : null]}
            >
              {signingOut ? (
                <ActivityIndicator color={colors.danger} size="small" />
              ) : (
                <View style={styles.btnRow}>
                  <HugeiconsIcon icon={Logout03Icon} size={18} color={colors.danger} strokeWidth={2.2} />
                  <Text style={styles.signOutBtnText}>Sign out</Text>
                </View>
              )}
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      <ConfirmDialog
        visible={confirmSignOut}
        title="Sign out of Delivery Hub?"
        message="You will stop receiving assignment push alerts on this device until you sign in again."
        cancelLabel="Stay signed in"
        confirmLabel="Sign out"
        tone="danger"
        loading={signingOut}
        onCancel={() => setConfirmSignOut(false)}
        onConfirm={() => void handleSignOut()}
      />
    </SafeAreaView>
  );
}

/* ─── Helpers & Validation (100% logic preserved) ──────── */

function deliveryProfileLocationPayload(baseLatitude: string, baseLongitude: string, serviceRadiusKm: string) {
  const latitude = optionalCoordinate(baseLatitude, -90, 90, "latitude");
  const longitude = optionalCoordinate(baseLongitude, -180, 180, "longitude");
  if ((latitude === null) !== (longitude === null)) {
    throw new Error("Capture both latitude and longitude, or clear both values.");
  }
  const radiusError = serviceRadiusValidationError(serviceRadiusKm);
  if (radiusError) throw new Error(radiusError);
  return {
    baseLatitude: latitude,
    baseLongitude: longitude,
    serviceRadiusKm: serviceRadiusKm.trim() ? Number(serviceRadiusKm) : null,
  };
}

function optionalCoordinate(value: string, minimum: number, maximum: number, label: string) {
  const normalized = value.trim();
  if (!normalized) return null;
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || parsed < minimum || parsed > maximum) {
    throw new Error(`Select a valid ${label}.`);
  }
  return parsed;
}

function serviceRadiusValidationError(value: string) {
  const normalized = value.trim();
  if (!normalized) return null;
  const parsed = Number(normalized);
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= 500
    ? null
    : "Service radius must be a whole number from 1 to 500 km.";
}

function pushStatusDisplay(state: DeliveryPushPermissionState) {
  switch (state) {
    case "registered":
      return { label: "Active", message: "Enabled for assigned orders and returns." };
    case "permission-denied":
      return { label: "Settings", message: "Permission denied. Enable notifications in settings." };
    case "expo-go-unsupported":
      return { label: "Dev mode", message: "Requires a development or Play build." };
    case "device-unsupported":
      return { label: "Emulator", message: "Push notifications require a physical device." };
    case "unavailable":
      return { label: "Retry", message: "Could not register push token. Tap to retry." };
    default:
      return { label: "Checking", message: "Verifying notification registration..." };
  }
}

/* ─── Apple UI Styles ──────────────────────────────────── */

const styles = StyleSheet.create({
  safeArea: {
    backgroundColor: colors.bg,
    flex: 1,
  },
  scrollContent: {
    backgroundColor: colors.bg,
    gap: 16,
    paddingHorizontal: 18,
    paddingTop: 12,
  },

  /* Hero Card */
  heroCard: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: 22,
    borderWidth: 1,
    gap: 16,
    padding: 20,
    shadowColor: "#0F172A",
    shadowOffset: { height: 4, width: 0 },
    shadowOpacity: 0.05,
    shadowRadius: 14,
  },
  heroTopRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: 14,
  },
  avatarWrap: {
    alignItems: "center",
    backgroundColor: colors.primary,
    borderRadius: 22,
    height: 56,
    justifyContent: "center",
    shadowColor: colors.primary,
    shadowOffset: { height: 4, width: 0 },
    shadowOpacity: 0.25,
    shadowRadius: 10,
    width: 56,
  },
  partnerTagRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: 8,
    marginBottom: 4,
  },
  partnerTagText: {
    color: colors.primary,
    fontSize: 10,
    fontWeight: "900",
    letterSpacing: 0.6,
  },
  verifiedBadge: {
    alignItems: "center",
    backgroundColor: colors.successLight,
    borderColor: "#BBF7D0",
    borderRadius: 999,
    borderWidth: 1,
    flexDirection: "row",
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  verifiedText: {
    color: colors.success,
    fontSize: 10,
    fontWeight: "800",
  },
  partnerName: {
    color: colors.navy,
    fontSize: 20,
    fontWeight: "900",
    letterSpacing: -0.3,
  },
  partnerSubtitle: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: "600",
    marginTop: 2,
  },

  /* Availability Segmented Control */
  availabilityCard: {
    backgroundColor: colors.softSurface,
    borderColor: colors.border,
    borderRadius: 14,
    borderWidth: 1,
    gap: 10,
    padding: 12,
  },
  availabilityHeader: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
  },
  availabilityLabel: {
    color: colors.mutedLight,
    fontSize: 11,
    fontWeight: "900",
    letterSpacing: 0.5,
  },
  availabilityStatusText: {
    fontSize: 12,
    fontWeight: "800",
  },
  segmentedControl: {
    backgroundColor: "#F1F5F9",
    borderRadius: 10,
    flexDirection: "row",
    padding: 3,
  },
  segmentBtn: {
    alignItems: "center",
    borderRadius: 8,
    flex: 1,
    flexDirection: "row",
    gap: 6,
    justifyContent: "center",
    paddingVertical: 9,
  },
  segmentBtnActive: {
    backgroundColor: "#FFFFFF",
    shadowColor: "#000",
    shadowOffset: { height: 2, width: 0 },
    shadowOpacity: 0.08,
    shadowRadius: 5,
  },
  statusDot: {
    borderRadius: 999,
    height: 8,
    width: 8,
  },
  segmentText: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: "700",
  },
  segmentTextActive: {
    color: colors.navy,
    fontWeight: "900",
  },

  /* Bento Grid */
  bentoSection: {
    gap: 10,
  },
  sectionTitle: {
    color: colors.muted,
    fontSize: 11,
    fontWeight: "900",
    letterSpacing: 0.6,
    marginLeft: 4,
  },
  bentoGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },
  bentoTile: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: 16,
    borderWidth: 1,
    flex: 1,
    gap: 4,
    minWidth: "47%",
    padding: 14,
    shadowColor: "#0F172A",
    shadowOffset: { height: 2, width: 0 },
    shadowOpacity: 0.03,
    shadowRadius: 8,
  },
  bentoTop: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
  },
  bentoCategory: {
    color: colors.mutedLight,
    fontSize: 10,
    fontWeight: "900",
    letterSpacing: 0.5,
  },
  bentoValue: {
    color: colors.navy,
    fontSize: 20,
    fontWeight: "900",
    letterSpacing: -0.3,
    marginTop: 2,
  },
  bentoCaption: {
    color: colors.muted,
    fontSize: 11,
    fontWeight: "600",
  },

  /* Standard Apple Card */
  card: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: 20,
    borderWidth: 1,
    gap: 14,
    padding: 18,
    shadowColor: "#0F172A",
    shadowOffset: { height: 4, width: 0 },
    shadowOpacity: 0.04,
    shadowRadius: 12,
  },
  cardHeaderRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: 12,
  },
  cardHeaderIconBox: {
    alignItems: "center",
    borderRadius: 12,
    height: 38,
    justifyContent: "center",
    width: 38,
  },
  cardHeading: {
    color: colors.navy,
    fontSize: 16,
    fontWeight: "900",
  },
  cardSubheading: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: "500",
    marginTop: 1,
  },

  /* UPI Box */
  upiBox: {
    backgroundColor: colors.softSurface,
    borderColor: "#E2E8F0",
    borderRadius: 14,
    borderWidth: 1,
    gap: 6,
    padding: 14,
  },
  upiLabel: {
    color: colors.mutedLight,
    fontSize: 10,
    fontWeight: "900",
    letterSpacing: 0.5,
  },
  upiIdText: {
    color: colors.primary,
    fontSize: 18,
    fontWeight: "900",
    letterSpacing: 0.3,
  },
  upiHelpText: {
    color: colors.body,
    fontSize: 12,
    fontWeight: "500",
    lineHeight: 18,
    marginTop: 2,
  },
  pendingUpiBox: {
    backgroundColor: colors.warningLight,
    borderColor: "#FDE68A",
    borderRadius: 14,
    borderWidth: 1,
    gap: 6,
    padding: 14,
  },
  pendingUpiHeader: {
    alignItems: "center",
    flexDirection: "row",
    gap: 6,
  },
  pendingUpiTitle: {
    color: colors.warning,
    fontSize: 13,
    fontWeight: "900",
  },
  pendingUpiText: {
    color: "#78350F",
    fontSize: 12,
    fontWeight: "500",
    lineHeight: 18,
  },

  /* GPS Coords Badge */
  coordsBadge: {
    alignItems: "center",
    alignSelf: "flex-start",
    backgroundColor: colors.softSurface,
    borderColor: colors.border,
    borderRadius: 10,
    borderWidth: 1,
    flexDirection: "row",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  coordsDot: {
    backgroundColor: colors.success,
    borderRadius: 999,
    height: 7,
    width: 7,
  },
  coordsText: {
    color: colors.navy,
    fontSize: 13,
    fontWeight: "800",
    letterSpacing: 0.2,
  },

  /* Location Tone Box */
  locationMessageCard: {
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: "row",
    gap: 10,
    padding: 12,
  },
  locationMessageText: {
    flex: 1,
    fontSize: 12,
    fontWeight: "700",
    lineHeight: 18,
  },
  locSuccess: {
    backgroundColor: colors.successLight,
    borderColor: "#BBF7D0",
  },
  locDanger: {
    backgroundColor: colors.dangerLight,
    borderColor: "#FECACA",
  },
  locInfo: {
    backgroundColor: colors.blueLight,
    borderColor: "#BFDBFE",
  },

  /* GPS Actions */
  gpsActions: {
    gap: 8,
  },
  primaryActionBtn: {
    alignItems: "center",
    backgroundColor: colors.primary,
    borderRadius: 12,
    height: 48,
    justifyContent: "center",
    shadowColor: colors.primary,
    shadowOffset: { height: 4, width: 0 },
    shadowOpacity: 0.2,
    shadowRadius: 10,
  },
  primaryActionBtnText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "900",
  },
  secondaryActionBtn: {
    alignItems: "center",
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: 12,
    borderWidth: 1,
    height: 44,
    justifyContent: "center",
  },
  secondaryActionBtnText: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: "800",
  },
  settingsActionBtn: {
    alignItems: "center",
    backgroundColor: colors.softSurface,
    borderColor: colors.border,
    borderRadius: 12,
    borderWidth: 1,
    height: 44,
    justifyContent: "center",
  },
  settingsActionBtnText: {
    color: colors.navy,
    fontSize: 13,
    fontWeight: "800",
  },

  /* Form Inputs */
  inputGroup: {
    gap: 6,
  },
  inputLabel: {
    color: colors.navyLight,
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 0.2,
  },
  inputContainer: {
    alignItems: "center",
    backgroundColor: colors.softSurface,
    borderColor: colors.border,
    borderRadius: 12,
    borderWidth: 1.5,
    flexDirection: "row",
    minHeight: 50,
    paddingHorizontal: 12,
  },
  inputContainerFocused: {
    backgroundColor: "#FFFFFF",
    borderColor: colors.primary,
  },
  inputContainerError: {
    backgroundColor: colors.dangerLight,
    borderColor: colors.danger,
  },
  inputIconBox: {
    marginRight: 10,
  },
  inputField: {
    color: colors.ink,
    flex: 1,
    fontSize: 14,
    fontWeight: "600",
    paddingHorizontal: 4,
    paddingVertical: Platform.OS === "ios" ? 14 : 8,
  },
  textArea: {
    minHeight: 70,
    textAlignVertical: "top",
  },
  hintText: {
    color: colors.mutedLight,
    fontSize: 11,
    fontWeight: "600",
  },
  errorText: {
    color: colors.danger,
    fontSize: 11,
    fontWeight: "700",
  },

  /* Banners */
  successBanner: {
    alignItems: "center",
    backgroundColor: colors.successLight,
    borderColor: "#BBF7D0",
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: "row",
    gap: 8,
    padding: 12,
  },
  successBannerText: {
    color: colors.success,
    fontSize: 13,
    fontWeight: "800",
  },
  errorBanner: {
    alignItems: "center",
    backgroundColor: colors.dangerLight,
    borderColor: "#FECACA",
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: "row",
    gap: 8,
    padding: 12,
  },
  errorBannerText: {
    color: colors.danger,
    fontSize: 13,
    fontWeight: "800",
  },

  /* Save CTA */
  saveButton: {
    alignItems: "center",
    backgroundColor: colors.primary,
    borderRadius: 12,
    height: 50,
    justifyContent: "center",
    marginTop: 6,
    shadowColor: colors.primary,
    shadowOffset: { height: 6, width: 0 },
    shadowOpacity: 0.22,
    shadowRadius: 12,
  },
  saveButtonText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontWeight: "900",
  },
  btnRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: 8,
    justifyContent: "center",
  },
  btnDisabled: {
    opacity: 0.5,
  },
  accountInfoRow: {
    alignItems: "center",
    backgroundColor: colors.softSurface,
    borderColor: colors.border,
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: "row",
    gap: 12,
    padding: 12,
  },
  navActionRow: {
    alignItems: "center",
    backgroundColor: colors.softSurface,
    borderColor: colors.border,
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: "row",
    gap: 12,
    padding: 12,
  },
  accountRowTitle: {
    color: colors.navy,
    fontSize: 14,
    fontWeight: "900",
  },
  accountRowSubtitle: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: "600",
  },
  inlineActionChip: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  inlineActionChipText: {
    color: colors.navy,
    fontSize: 12,
    fontWeight: "800",
  },
  signOutBtn: {
    alignItems: "center",
    backgroundColor: colors.dangerLight,
    borderColor: "#FECACA",
    borderRadius: 12,
    borderWidth: 1,
    height: 48,
    justifyContent: "center",
  },
  signOutBtnText: {
    color: colors.danger,
    fontSize: 14,
    fontWeight: "900",
  },
});
