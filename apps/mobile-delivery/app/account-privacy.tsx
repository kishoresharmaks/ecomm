import { useMutation } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { useState } from "react";
import { Text } from "react-native";
import { useMobileDeliveryAuth } from "../src/auth/mobile-delivery-auth-context";
import {
  Button,
  Card,
  ConfirmDialog,
  Header,
  Screen,
  Toast,
} from "../src/components/screen";
import { requestDeliveryAccountDeletion } from "../src/features/delivery/delivery-api";
import { webBaseUrl } from "../src/lib/api";
import { colors } from "../src/theme";

export default function DeliveryAccountPrivacyScreen() {
  const auth = useMobileDeliveryAuth();
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [toast, setToast] = useState<{
    message: string;
    type: "success" | "error";
    visible: boolean;
  }>({ message: "", type: "success", visible: false });

  const baseUrl = webBaseUrl();
  const privacyPolicyUrl = `${baseUrl}/privacy-policy`;
  const termsUrl = `${baseUrl}/terms-and-conditions`;
  const accountDeletionUrl = `${baseUrl}/account-deletion`;

  const deletionMutation = useMutation({
    mutationFn: () => requestDeliveryAccountDeletion(auth.authHeaders),
    onSuccess: () => {
      setConfirming(false);
      setSubmitted(true);
      setToast({
        message: "Account deletion request submitted. Support will verify the request by email.",
        type: "success",
        visible: true,
      });
    },
    onError: (error) => {
      setConfirming(false);
      setToast({
        message: error instanceof Error ? error.message : "Account deletion request failed.",
        type: "error",
        visible: true,
      });
    },
  });

  return (
    <Screen>
      <Stack.Screen options={{ headerShown: false }} />
      <Button title="Back to profile" tone="secondary" onPress={() => router.back()} />
      <Header
        title="Account & privacy"
        subtitle="Review how delivery partner data is handled and request account deletion."
      />

      <Card>
        <Text style={{ color: colors.navy, fontSize: 17, fontWeight: "900" }}>
          Privacy, terms & data use
        </Text>
        <Text style={{ color: colors.muted, fontWeight: "600", lineHeight: 20 }}>
          Review the information collected for delivery assignments, location routing, delivery
          proof uploads, COD reconciliation, payouts, security, and legal compliance.
        </Text>
        <Button
          tone="secondary"
          title="Open privacy policy"
          onPress={() => void WebBrowser.openBrowserAsync(privacyPolicyUrl)}
        />
        <Button
          tone="secondary"
          title="Open terms & conditions"
          onPress={() => void WebBrowser.openBrowserAsync(termsUrl)}
        />
      </Card>

      <Card>
        <Text style={{ color: colors.navy, fontSize: 17, fontWeight: "900" }}>
          Delete delivery partner account
        </Text>
        <Text style={{ color: colors.muted, fontWeight: "600", lineHeight: 20 }}>
          Submit a verified deletion request for your delivery partner account and associated
          personal data. Legally required tax, payout, COD, transaction, fraud-prevention, and
          audit records may be retained when required by law or marketplace obligations.
        </Text>
        <Button
          tone="secondary"
          title="Read deletion process"
          onPress={() => void WebBrowser.openBrowserAsync(accountDeletionUrl)}
        />
        <Button
          disabled={submitted || deletionMutation.isPending || !auth.enabled}
          loading={deletionMutation.isPending}
          tone="danger"
          title={submitted ? "Deletion requested" : "Request account deletion"}
          onPress={() => setConfirming(true)}
        />
      </Card>

      <ConfirmDialog
        visible={confirming}
        title="Request account deletion?"
        message="Support will verify the request by email before disabling access and deleting eligible personal data. Open deliveries, return pickups, or pending COD handovers must be settled first."
        cancelLabel="Keep account"
        confirmLabel="Submit request"
        tone="danger"
        loading={deletionMutation.isPending}
        onCancel={() => setConfirming(false)}
        onConfirm={() => deletionMutation.mutate()}
      />
      <Toast
        visible={toast.visible}
        message={toast.message}
        type={toast.type}
        onDismiss={() => setToast((current) => ({ ...current, visible: false }))}
      />
    </Screen>
  );
}
