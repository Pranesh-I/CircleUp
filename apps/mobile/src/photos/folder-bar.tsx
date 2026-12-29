import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { api } from "@/auth";
import { unwrap, withKey } from "@/lib/api/client";
import { ConfirmDialog, Dialog, Field } from "@/ui/forms";
import { Icon } from "@/ui/icons";
import { Button, ErrorNote, Text } from "@/ui/parts";
import { type PopItem, PopMenu } from "@/ui/pop-menu";
import { useColours } from "@/ui/theme";
import { toast } from "@/ui/toasts";
import { useAction } from "@/ui/use-action";
import type { AlbumFolder } from "./load";
import { FOLDER_LENGTH } from "./rules";

const MESSAGES = {
  ALREADY_EXISTS: "There is already a folder with this name.", RESOURCE_EXHAUSTED: "This group has as many folders as it can have.",
  NOT_FOUND: "This folder was deleted.", PERMISSION_DENIED: "Only the person who created this folder or the group’s owner can do this.",
};

/** The way into each folder, and a menu for what can be done. It stays in view below the photos. */
export function FolderBar({ groupId, folders, open, canCreate, onMove, onOpen, reload }: {
  groupId: string; folders: AlbumFolder[]; open?: AlbumFolder; canCreate: boolean; /** Left out while there is nothing to move. */ onMove?: () => void; onOpen: (folderId: string | undefined) => void; reload: () => void;
}) {
  const colours = useColours();
  const [asked, setAsked] = useState<"new" | "rename" | "delete">();
  const close = () => setAsked(undefined);
  const items: PopItem[] = [
    ...(canCreate ? [{ label: "New folder", icon: "add" as const, onSelect: () => setAsked("new") }] : []),
    ...(onMove ? [{ label: "Move photos", icon: "folder" as const, onSelect: onMove }] : []),
    ...(open?.canChange ? [
      { label: "Rename this folder", icon: "settings" as const, onSelect: () => setAsked("rename") },
      { label: "Delete this folder", icon: "trash" as const, isDanger: true, onSelect: () => setAsked("delete") },
    ] : []),
  ];
  if (!folders.length && !items.length) return null;
  const chip = (label: string, count: number | undefined, folderId: string | undefined) => {
    const isOpen = folderId === open?.folderId;
    return (
      <Pressable
        key={folderId ?? ""} accessibilityRole="tab" accessibilityState={{ selected: isOpen }} accessibilityLabel={count === undefined ? label : `Folder ${label}, ${count} ${count === 1 ? "photo" : "photos"}`} onPress={() => onOpen(folderId)}
        style={[styles.chip, { borderColor: isOpen ? colours.fill : colours.line, backgroundColor: isOpen ? colours.fill : colours.surface }]}
      >
        {folderId !== undefined && <Icon name="folder" size={18} color={isOpen ? colours.onFill : colours.ink} />}
        <Text kind="label" numberOfLines={1} style={{ maxWidth: 160, color: isOpen ? colours.onFill : colours.ink }}>{label}</Text>
        {count !== undefined && <Text kind="extra" style={{ color: isOpen ? colours.onFill : colours.muted }}>{count}</Text>}
      </Pressable>
    );
  };
  return (
    <View style={styles.bar}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityRole="tablist" style={{ flex: 1 }} contentContainerStyle={styles.chips}>
        {chip("All photos", undefined, undefined)}
        {folders.map(({ folderId, name, photoCount }) => chip(name, photoCount, folderId))}
      </ScrollView>
      {items.length > 0 && <PopMenu label="Folder options" style={styles.more} items={items}><Icon name="more" color={colours.ink} /></PopMenu>}
      {asked === "new" && (
        <NameDialog
          title="New folder" confirm="Create" onClose={close} onDone={({ folder }) => { onOpen(folder?.folderId); reload(); }}
          perform={(name: string, key: string) => unwrap(api.POST("/v1/groups/{groupId}/folders", { params: { path: { groupId }, header: withKey(key) }, body: { name } }))}
        />
      )}
      {asked === "rename" && open && (
        <NameDialog
          title={`Rename “${open.name}”`} confirm="Rename" name={open.name} onClose={close} onDone={reload}
          perform={(name, key) => unwrap(api.PATCH("/v1/groups/{groupId}/folders/{folderId}", { params: { path: { groupId, folderId: open.folderId }, header: withKey(key) }, body: { name } }))}
        />
      )}
      {open && (
        <ConfirmDialog
          isOpen={asked === "delete"} onClose={close} title={`Delete the folder “${open.name}”?`} confirm="Delete folder" confirming="Deleting" messages={MESSAGES}
          explanation="Only the folder goes. Its photos stay in the album."
          perform={(key) => unwrap(api.DELETE("/v1/groups/{groupId}/folders/{folderId}", { params: { path: { groupId, folderId: open.folderId }, header: withKey(key) } }))}
          onDone={() => { toast("The folder was deleted. Its photos are still in the album."); onOpen(undefined); }}
        />
      )}
    </View>
  );
}

function NameDialog<Output>({ title, confirm, name = "", perform, onClose, onDone }: {
  title: string; confirm: string; name?: string; perform: (name: string, key: string) => Promise<Output>; onClose: () => void; onDone: (output: Output) => void;
}) {
  const [text, setText] = useState(name);
  const [problem, setProblem] = useState<string>();
  const save = useAction(perform);
  const submit = () => {
    const wanted = text.trim();
    setProblem(wanted ? undefined : "Enter a name.");
    if (wanted) void save.run(wanted, (output) => { onClose(); onDone(output); });
  };
  return (
    <Dialog title={title} isOpen isBusy={save.isPending} onClose={onClose}>
      <Field label="Name" maxLength={FOLDER_LENGTH} value={text} onChangeText={setText} error={problem} editable={!save.isPending} onSubmitEditing={submit} />
      <ErrorNote error={save.error} messages={MESSAGES} />
      <Button label={confirm} busyLabel="Saving" isBusy={save.isPending} onPress={submit} />
    </Dialog>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: "row", alignItems: "center", gap: 6 },
  chips: { gap: 8, alignItems: "center" },
  chip: { minHeight: 44, borderRadius: 22, borderWidth: 1, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", gap: 7 },
  more: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
});
