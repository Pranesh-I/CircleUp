"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useId, useRef, useState } from "react";
import { ConfirmAction } from "@/components/confirm-action";
import { ErrorNotice } from "@/components/error-notice";
import { Icon } from "@/components/icon";
import Link from "@/components/link";
import { toast } from "@/components/toasts";
import { Button, Field } from "@/components/ui";
import { useAction } from "@/components/use-action";
import { unwrap, withKey } from "@/lib/api/client";
import { FOLDER_LENGTH } from "@/lib/photo-upload";

export interface AlbumFolder { folderId: string; name: string; photoCount: number; /** Who created it, and the owner of the group. Media checks that again. */ canChange: boolean }

const MESSAGES = {
  ALREADY_EXISTS: "There is already a folder with this name.", RESOURCE_EXHAUSTED: "This group has as many folders as it can have.",
  NOT_FOUND: "This folder was deleted.", PERMISSION_DENIED: "Only the person who created this folder or the group’s owner can do this.",
};

/** The way into each folder, and what can be done with the open one. */
export function Folders({ groupId, path, folders, chosen, canAdd }: { groupId: string; path: string; folders: AlbumFolder[]; chosen?: AlbumFolder; canAdd: boolean }) {
  const router = useRouter();
  const inGroup = { groupId };
  const pathTo = (folderId: string) => `${path}?${new URLSearchParams({ folder: folderId })}`;
  if (!folders.length && !canAdd) return null;
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2">
      {folders.length > 0 && (
        <nav aria-label="Folders" className="contents">
          <Link href={path} aria-current={chosen ? undefined : "page"} className="folder-tab">All photos</Link>
          {folders.map(({ folderId, name, photoCount }) => (
            <Link key={folderId} href={pathTo(folderId)} aria-current={folderId === chosen?.folderId ? "page" : undefined} className="folder-tab">
              <Icon name="folder" /><span className="truncate">{name}</span><span className="text-sm">{photoCount}</span>
            </Link>
          ))}
        </nav>
      )}
      {canAdd && (
        <NameDialog
          label="New folder" title="New folder" confirm="Create"
          perform={(api, name, key) => unwrap(api.POST("/v1/groups/{groupId}/folders", { params: { path: inGroup, header: withKey(key) }, body: { name } }))}
          onDone={({ folder }) => { router.push(folder ? pathTo(folder.folderId) : path); router.refresh(); }}
        />
      )}
      {chosen?.canChange && (
        <>
          <NameDialog
            key={chosen.name} label="Rename" title={`Rename “${chosen.name}”`} confirm="Rename" name={chosen.name}
            perform={(api, name, key) => unwrap(api.PATCH("/v1/groups/{groupId}/folders/{folderId}", { params: { path: { groupId, folderId: chosen.folderId }, header: withKey(key) }, body: { name } }))}
            onDone={() => router.refresh()}
          />
          <ConfirmAction
            label="Delete folder" title={`Delete the folder “${chosen.name}”?`} confirm="Delete folder" confirming="Deleting…" messages={MESSAGES}
            perform={(api, key) => unwrap(api.DELETE("/v1/groups/{groupId}/folders/{folderId}", { params: { path: { groupId, folderId: chosen.folderId }, header: withKey(key) } }))}
            onDone={() => { toast("The folder was deleted. Its photos are still in the album."); router.push(path); router.refresh(); }}
          >
            Only the folder goes. Its photos stay in the album.
          </ConfirmAction>
        </>
      )}
    </div>
  );
}

function NameDialog<Output>({ label, title, confirm, name = "", perform, onDone }: {
  label: string; title: string; confirm: string; name?: string;
  perform: (api: Parameters<Parameters<typeof useAction<string, Output>>[0]>[0], name: string, key: string) => Promise<Output>; onDone: (output: Output) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const fieldId = useId();
  const [invalid, setInvalid] = useState<string>();
  const { run, pending, error } = useAction(perform);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const field = form.elements.namedItem("folder") as HTMLInputElement;
    const wanted = field.value.trim();
    setInvalid(wanted ? undefined : "Enter a name.");
    if (!wanted) return field.focus();
    void run(wanted, (output) => {
      dialog.current?.close();
      form.reset();
      onDone(output);
    });
  }
  return (
    <>
      <Button variant="secondary" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>{label}</Button>
      <dialog
        ref={dialog} aria-labelledby={titleId} onCancel={(event) => { if (pending) event.preventDefault(); }}
        className="dialog m-auto w-[min(28rem,calc(100%-2rem))] rounded-lg border border-line bg-surface p-5 text-ink backdrop:bg-black/50"
      >
        <h2 id={titleId} className="mb-3 text-lg font-bold break-words">{title}</h2>
        <form onSubmit={submit} noValidate autoComplete="off">
          <ErrorNotice error={error} messages={MESSAGES} />
          <Field name="folder" id={fieldId} label="Name" maxLength={FOLDER_LENGTH} defaultValue={name} error={invalid} />
          <div className="flex flex-wrap gap-3">
            <Button type="submit" disabled={pending}>{pending ? "Saving…" : confirm}</Button>
            <Button variant="secondary" disabled={pending} onClick={() => dialog.current?.close()}>Cancel</Button>
          </div>
        </form>
      </dialog>
    </>
  );
}
