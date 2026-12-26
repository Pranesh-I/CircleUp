import { useRouter } from "expo-router";
import { View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { SignOutEverywhereButton } from "@/account/sign-out-everywhere-button";
import { api } from "@/auth";
import { unwrap } from "@/lib/api/client";
import { Badge } from "@/expenses/parts";
import { Button, Card, ErrorNote, Face, Loading, Page, Row, Text } from "@/ui/parts";
import { useData } from "@/ui/use-data";

export default function Profile() {
  const router = useRouter();
  const { data, error } = useData("me", async () => {
    const [{ account }, list] = await Promise.all([unwrap(api.GET("/v1/me")), unwrap(api.GET("/v1/organizations")).catch(() => undefined)]);
    return { account, names: Object.fromEntries((list?.organizations ?? []).map((one) => [one.organizationId, one.name])) as Record<string, string> };
  });
  const { account, names = {} } = data ?? {};
  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1 }}>
      <Page>
        <Text kind="title">Profile</Text>
        <ErrorNote error={error} />
        {!data && !error && <Loading />}
        {account && (
          <>
            <Card>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
                <Face accountId={account.accountId} name={account.displayName} size={72} />
                <Text kind="title" style={{ flex: 1, fontSize: 24, lineHeight: 30 }}>{account.displayName}</Text>
              </View>
              <Button kind="ordinary" label="Change your name" onPress={() => router.push("/account/name")} />
            </Card>
            <Card>
              <Text kind="heading">Email and phone</Text>
              {account.contacts.map((one) => <Row key={one.contactId} title={one.address} end={<Badge>{one.verified ? "Verified" : "Not verified"}</Badge>} />)}
              <Button kind="ordinary" label="Add or verify an address" onPress={() => router.push("/account/contacts")} />
            </Card>
            <Card>
              <Text kind="heading">Organizations</Text>
              {account.organizations.length === 0 && <Text>You do not belong to an organization.</Text>}
              {account.organizations.map((one) => <Row key={one.organizationId} title={names[one.organizationId] ?? "Organization"} extra={one.role === "ORGANIZATION_ROLE_ADMIN" ? "Administrator" : "Member"} />)}
              <Button kind="ordinary" label="Invitations, or leave" onPress={() => router.push("/account/organizations")} />
            </Card>
          </>
        )}
        <Card>
          <Row title="All your debts" extra="In every group, also in those that you have left" onPress={() => router.push("/debts")} />
        </Card>
        {account && <SignOutEverywhereButton />}
        {account && <Button kind="danger" label="Delete my account" onPress={() => router.push("/delete-account")} />}
      </Page>
    </SafeAreaView>
  );
}
