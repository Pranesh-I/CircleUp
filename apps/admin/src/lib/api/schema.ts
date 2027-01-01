// Generated from gateway/openapi/openapi.v1.json by scripts/generate-api.mjs. Do not edit.
export interface paths {
    "/v1/accounts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Create the account for a verified sign-in. The organization invitation is required. The global rules, the rules of the organization's region and its own rules apply. The account keeps that region. */
        post: operations["registerAccount"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/accounts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Limited to the caller's admin scope. Contacts and memberships outside it are omitted. */
        get: operations["adminListAccounts"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/accounts/{accountId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["adminGetAccount"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/accounts/{accountId}/reinstate": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Platform administrators only. Publishes AuditRecorded in the same transaction. Ended calls and sharing do not resume. */
        post: operations["reinstateAccount"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/accounts/{accountId}/suspend": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Platform administrators only. Also ends active sessions, calls and location sharing within 5 seconds. Publishes AuditRecorded in the same transaction. */
        post: operations["suspendAccount"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/audit": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listAuditEntries"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/groups": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Limited to the caller's admin scope. */
        get: operations["adminListGroups"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/groups/{groupId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["adminGetGroup"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/groups/{groupId}/reinstate": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["reinstateGroup"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/groups/{groupId}/suspend": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["suspendGroup"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/reports": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Organization administrators see reports from their organization's groups. Platform administrators see all others. */
        get: operations["listReports"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/reports/{reportId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getReport"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/reports/{reportId}/photo/delete": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Same access rule. Deletes the photo and records the audit event in one transaction. Does not resolve the report. */
        post: operations["deleteReportedPhoto"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/reports/{reportId}/photo/view": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description For the administrators who handle the report, while the report is open. Reaches only the reported photo, through its report. The audit event is committed before the link is returned. Without it there is no link. No link is issued once the report is closed. A link expires at most 60 seconds after the access check, so one issued just before the report closed can outlive it by that long. */
        post: operations["viewReportedPhoto"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/reports/{reportId}/resolve": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Close a report as RESOLVED or DISMISSED. It cannot be reopened. No new link to its photo is issued from then on; a link issued before still works until it expires, at most 60 seconds. */
        post: operations["resolveReport"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/reports/{reportId}/review": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Mark an OPEN report as REVIEWING. The same administrators as ListReports. */
        post: operations["startReportReview"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/rules": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listRuleRevisions"];
        put?: never;
        /** @description Publish an immutable revision. Takes effect on the next authorization decision. */
        post: operations["createRuleRevision"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/rules/active": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description The active revision for one scope, plus the composed result. */
        get: operations["getActiveRules"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/groups": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listMyGroups"];
        put?: never;
        /** @description The caller becomes the owner. The group is PENDING until it has the minimum members. */
        post: operations["createGroup"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/groups/{groupId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getGroup"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["updateGroup"];
        trace?: never;
    };
    "/v1/groups/{groupId}/balances": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getBalances"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/groups/{groupId}/calls": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listCalls"];
        put?: never;
        /** @description Ring the group. Returns the existing call if one is active. */
        post: operations["startCall"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/groups/{groupId}/calls/{callId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getCall"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/groups/{groupId}/calls/{callId}/decline": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["declineCall"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/groups/{groupId}/calls/{callId}/end": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description For everybody. The person who started the call or the group owner. An owner who ends another member's call is audited in the same transaction. */
        post: operations["endCall"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/groups/{groupId}/calls/{callId}/join": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Reserve a seat and return a token limited to this room. */
        post: operations["joinCall"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/groups/{groupId}/calls/{callId}/leave": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Always allowed, even if Group is unavailable. */
        post: operations["leaveCall"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/groups/{groupId}/calls/{callId}/media-state": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /** @description The caller's own microphone and camera state. */
        put: operations["setMediaState"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/groups/{groupId}/close": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Only the owner, and only as the last member. Otherwise fails with GROUP_HAS_MEMBERS. Debts stay and can still be settled by the people they concern. */
        post: operations["closeGroup"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/groups/{groupId}/debts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description A smaller set of payments that gives the same balances. */
        get: operations["getSimplifiedDebts"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/groups/{groupId}/debts/{debtorAccountId}/remind": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Ask a member for what they owe the caller directly. Once in 24 hours for each of them in a group. */
        post: operations["remindDebtor"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/groups/{groupId}/events": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listEvents"];
        put?: never;
        post: operations["createEvent"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/groups/{groupId}/events/{eventId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getEvent"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** @description The creator or the group owner. Moving the start time reschedules reminders. A changed time, place or start action, or a cancellation, notifies the creator and everyone who answered yes or maybe, except the person who did it. */
        patch: operations["updateEvent"];
        trace?: never;
    };
    "/v1/groups/{groupId}/events/{eventId}/call-or-notify": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description The creator or the group owner. Start the group call or notify the members now, instead of waiting for the start time. Also notifies the creator if the owner did it. */
        post: operations["callOrNotify"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/groups/{groupId}/events/{eventId}/cancel": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description The creator or the group owner. Notifies like UpdateEvent. */
        post: operations["cancelEvent"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/groups/{groupId}/events/{eventId}/day": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Circle Day: who is on the way or has arrived, and which photos and expenses belong to the event. */
        get: operations["getCircleDay"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/groups/{groupId}/events/{eventId}/journey": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /** @description The caller's own way to the event. Being on the way or there also answers yes. It says nothing about where the caller is, and neither starts nor stops sharing the location. The same step again keeps its first time. */
        put: operations["setJourney"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/groups/{groupId}/events/{eventId}/rsvp": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /** @description The caller's own answer. */
        put: operations["setRsvp"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/groups/{groupId}/events/{eventId}/rsvps": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listRsvps"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/groups/{groupId}/expenses": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listExpenses"];
        put?: never;
        /** @description The first expense fixes the group's ledger currency. */
        post: operations["createExpense"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/groups/{groupId}/expenses/{expenseId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getExpense"];
        /** @description Only the creator. Replace the expense with balanced correcting entries. */
        put: operations["updateExpense"];
        post?: never;
        /** @description Only the creator. Reverse the expense. Ledger history is kept. */
        delete: operations["voidExpense"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/groups/{groupId}/folders": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description All of them, by name. */
        get: operations["listFolders"];
        put?: never;
        /** @description Any member of an ACTIVE group. At most 100 in a group, each with a name of its own. */
        post: operations["createFolder"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/groups/{groupId}/folders/{folderId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** @description The folder's creator or the group owner. Its photos stay in the album. */
        delete: operations["deleteFolder"];
        options?: never;
        head?: never;
        /** @description The folder's creator or the group owner. */
        patch: operations["renameFolder"];
        trace?: never;
    };
    "/v1/groups/{groupId}/invitations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listGroupInvitations"];
        put?: never;
        post: operations["createInvitation"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/groups/{groupId}/invitations/{invitationId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete: operations["revokeInvitation"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/groups/{groupId}/leave": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Never blocked by the minimum size. An owner transfers ownership first, unless alone. */
        post: operations["leaveGroup"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/groups/{groupId}/location/live": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getLiveLocations"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/groups/{groupId}/location/pins": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listPins"];
        put?: never;
        post: operations["createPin"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/groups/{groupId}/location/pins/{pinId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete: operations["deletePin"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/groups/{groupId}/location/sessions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["startSharing"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/groups/{groupId}/location/sessions/{sessionId}/positions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Queue the latest position. Acceptance does not mean it was stored. */
        post: operations["publishPosition"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/groups/{groupId}/location/sessions/{sessionId}/stop": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Always allowed for the session's owner, even if Group is unavailable. */
        post: operations["stopSharing"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/groups/{groupId}/members": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listMembers"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/groups/{groupId}/members/{accountId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** @description Only the owner. Administrators cannot remove group members. */
        delete: operations["removeMember"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/groups/{groupId}/messages": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Current members only. An open conversation asks again with after_change. */
        get: operations["listChatMessages"];
        put?: never;
        /** @description Any member of an ACTIVE group. A repeated Idempotency-Key returns the first message. */
        post: operations["sendChatMessage"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/groups/{groupId}/messages/read": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description The caller has seen the conversation up to this place. An earlier place than the known one changes nothing. */
        post: operations["markChatRead"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/groups/{groupId}/messages/{messageId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** @description Only the author. The text is erased and the message stays as deleted. */
        delete: operations["deleteChatMessage"];
        options?: never;
        head?: never;
        /** @description Only the author, within 15 minutes of sending. Later it fails with FAILED_PRECONDITION. The text from before is not kept. */
        patch: operations["editChatMessage"];
        trace?: never;
    };
    "/v1/groups/{groupId}/messages/{messageId}/reaction": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /** @description One reaction of each member for each message. Another one replaces it, and none removes it. Repeating it changes nothing. */
        put: operations["setChatReaction"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/groups/{groupId}/photos": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listPhotos"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/groups/{groupId}/photos/move": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Into a folder, or out of any. Each photo by its uploader or the group owner. All of them or none. */
        post: operations["movePhotos"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/groups/{groupId}/photos/{photoId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getPhoto"];
        put?: never;
        post?: never;
        /** @description The uploader or the group owner. An owner who deletes another member's photo is audited in the same transaction. */
        delete: operations["deletePhoto"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/groups/{groupId}/photos/{photoId}/download-url": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Signed for at most 60 seconds. Do not cache. */
        post: operations["createDownloadUrl"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/groups/{groupId}/polls": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description The newest first. */
        get: operations["listPolls"];
        put?: never;
        /** @description Any member of an ACTIVE group. */
        post: operations["createPoll"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/groups/{groupId}/polls/{pollId}/close": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description The creator or the group owner. Repeating it changes nothing. */
        post: operations["closePoll"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/groups/{groupId}/polls/{pollId}/vote": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /** @description The caller's own vote. Voting again replaces it. An empty option takes it back. */
        put: operations["votePoll"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/groups/{groupId}/rules": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getEffectiveRules"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/groups/{groupId}/settlements": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description A former member sees only settlements they are part of. */
        get: operations["listSettlements"];
        put?: never;
        /** @description A former member may propose, confirm, reject and cancel settlements of their own debts, also after the group has closed. This gives no other access to the group. */
        post: operations["proposeSettlement"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/groups/{groupId}/settlements/{settlementId}/cancel": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Only the proposer, before confirmation. */
        post: operations["cancelSettlement"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/groups/{groupId}/settlements/{settlementId}/confirm": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Only the participant who did not propose it may confirm. */
        post: operations["confirmSettlement"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/groups/{groupId}/settlements/{settlementId}/reject": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["rejectSettlement"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/groups/{groupId}/storage": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getStorageUsage"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/groups/{groupId}/transfer-ownership": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["transferOwnership"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/groups/{groupId}/uploads": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Reserve quota and return a short-lived signed upload. */
        post: operations["createUpload"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/groups/{groupId}/uploads/{uploadId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** @description Release the reserved quota. */
        delete: operations["abortUpload"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/groups/{groupId}/uploads/{uploadId}/complete": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Verify actual type, size, checksum and current limits, then publish. */
        post: operations["completeUpload"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/invitations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Pending invitations addressed to the caller's verified contacts. */
        get: operations["listMyInvitations"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/invitations/accept": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["acceptInvitation"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/invitations/decline": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["declineInvitation"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/invitations/resolve": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Preview a link before accepting. POST keeps the token out of URLs and logs. */
        post: operations["resolveInvitation"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/me": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getMyAccount"];
        put?: never;
        post?: never;
        /** @description Disable access immediately and publish AccountDeleted, in one transaction. Cannot be undone. Never refused because the caller is an organization's last administrator. */
        delete: operations["deleteMyAccount"];
        options?: never;
        head?: never;
        patch: operations["updateMyProfile"];
        trace?: never;
    };
    "/v1/me/blocks": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description All of them, the latest first. */
        get: operations["listBlockedAccounts"];
        put?: never;
        /** @description Somebody the caller shares or shared a group with, or who invited the caller. The other person is not told. The caller no longer sees that person's invitations and chat messages. Repeating it changes nothing. */
        post: operations["blockAccount"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/me/blocks/{accountId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete: operations["unblockAccount"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/me/contacts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["startContactVerification"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/me/contacts/{contactId}/confirm": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["confirmContactVerification"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/me/devices": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Register or refresh a push token. */
        post: operations["registerDevice"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/me/devices/{deviceId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete: operations["unregisterDevice"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/me/location/sessions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description The caller's active sessions, for the visible sharing indicator. */
        get: operations["listMySharing"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/me/muted-groups/{groupId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /** @description Silence one group on all devices of the caller, or hear it again. Its calls do not ring. Everything else of the group still appears in the list. */
        put: operations["setGroupMute"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/me/notification-preferences": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getPreferences"];
        put: operations["updatePreferences"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/me/notifications": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listNotifications"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/me/notifications/read-all": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["markAllNotificationsRead"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/me/notifications/{notificationId}/read": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["markNotificationRead"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/me/obligations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description The caller's own debts, including groups they have left and groups that have closed. */
        get: operations["getMyObligations"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/me/presence": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description The caller has the app open. Repeated every minute while that is so. Members of the same groups see it. */
        post: operations["reportPresence"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/me/sessions/revoke": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Sign out everywhere. */
        post: operations["revokeMySessions"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/me/unread-chats": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description The caller's groups with messages that the caller has not seen. Without the caller's own, deleted ones and those of blocked people. */
        get: operations["listUnreadChats"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organization-invitations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Pending invitations addressed to the caller's verified contacts. */
        get: operations["listMyOrganizationInvitations"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organization-invitations/accept": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Join another organization with the existing account. The invited address must be a verified contact of the caller, who must meet the organization's current age rules. Repeats return the same membership. */
        post: operations["acceptOrganizationInvitation"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organization-invitations/decline": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["declineOrganizationInvitation"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Organizations the caller belongs to, or all for platform admins. */
        get: operations["listOrganizations"];
        put?: never;
        /** @description Platform admins only. */
        post: operations["createOrganization"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{organizationId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getOrganization"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["updateOrganization"];
        trace?: never;
    };
    "/v1/organizations/{organizationId}/invitations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Administrators of the organization only. */
        get: operations["listOrganizationInvitations"];
        put?: never;
        /** @description Administrators of the organization and platform administrators. */
        post: operations["createOrganizationInvitation"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{organizationId}/invitations/{invitationId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** @description Withdraw a pending invitation. Administrators of the organization only. */
        delete: operations["revokeOrganizationInvitation"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{organizationId}/leave": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Like RemoveOrganizationMember, for the caller. Refused for the last administrator until another eligible member is appointed: LAST_ORGANIZATION_ADMIN. */
        post: operations["leaveOrganization"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{organizationId}/members": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Administrators of the organization and platform administrators only. */
        get: operations["listOrganizationMembers"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{organizationId}/members/{accountId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /** @description Administrators of the organization. Platform administrators too, to restore an organization that lost its administrators; this needs a reason and publishes AuditRecorded in the same transaction. A new administrator must be a member with an active account. The last administrator cannot step down: LAST_ORGANIZATION_ADMIN. */
        put: operations["setOrganizationMemberRole"];
        post?: never;
        /** @description Ends the membership, the administrator role and every right that comes from them, from the next request on. The platform account and its group memberships stay. Publishes AuditRecorded in the same transaction. The last administrator cannot remove themselves: LAST_ORGANIZATION_ADMIN. */
        delete: operations["removeOrganizationMember"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/profiles": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Display names and avatars of the caller, and of current and former members of a group the caller currently belongs to. Knowing an ID is not enough. All other IDs are omitted without saying why. Fails if membership cannot be checked. */
        get: operations["batchGetProfiles"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/reports": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description A photo or event can be reported only by a current member of its group. */
        post: operations["createReport"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
}
export type webhooks = Record<string, never>;
export interface components {
    schemas: {
        AbortUploadResponse: Record<string, never>;
        AcceptInvitationBody: {
            invitationId?: string;
            token?: string;
        };
        AcceptInvitationResponse: {
            group?: components["schemas"]["Group"];
        };
        AcceptOrganizationInvitationBody: {
            invitationId?: string;
            token?: string;
        };
        AcceptOrganizationInvitationResponse: {
            membership?: components["schemas"]["OrganizationMembership"];
        };
        Account: {
            accountId: string;
            displayName: string;
            avatarUrl: string;
            status: components["schemas"]["AccountStatus"];
            platformRole: components["schemas"]["PlatformRole"];
            ageAssurance: components["schemas"]["AgeAssurance"];
            contacts: components["schemas"]["Contact"][];
            organizations: components["schemas"]["OrganizationMembership"][];
            /** Format: date-time */
            createTime?: string;
        };
        /** @enum {string} */
        AccountStatus: "ACCOUNT_STATUS_UNSPECIFIED" | "ACCOUNT_STATUS_ACTIVE" | "ACCOUNT_STATUS_SUSPENDED" | "ACCOUNT_STATUS_DELETED";
        AdminGetAccountResponse: {
            account?: components["schemas"]["Account"];
        };
        AdminGetGroupResponse: {
            group?: components["schemas"]["Group"];
            members: components["schemas"]["Member"][];
        };
        AdminListAccountsResponse: {
            accounts: components["schemas"]["Account"][];
            nextPageToken: string;
        };
        AdminListGroupsResponse: {
            groups: components["schemas"]["Group"][];
            nextPageToken: string;
        };
        /** @enum {string} */
        AgeAssurance: "AGE_ASSURANCE_UNSPECIFIED" | "AGE_ASSURANCE_SELF_DECLARED";
        AuditEntry: {
            entryId: string;
            actorAccountId: string;
            operation: components["schemas"]["AuditOperation"];
            targetId: string;
            reason: string;
            /**
             * Format: date-time
             * @description When the action happened.
             */
            createTime?: string;
            /** @description The service that performed the action. */
            producer: string;
            /** @description Set for reported photos. */
            reportId: string;
            /** @description Set for an action of a group owner. */
            groupId: string;
        };
        /** @enum {string} */
        AuditOperation: "AUDIT_OPERATION_UNSPECIFIED" | "AUDIT_OPERATION_ACCOUNT_SUSPENDED" | "AUDIT_OPERATION_ACCOUNT_REINSTATED" | "AUDIT_OPERATION_GROUP_SUSPENDED" | "AUDIT_OPERATION_GROUP_REINSTATED" | "AUDIT_OPERATION_RULES_PUBLISHED" | "AUDIT_OPERATION_REPORT_RESOLVED" | "AUDIT_OPERATION_REPORTED_PHOTO_VIEWED" | "AUDIT_OPERATION_REPORTED_PHOTO_DELETED" | "AUDIT_OPERATION_ORGANIZATION_MEMBER_REMOVED" | "AUDIT_OPERATION_PHOTO_DELETED_BY_OWNER" | "AUDIT_OPERATION_CALL_ENDED_BY_OWNER" | "AUDIT_OPERATION_ORGANIZATION_ADMIN_APPOINTED";
        Balance: {
            accountId: string;
            /**
             * Format: int64
             * @description Positive when the group owes this account. Balances sum to zero.
             */
            netMinor: string;
        };
        BatchGetProfilesResponse: {
            profiles: components["schemas"]["Profile"][];
        };
        BlockAccountBody: {
            blockedAccountId?: string;
            /** @description An open invitation to the caller's verified contact. Blocks the person who sent it. */
            invitationId?: string;
        };
        BlockAccountResponse: Record<string, never>;
        BlockedAccount: {
            accountId: string;
            /** @description Empty if it is not known at the moment. */
            displayName: string;
            /** Format: date-time */
            createTime?: string;
        };
        Call: {
            callId: string;
            groupId: string;
            initiatorAccountId: string;
            kind: components["schemas"]["CallKind"];
            status: components["schemas"]["CallStatus"];
            participants: components["schemas"]["Participant"][];
            /** Format: int32 */
            maximumParticipants: number;
            /** Format: date-time */
            startTime?: string;
            /**
             * Format: date-time
             * @description Original start plus the current maximum duration.
             */
            endDeadline?: string;
            /** Format: date-time */
            endTime?: string;
            eventId: string;
        };
        /** @enum {string} */
        CallKind: "CALL_KIND_UNSPECIFIED" | "CALL_KIND_AUDIO" | "CALL_KIND_VIDEO";
        CallOrNotifyBody: {
            action?: components["schemas"]["StartAction"];
            /** @description For CALL only. AUDIO when omitted. */
            callKind?: components["schemas"]["CallKind"];
        };
        CallOrNotifyResponse: {
            /** @description Set for CALL. */
            callId: string;
        };
        /** @enum {string} */
        CallStatus: "CALL_STATUS_UNSPECIFIED" | "CALL_STATUS_RINGING" | "CALL_STATUS_ACTIVE" | "CALL_STATUS_ENDED";
        CancelEventResponse: {
            event?: components["schemas"]["Event"];
        };
        CancelSettlementResponse: {
            settlement?: components["schemas"]["Settlement"];
        };
        ChatMessage: {
            messageId: string;
            /**
             * Format: int64
             * @description The place in the conversation. Never changes.
             */
            sequence: string;
            /**
             * Format: int64
             * @description From one increasing sequence of the group. Deleting or editing a message, or reacting to it, gives it a new, higher one.
             */
            change: string;
            accountId: string;
            /** @description Empty once deleted, and for a photo without words. */
            text: string;
            /** Format: date-time */
            createTime?: string;
            deleted: boolean;
            /** @description The caller has blocked the author. The text is left out and deleted is set, so that an older app shows nothing of it either. */
            hidden: boolean;
            /** @description Absent unless this message answers another one. An app that has the newer state of that message shows it instead. */
            quote?: components["schemas"]["ChatQuote"];
            /** @description At most one entry for each kind. */
            reactions: components["schemas"]["ChatReaction"][];
            /**
             * Format: date-time
             * @description Absent if the message was never edited.
             */
            editTime?: string;
            /** @description A photo of the group's album, or empty. Media decides who may load it, so an app says that it is not available when loading fails, for example after the photo was deleted. */
            photoId: string;
        };
        ChatQuote: {
            messageId: string;
            /** @description This and the next two are empty if the message was deleted or the caller has blocked its author. */
            accountId: string;
            /** @description At most the first 200 characters. */
            text: string;
            photoId: string;
        };
        ChatReaction: {
            kind: components["schemas"]["ChatReactionKind"];
            /** @description Who reacted, first one first. Without people whom the caller has blocked. Never empty. */
            accountIds: string[];
        };
        /** @enum {string} */
        ChatReactionKind: "CHAT_REACTION_KIND_UNSPECIFIED" | "CHAT_REACTION_KIND_THUMBS_UP" | "CHAT_REACTION_KIND_HEART" | "CHAT_REACTION_KIND_LAUGH" | "CHAT_REACTION_KIND_SURPRISED" | "CHAT_REACTION_KIND_SAD" | "CHAT_REACTION_KIND_THANKS";
        CircleDay: {
            /** @description Of current members. The first to arrive first, then those on the way. */
            journeys: components["schemas"]["Journey"][];
            /**
             * Format: date-time
             * @description When journeys can be set. A cancelled event takes none.
             */
            journeyOpenTime?: string;
            /** Format: date-time */
            journeyCloseTime?: string;
            /**
             * Format: date-time
             * @description Photos that were added to the group from and before these moments belong to the day: people often add them later.
             */
            photoStartTime?: string;
            /** Format: date-time */
            photoEndTime?: string;
            /**
             * Format: date-time
             * @description The same for the expense_time of expenses. It is often only a date, kept as noon in UTC, so these are whole days where the event takes place.
             */
            expenseStartTime?: string;
            /** Format: date-time */
            expenseEndTime?: string;
        };
        CloseGroupResponse: {
            group?: components["schemas"]["Group"];
        };
        ClosePollResponse: {
            poll?: components["schemas"]["Poll"];
        };
        CompleteUploadResponse: {
            photo?: components["schemas"]["Photo"];
        };
        ConfirmContactVerificationBody: {
            code?: string;
        };
        ConfirmContactVerificationResponse: {
            contact?: components["schemas"]["Contact"];
        };
        ConfirmSettlementResponse: {
            settlement?: components["schemas"]["Settlement"];
        };
        Contact: {
            contactId: string;
            kind: components["schemas"]["ContactKind"];
            address: string;
            verified: boolean;
        };
        /** @enum {string} */
        ContactKind: "CONTACT_KIND_UNSPECIFIED" | "CONTACT_KIND_EMAIL" | "CONTACT_KIND_PHONE";
        CreateDownloadUrlBody: {
            variant?: components["schemas"]["PhotoVariant"];
        };
        CreateDownloadUrlResponse: {
            download?: components["schemas"]["SignedRequest"];
        };
        CreateEventBody: {
            title?: string;
            description?: string;
            place?: components["schemas"]["Place"];
            /** Format: date-time */
            startTime?: string;
            /** Format: date-time */
            endTime?: string;
            timeZone?: string;
            startAction?: components["schemas"]["StartAction"];
            reminderMinutesBefore?: number[];
            /** @description For CALL only. AUDIO when omitted. */
            callKind?: components["schemas"]["CallKind"];
            /** @description A closed poll of this group whose result becomes this event. Only the poll's creator or the group owner, and only once. */
            pollId?: string;
        };
        CreateEventResponse: {
            event?: components["schemas"]["Event"];
        };
        CreateExpenseBody: {
            description?: string;
            payerAccountId?: string;
            currencyCode?: string;
            /** Format: int64 */
            amountMinor?: string;
            splitMethod?: components["schemas"]["SplitMethod"];
            /** @description For EQUAL, only account_id is read. */
            shares?: components["schemas"]["Share"][];
            /** Format: date-time */
            expenseTime?: string;
        };
        CreateExpenseResponse: {
            expense?: components["schemas"]["Expense"];
        };
        CreateFolderBody: {
            /** @description 1 to 60 characters. */
            name?: string;
        };
        CreateFolderResponse: {
            folder?: components["schemas"]["Folder"];
        };
        CreateGroupBody: {
            name?: string;
            description?: string;
            /** @description The caller must be a member. The group takes its region from trusted data, not from the client. */
            organizationId?: string;
        };
        CreateGroupResponse: {
            group?: components["schemas"]["Group"];
        };
        CreateInvitationBody: {
            channel?: components["schemas"]["InvitationChannel"];
            /** @description Email or E.164 phone number. Empty for LINK. */
            address?: string;
        };
        CreateInvitationResponse: {
            invitation?: components["schemas"]["Invitation"];
            /** @description Returned once, for LINK only. */
            token: string;
        };
        CreateOrganizationBody: {
            name?: string;
            region?: string;
        };
        CreateOrganizationInvitationBody: {
            kind?: components["schemas"]["ContactKind"];
            address?: string;
        };
        CreateOrganizationInvitationResponse: {
            invitationId: string;
            /** Format: date-time */
            expireTime?: string;
        };
        CreateOrganizationResponse: {
            organization?: components["schemas"]["Organization"];
        };
        CreatePinBody: {
            position?: components["schemas"]["Position"];
            label?: string;
        };
        CreatePinResponse: {
            pin?: components["schemas"]["Pin"];
        };
        CreatePollBody: {
            /** @description 1 to 200 characters. */
            question?: string;
            /** @description 2 to 10 different ones, each 1 to 100 characters. */
            options?: string[];
        };
        CreatePollResponse: {
            poll?: components["schemas"]["Poll"];
        };
        CreateReportBody: {
            subject?: components["schemas"]["ReportSubject"];
            subjectId?: string;
            groupId?: string;
            details?: string;
            category?: components["schemas"]["ReportCategory"];
        };
        CreateReportResponse: {
            report?: components["schemas"]["Report"];
        };
        CreateRuleRevisionBody: {
            scope?: components["schemas"]["RuleScope"];
            scopeId?: string;
            rules?: components["schemas"]["RuleSet"];
            /**
             * Format: int64
             * @description The revision being replaced. A stale value is rejected.
             */
            expectedRevision?: string;
            /** @description Required. Written to the audit log. */
            reason?: string;
        };
        CreateRuleRevisionResponse: {
            revision?: components["schemas"]["RuleRevision"];
            effective?: components["schemas"]["RuleSet"];
        };
        CreateUploadBody: {
            contentType?: string;
            /** Format: int64 */
            byteSize?: string;
            /** @description Lowercase hexadecimal. */
            sha256?: string;
            caption?: string;
            /** @description The photo's folder. It is left out if the folder is gone when the upload completes. */
            folderId?: string;
        };
        CreateUploadResponse: {
            uploadId: string;
            upload?: components["schemas"]["SignedRequest"];
        };
        Debt: {
            debtorAccountId: string;
            creditorAccountId: string;
            /** Format: int64 */
            amountMinor: string;
        };
        DeclineCallResponse: Record<string, never>;
        DeclineInvitationBody: {
            invitationId?: string;
            token?: string;
        };
        DeclineInvitationResponse: Record<string, never>;
        DeclineOrganizationInvitationBody: {
            invitationId?: string;
            token?: string;
        };
        DeclineOrganizationInvitationResponse: Record<string, never>;
        DeleteChatMessageResponse: Record<string, never>;
        DeleteFolderResponse: Record<string, never>;
        DeleteMyAccountResponse: {
            /** Format: date-time */
            deletionDueTime?: string;
        };
        DeletePhotoResponse: Record<string, never>;
        DeletePinResponse: Record<string, never>;
        DeleteReportedPhotoBody: {
            /** @description Required. Written to the audit log. */
            reason?: string;
        };
        DeleteReportedPhotoResponse: Record<string, never>;
        /** @enum {string} */
        DevicePlatform: "DEVICE_PLATFORM_UNSPECIFIED" | "DEVICE_PLATFORM_ANDROID" | "DEVICE_PLATFORM_IOS" | "DEVICE_PLATFORM_WEB";
        EditChatMessageBody: {
            /** @description As in SendChatMessageRequest. */
            text?: string;
        };
        EditChatMessageResponse: {
            message?: components["schemas"]["ChatMessage"];
        };
        EndCallResponse: {
            call?: components["schemas"]["Call"];
        };
        ErrorResponse: {
            error: {
                /** @description gRPC status name, for example NOT_FOUND. */
                code: string;
                /** @description ErrorReason name without its prefix, for example GROUP_FULL. New reasons may be added. */
                reason: string;
                message: string;
                requestId: string;
            };
        };
        Event: {
            eventId: string;
            groupId: string;
            title: string;
            description: string;
            place?: components["schemas"]["Place"];
            /** Format: date-time */
            startTime?: string;
            /** Format: date-time */
            endTime?: string;
            /** @description IANA name, for display. */
            timeZone: string;
            status: components["schemas"]["EventStatus"];
            startAction: components["schemas"]["StartAction"];
            reminderMinutesBefore: number[];
            /** @description Empty after the creator deleted their account. */
            creatorAccountId: string;
            rsvpCounts?: components["schemas"]["RsvpCounts"];
            myRsvp: components["schemas"]["RsvpAnswer"];
            /** Format: int64 */
            version: string;
            /** @description Set when start_action is CALL. */
            callKind: components["schemas"]["CallKind"];
        };
        /** @enum {string} */
        EventStatus: "EVENT_STATUS_UNSPECIFIED" | "EVENT_STATUS_SCHEDULED" | "EVENT_STATUS_STARTED" | "EVENT_STATUS_CANCELLED" | "EVENT_STATUS_ENDED";
        Expense: {
            expenseId: string;
            groupId: string;
            description: string;
            payerAccountId: string;
            /** @description ISO 4217. */
            currencyCode: string;
            /** Format: int64 */
            amountMinor: string;
            splitMethod: components["schemas"]["SplitMethod"];
            /** @description Exact amounts whose sum equals amount_minor. */
            shares: components["schemas"]["Share"][];
            status: components["schemas"]["ExpenseStatus"];
            creatorAccountId: string;
            /** Format: date-time */
            expenseTime?: string;
            /** Format: date-time */
            createTime?: string;
            /** Format: int64 */
            version: string;
        };
        /** @enum {string} */
        ExpenseStatus: "EXPENSE_STATUS_UNSPECIFIED" | "EXPENSE_STATUS_ACTIVE" | "EXPENSE_STATUS_VOIDED";
        Folder: {
            folderId: string;
            groupId: string;
            name: string;
            /** @description Empty after the creator deleted their account. */
            creatorAccountId: string;
            /** Format: int32 */
            photoCount: number;
            /** Format: date-time */
            createTime?: string;
        };
        GetActiveRulesResponse: {
            active?: components["schemas"]["RuleRevision"];
            effective?: components["schemas"]["RuleSet"];
        };
        GetBalancesResponse: {
            currencyCode: string;
            balances: components["schemas"]["Balance"][];
        };
        GetCallResponse: {
            call?: components["schemas"]["Call"];
        };
        GetCircleDayResponse: {
            day?: components["schemas"]["CircleDay"];
        };
        GetEffectiveRulesResponse: {
            rules?: components["schemas"]["RuleSet"];
            /** Format: int64 */
            rulesRevision: string;
        };
        GetEventResponse: {
            event?: components["schemas"]["Event"];
        };
        GetExpenseResponse: {
            expense?: components["schemas"]["Expense"];
        };
        GetGroupResponse: {
            group?: components["schemas"]["Group"];
        };
        GetLiveLocationsResponse: {
            locations: components["schemas"]["LiveLocation"][];
        };
        GetMyAccountResponse: {
            account?: components["schemas"]["Account"];
        };
        GetMyObligationsResponse: {
            obligations: components["schemas"]["Obligation"][];
        };
        GetOrganizationResponse: {
            organization?: components["schemas"]["Organization"];
        };
        GetPhotoResponse: {
            photo?: components["schemas"]["Photo"];
        };
        GetPreferencesResponse: {
            preferences?: components["schemas"]["Preferences"];
        };
        GetReportResponse: {
            report?: components["schemas"]["Report"];
        };
        GetSimplifiedDebtsResponse: {
            currencyCode: string;
            debts: components["schemas"]["Debt"][];
        };
        GetStorageUsageResponse: {
            /**
             * Format: int64
             * @description Validated originals. Thumbnails do not count.
             */
            usedBytes: string;
            /** Format: int64 */
            reservedBytes: string;
            /** Format: int64 */
            limitBytes: string;
        };
        Group: {
            groupId: string;
            name: string;
            description: string;
            status: components["schemas"]["GroupStatus"];
            /** @description The organization's region, or the creator's for an independent group. Fixed at creation. Returned to administrators only, because it can reveal the creator's region. */
            region: string;
            /** @description Empty when the group belongs to no organization. */
            organizationId: string;
            ownerAccountId: string;
            /** Format: int32 */
            memberCount: number;
            /** Format: date-time */
            createTime?: string;
            /** Format: int64 */
            version: string;
            /** @description Until the owner chooses one: number FNV-1a (32 bits, of the lower-case text of group_id) modulo 9, plus 1. An app that gets UNSPECIFIED from an older server calculates the same. */
            colour: components["schemas"]["GroupColour"];
            /** @description Photos of the group's album, chosen by the owner. Empty for none. Media decides who may load them, so an app shows the group without a picture when loading fails, for example after the photo was deleted. */
            picturePhotoId: string;
            bannerPhotoId: string;
        };
        /** @enum {string} */
        GroupColour: "GROUP_COLOUR_UNSPECIFIED" | "GROUP_COLOUR_BLUE" | "GROUP_COLOUR_ORANGE" | "GROUP_COLOUR_YELLOW" | "GROUP_COLOUR_GREEN" | "GROUP_COLOUR_TEAL" | "GROUP_COLOUR_PINK" | "GROUP_COLOUR_VIOLET" | "GROUP_COLOUR_RED" | "GROUP_COLOUR_LIME";
        /** @enum {string} */
        GroupStatus: "GROUP_STATUS_UNSPECIFIED" | "GROUP_STATUS_PENDING" | "GROUP_STATUS_ACTIVE" | "GROUP_STATUS_RESTRICTED" | "GROUP_STATUS_SUSPENDED" | "GROUP_STATUS_CLOSED";
        /** @enum {string} */
        ImageType: "IMAGE_TYPE_UNSPECIFIED" | "IMAGE_TYPE_JPEG" | "IMAGE_TYPE_PNG" | "IMAGE_TYPE_WEBP";
        Invitation: {
            invitationId: string;
            groupId: string;
            groupName: string;
            inviterAccountId: string;
            channel: components["schemas"]["InvitationChannel"];
            status: components["schemas"]["InvitationStatus"];
            /** Format: date-time */
            expireTime?: string;
            /** @description Masked, for example a***@example.com. Empty for a link. */
            addressHint: string;
            inviterDisplayName: string;
        };
        /** @enum {string} */
        InvitationChannel: "INVITATION_CHANNEL_UNSPECIFIED" | "INVITATION_CHANNEL_LINK" | "INVITATION_CHANNEL_EMAIL" | "INVITATION_CHANNEL_PHONE";
        /** @enum {string} */
        InvitationStatus: "INVITATION_STATUS_UNSPECIFIED" | "INVITATION_STATUS_PENDING" | "INVITATION_STATUS_ACCEPTED" | "INVITATION_STATUS_DECLINED" | "INVITATION_STATUS_REVOKED" | "INVITATION_STATUS_EXPIRED";
        JoinCallResponse: {
            call?: components["schemas"]["Call"];
            serverUrl: string;
            accessToken: string;
            /** Format: date-time */
            tokenExpireTime?: string;
            /** @description Always true for a call started by an event. The client joins with microphone and camera off and turns each on only when the user does so. */
            joinWithMediaOff: boolean;
        };
        Journey: {
            accountId: string;
            /** @description ON_THE_WAY or ARRIVED. */
            step: components["schemas"]["JourneyStep"];
            /**
             * Format: date-time
             * @description Empty for somebody who only said that they are there.
             */
            leaveTime?: string;
            /** Format: date-time */
            arriveTime?: string;
        };
        /** @enum {string} */
        JourneyStep: "JOURNEY_STEP_UNSPECIFIED" | "JOURNEY_STEP_NONE" | "JOURNEY_STEP_ON_THE_WAY" | "JOURNEY_STEP_ARRIVED";
        LeaveCallResponse: Record<string, never>;
        LeaveGroupResponse: Record<string, never>;
        LeaveOrganizationResponse: Record<string, never>;
        ListAuditEntriesResponse: {
            entries: components["schemas"]["AuditEntry"][];
            nextPageToken: string;
        };
        ListBlockedAccountsResponse: {
            accounts: components["schemas"]["BlockedAccount"][];
        };
        ListCallsResponse: {
            calls: components["schemas"]["Call"][];
            nextPageToken: string;
        };
        ListChatMessagesResponse: {
            /** @description Without after_change: the newest matching messages, oldest first. */
            messages: components["schemas"]["ChatMessage"][];
            /**
             * Format: int64
             * @description Send this as the next after_change.
             */
            latestChange: string;
            /** @description There are more: later changes with after_change, otherwise older messages. */
            more: boolean;
        };
        ListEventsResponse: {
            events: components["schemas"]["Event"][];
            nextPageToken: string;
        };
        ListExpensesResponse: {
            expenses: components["schemas"]["Expense"][];
            nextPageToken: string;
        };
        ListFoldersResponse: {
            folders: components["schemas"]["Folder"][];
        };
        ListGroupInvitationsResponse: {
            invitations: components["schemas"]["Invitation"][];
            nextPageToken: string;
        };
        ListMembersResponse: {
            members: components["schemas"]["Member"][];
            nextPageToken: string;
        };
        ListMyGroupsResponse: {
            groups: components["schemas"]["Group"][];
            nextPageToken: string;
        };
        ListMyInvitationsResponse: {
            invitations: components["schemas"]["Invitation"][];
            nextPageToken: string;
        };
        ListMyOrganizationInvitationsResponse: {
            invitations: components["schemas"]["OrganizationInvitation"][];
            nextPageToken: string;
        };
        ListMySharingResponse: {
            sessions: components["schemas"]["SharingSession"][];
        };
        ListNotificationsResponse: {
            notifications: components["schemas"]["Notification"][];
            /** Format: int32 */
            unreadCount: number;
            nextPageToken: string;
        };
        ListOrganizationInvitationsResponse: {
            invitations: components["schemas"]["OrganizationInvitation"][];
            nextPageToken: string;
        };
        ListOrganizationMembersResponse: {
            members: components["schemas"]["OrganizationMember"][];
            nextPageToken: string;
        };
        ListOrganizationsResponse: {
            organizations: components["schemas"]["Organization"][];
            nextPageToken: string;
        };
        ListPhotosResponse: {
            photos: components["schemas"]["Photo"][];
            nextPageToken: string;
        };
        ListPinsResponse: {
            pins: components["schemas"]["Pin"][];
        };
        ListPollsResponse: {
            polls: components["schemas"]["Poll"][];
            nextPageToken: string;
        };
        ListReportsResponse: {
            reports: components["schemas"]["Report"][];
            nextPageToken: string;
        };
        ListRsvpsResponse: {
            rsvps: components["schemas"]["Rsvp"][];
            nextPageToken: string;
        };
        ListRuleRevisionsResponse: {
            revisions: components["schemas"]["RuleRevision"][];
            nextPageToken: string;
        };
        ListSettlementsResponse: {
            settlements: components["schemas"]["Settlement"][];
            nextPageToken: string;
        };
        ListUnreadChatsResponse: {
            chats: components["schemas"]["UnreadChat"][];
        };
        LiveLocation: {
            accountId: string;
            sessionId: string;
            position?: components["schemas"]["Position"];
            /** Format: date-time */
            expireTime?: string;
        };
        MarkAllNotificationsReadResponse: Record<string, never>;
        MarkChatReadBody: {
            /**
             * Format: int64
             * @description The sequence of the last message that was seen.
             */
            sequence?: string;
        };
        MarkChatReadResponse: Record<string, never>;
        MarkNotificationReadResponse: Record<string, never>;
        Member: {
            accountId: string;
            role: components["schemas"]["MemberRole"];
            /** Format: date-time */
            joinTime?: string;
            /** @description Whether one of the person's apps is open now. False when it is not known. */
            online: boolean;
            /**
             * Format: date-time
             * @description When one of the person's apps was last open. Absent when it is not known.
             */
            lastSeenTime?: string;
        };
        /** @enum {string} */
        MemberRole: "MEMBER_ROLE_UNSPECIFIED" | "MEMBER_ROLE_MEMBER" | "MEMBER_ROLE_OWNER";
        MovePhotosBody: {
            /** @description 1 to 100. */
            photoIds?: string[];
            /** @description Empty takes the photos out of their folders. */
            folderId?: string;
        };
        MovePhotosResponse: Record<string, never>;
        Notification: {
            notificationId: string;
            kind: components["schemas"]["NotificationKind"];
            title: string;
            body: string;
            data: {
                [key: string]: string;
            };
            read: boolean;
            /** Format: date-time */
            createTime?: string;
        };
        /** @enum {string} */
        NotificationKind: "NOTIFICATION_KIND_UNSPECIFIED" | "NOTIFICATION_KIND_GROUP_INVITATION" | "NOTIFICATION_KIND_ORGANIZATION_INVITATION" | "NOTIFICATION_KIND_CONTACT_VERIFICATION" | "NOTIFICATION_KIND_MEMBERSHIP_CHANGED" | "NOTIFICATION_KIND_INCOMING_CALL" | "NOTIFICATION_KIND_CALL_ENDED" | "NOTIFICATION_KIND_EVENT_CREATED" | "NOTIFICATION_KIND_EVENT_CHANGED" | "NOTIFICATION_KIND_EVENT_REMINDER" | "NOTIFICATION_KIND_EVENT_STARTED" | "NOTIFICATION_KIND_EXPENSE_CHANGED" | "NOTIFICATION_KIND_SETTLEMENT_CHANGED" | "NOTIFICATION_KIND_ACCOUNT_NOTICE" | "NOTIFICATION_KIND_CHAT_MESSAGE";
        Obligation: {
            groupId: string;
            currencyCode: string;
            /** @description A pseudonymous reference if that account was deleted. */
            counterpartyAccountId: string;
            /**
             * Format: int64
             * @description Positive when the counterparty owes the caller.
             */
            netMinor: string;
            /** @description Empty if that account was deleted. */
            counterpartyDisplayName: string;
            /**
             * Format: date-time
             * @description Set while the caller has reminded them already: from then on they can again.
             */
            nextReminderTime?: string;
        };
        Organization: {
            organizationId: string;
            name: string;
            region: string;
            /** Format: int32 */
            memberCount: number;
            /** Format: date-time */
            createTime?: string;
        };
        OrganizationInvitation: {
            invitationId: string;
            organizationId: string;
            organizationName: string;
            /** Format: date-time */
            expireTime?: string;
            status: components["schemas"]["OrganizationInvitationStatus"];
            /** @description Masked, for example a***@example.com. */
            addressHint: string;
        };
        /** @enum {string} */
        OrganizationInvitationStatus: "ORGANIZATION_INVITATION_STATUS_UNSPECIFIED" | "ORGANIZATION_INVITATION_STATUS_PENDING" | "ORGANIZATION_INVITATION_STATUS_ACCEPTED" | "ORGANIZATION_INVITATION_STATUS_DECLINED" | "ORGANIZATION_INVITATION_STATUS_REVOKED" | "ORGANIZATION_INVITATION_STATUS_EXPIRED";
        OrganizationMember: {
            profile?: components["schemas"]["Profile"];
            role: components["schemas"]["OrganizationRole"];
            /** Format: date-time */
            joinTime?: string;
        };
        OrganizationMembership: {
            organizationId: string;
            role: components["schemas"]["OrganizationRole"];
            /** @description The organization's region. */
            region: string;
        };
        /** @enum {string} */
        OrganizationRole: "ORGANIZATION_ROLE_UNSPECIFIED" | "ORGANIZATION_ROLE_MEMBER" | "ORGANIZATION_ROLE_ADMIN";
        Participant: {
            accountId: string;
            status: components["schemas"]["ParticipantStatus"];
            audioMuted: boolean;
            videoMuted: boolean;
            /** Format: date-time */
            joinTime?: string;
        };
        /** @enum {string} */
        ParticipantStatus: "PARTICIPANT_STATUS_UNSPECIFIED" | "PARTICIPANT_STATUS_RINGING" | "PARTICIPANT_STATUS_JOINED" | "PARTICIPANT_STATUS_DECLINED" | "PARTICIPANT_STATUS_LEFT" | "PARTICIPANT_STATUS_REMOVED";
        Photo: {
            photoId: string;
            groupId: string;
            uploaderAccountId: string;
            status: components["schemas"]["PhotoStatus"];
            contentType: string;
            /** Format: int64 */
            byteSize: string;
            /** Format: int32 */
            width: number;
            /** Format: int32 */
            height: number;
            thumbnailReady: boolean;
            caption: string;
            /** Format: date-time */
            createTime?: string;
            /** @description Empty when the photo is in no folder. */
            folderId: string;
        };
        /** @enum {string} */
        PhotoStatus: "PHOTO_STATUS_UNSPECIFIED" | "PHOTO_STATUS_PROCESSING" | "PHOTO_STATUS_READY" | "PHOTO_STATUS_REJECTED";
        /** @enum {string} */
        PhotoVariant: "PHOTO_VARIANT_UNSPECIFIED" | "PHOTO_VARIANT_ORIGINAL" | "PHOTO_VARIANT_THUMBNAIL";
        Pin: {
            pinId: string;
            groupId: string;
            accountId: string;
            position?: components["schemas"]["Position"];
            label: string;
            /**
             * Format: date-time
             * @description 24 hours after creation.
             */
            expireTime?: string;
        };
        Place: {
            name?: string;
            address?: string;
            /** Format: double */
            latitude?: number;
            /** Format: double */
            longitude?: number;
        };
        /** @enum {string} */
        PlatformRole: "PLATFORM_ROLE_UNSPECIFIED" | "PLATFORM_ROLE_NONE" | "PLATFORM_ROLE_ADMIN";
        Poll: {
            pollId: string;
            groupId: string;
            question: string;
            /** @description In the order of the creator. */
            options: components["schemas"]["PollOption"][];
            /** @description Empty after the creator deleted their account. */
            creatorAccountId: string;
            closed: boolean;
            /** Format: date-time */
            createTime?: string;
            /** @description Empty if the caller has not voted. */
            myOptionId: string;
            /** @description The options with the most votes. More than one in a tie, none without votes. */
            leadingOptionIds: string[];
            /** @description The event that was made from the result. Empty if there is none. */
            eventId: string;
        };
        PollOption: {
            optionId: string;
            text: string;
            /**
             * Format: int32
             * @description Votes of current members.
             */
            votes: number;
        };
        Position: {
            /** Format: double */
            latitude?: number;
            /** Format: double */
            longitude?: number;
            /** Format: float */
            accuracyMeters?: number;
            /** Format: date-time */
            captureTime?: string;
        };
        Preferences: {
            pushEnabled?: boolean;
            emailEnabled?: boolean;
            smsEnabled?: boolean;
            mutedKinds?: components["schemas"]["NotificationKind"][];
            /** @description Notifications on phones say only what kind of news there is, without names and words. */
            hidePreviews?: boolean;
            /** @description Only SetGroupMute changes it. UpdatePreferences ignores it. */
            mutedGroupIds?: string[];
        };
        Profile: {
            accountId: string;
            displayName: string;
            avatarUrl: string;
        };
        ProposeSettlementBody: {
            payerAccountId?: string;
            payeeAccountId?: string;
            /** Format: int64 */
            amountMinor?: string;
        };
        ProposeSettlementResponse: {
            settlement?: components["schemas"]["Settlement"];
        };
        PublishPositionBody: {
            /**
             * Format: int64
             * @description Strictly increasing within a session. Older values are discarded.
             */
            sequence?: string;
            position?: components["schemas"]["Position"];
        };
        PublishPositionResponse: {
            /** Format: int64 */
            acceptedSequence: string;
        };
        RegisterAccountBody: {
            displayName?: string;
            /** @description ISO 8601 date. Self-declared and never returned by any method. */
            dateOfBirth?: string;
            organizationInvitationToken?: string;
        };
        RegisterAccountResponse: {
            account?: components["schemas"]["Account"];
        };
        RegisterDeviceBody: {
            platform?: components["schemas"]["DevicePlatform"];
            pushToken?: string;
        };
        RegisterDeviceResponse: {
            deviceId: string;
        };
        ReinstateAccountBody: {
            /** @description Required. Written to the audit log. */
            reason?: string;
        };
        ReinstateAccountResponse: {
            account?: components["schemas"]["Account"];
        };
        ReinstateGroupBody: {
            /** @description Required. Written to the audit log. */
            reason?: string;
        };
        ReinstateGroupResponse: {
            group?: components["schemas"]["Group"];
        };
        RejectSettlementResponse: {
            settlement?: components["schemas"]["Settlement"];
        };
        RemindDebtorResponse: {
            /** Format: date-time */
            nextReminderTime?: string;
        };
        ReminderSchedule: {
            minutesBefore?: number[];
        };
        RemoveMemberResponse: Record<string, never>;
        RemoveOrganizationMemberResponse: Record<string, never>;
        RenameFolderBody: {
            name?: string;
        };
        RenameFolderResponse: {
            folder?: components["schemas"]["Folder"];
        };
        Report: {
            reportId: string;
            subject: components["schemas"]["ReportSubject"];
            subjectId: string;
            groupId: string;
            reporterAccountId: string;
            details: string;
            status: components["schemas"]["ReportStatus"];
            resolution: string;
            /** Format: date-time */
            createTime?: string;
            /** Format: date-time */
            resolveTime?: string;
            category: components["schemas"]["ReportCategory"];
        };
        /** @enum {string} */
        ReportCategory: "REPORT_CATEGORY_UNSPECIFIED" | "REPORT_CATEGORY_HARASSMENT" | "REPORT_CATEGORY_INAPPROPRIATE_CONTENT" | "REPORT_CATEGORY_SPAM" | "REPORT_CATEGORY_SAFETY" | "REPORT_CATEGORY_OTHER";
        ReportPresenceResponse: Record<string, never>;
        /** @enum {string} */
        ReportStatus: "REPORT_STATUS_UNSPECIFIED" | "REPORT_STATUS_OPEN" | "REPORT_STATUS_RESOLVED" | "REPORT_STATUS_DISMISSED" | "REPORT_STATUS_REVIEWING";
        /** @enum {string} */
        ReportSubject: "REPORT_SUBJECT_UNSPECIFIED" | "REPORT_SUBJECT_ACCOUNT" | "REPORT_SUBJECT_GROUP" | "REPORT_SUBJECT_PHOTO" | "REPORT_SUBJECT_EVENT";
        ResolveInvitationBody: {
            token?: string;
        };
        ResolveInvitationResponse: {
            invitation?: components["schemas"]["Invitation"];
            /** Format: int32 */
            memberCount: number;
        };
        ResolveReportBody: {
            status?: components["schemas"]["ReportStatus"];
            resolution?: string;
        };
        ResolveReportResponse: {
            report?: components["schemas"]["Report"];
        };
        RevokeInvitationResponse: Record<string, never>;
        RevokeMySessionsResponse: Record<string, never>;
        RevokeOrganizationInvitationResponse: Record<string, never>;
        Rsvp: {
            accountId: string;
            answer: components["schemas"]["RsvpAnswer"];
            /** Format: date-time */
            answerTime?: string;
        };
        /** @enum {string} */
        RsvpAnswer: "RSVP_ANSWER_UNSPECIFIED" | "RSVP_ANSWER_YES" | "RSVP_ANSWER_NO" | "RSVP_ANSWER_MAYBE";
        RsvpCounts: {
            /** Format: int32 */
            yes: number;
            /** Format: int32 */
            no: number;
            /** Format: int32 */
            maybe: number;
        };
        RuleRevision: {
            revisionId: string;
            /**
             * Format: int64
             * @description From one increasing sequence shared by all scopes.
             */
            revision: string;
            scope: components["schemas"]["RuleScope"];
            /** @description Region code or organization ID. Empty for GLOBAL. */
            scopeId: string;
            rules?: components["schemas"]["RuleSet"];
            reason: string;
            authorAccountId: string;
            /** Format: date-time */
            createTime?: string;
        };
        /** @enum {string} */
        RuleScope: "RULE_SCOPE_UNSPECIFIED" | "RULE_SCOPE_GLOBAL" | "RULE_SCOPE_REGION" | "RULE_SCOPE_ORGANIZATION";
        RuleSet: {
            /** Format: int32 */
            registrationMinimumAge?: number;
            /** Format: int32 */
            registrationMaximumAge?: number;
            /** Format: int32 */
            joinMinimumAge?: number;
            /** Format: int32 */
            joinMaximumAge?: number;
            /** Format: int32 */
            groupMinimumSize?: number;
            /** Format: int32 */
            groupMaximumSize?: number;
            locationEnabled?: boolean;
            imagesEnabled?: boolean;
            expensesEnabled?: boolean;
            callsEnabled?: boolean;
            eventsEnabled?: boolean;
            /** @description Empty inherits the wider scope. */
            acceptedImageTypes?: components["schemas"]["ImageType"][];
            /** Format: int64 */
            maximumImageBytes?: string;
            /** Format: int64 */
            groupStorageBytes?: string;
            /** Format: int32 */
            maximumCallParticipants?: number;
            /** Format: int32 */
            maximumCallDurationSeconds?: number;
        };
        SendChatMessageBody: {
            /** @description 1 to 2000 characters. May be empty with a photo. */
            text?: string;
            /** @description The message_id of the message that this one answers, from the same group and not deleted. Empty for none. */
            replyTo?: string;
            /** @description A photo that is in the group's album. Empty for none. */
            photoId?: string;
        };
        SendChatMessageResponse: {
            message?: components["schemas"]["ChatMessage"];
        };
        SetChatReactionBody: {
            /** @description UNSPECIFIED or left out removes the caller's reaction. */
            kind?: components["schemas"]["ChatReactionKind"];
        };
        SetChatReactionResponse: {
            message?: components["schemas"]["ChatMessage"];
        };
        SetGroupMuteBody: {
            muted?: boolean;
        };
        SetGroupMuteResponse: {
            preferences?: components["schemas"]["Preferences"];
        };
        SetJourneyBody: {
            step?: components["schemas"]["JourneyStep"];
        };
        SetJourneyResponse: {
            day?: components["schemas"]["CircleDay"];
        };
        SetMediaStateBody: {
            audioMuted?: boolean;
            videoMuted?: boolean;
        };
        SetMediaStateResponse: {
            participant?: components["schemas"]["Participant"];
        };
        SetOrganizationMemberRoleBody: {
            role?: components["schemas"]["OrganizationRole"];
            /** @description Required from a platform administrator. Written to the audit log. */
            reason?: string;
        };
        SetOrganizationMemberRoleResponse: {
            member?: components["schemas"]["OrganizationMember"];
        };
        SetRsvpBody: {
            answer?: components["schemas"]["RsvpAnswer"];
        };
        SetRsvpResponse: {
            rsvp?: components["schemas"]["Rsvp"];
        };
        Settlement: {
            settlementId: string;
            groupId: string;
            payerAccountId: string;
            payeeAccountId: string;
            currencyCode: string;
            /** Format: int64 */
            amountMinor: string;
            status: components["schemas"]["SettlementStatus"];
            proposerAccountId: string;
            /** Format: date-time */
            createTime?: string;
            /** Format: date-time */
            decideTime?: string;
            /** @description The participant who is not the caller. Empty if the caller is not a participant. */
            counterpartyDisplayName: string;
        };
        /** @enum {string} */
        SettlementStatus: "SETTLEMENT_STATUS_UNSPECIFIED" | "SETTLEMENT_STATUS_PROPOSED" | "SETTLEMENT_STATUS_CONFIRMED" | "SETTLEMENT_STATUS_REJECTED" | "SETTLEMENT_STATUS_CANCELLED";
        Share: {
            accountId?: string;
            /** Format: int64 */
            amountMinor?: string;
            /**
             * Format: int32
             * @description PERCENTAGE only. All shares total 10000.
             */
            basisPoints?: number;
        };
        /** @enum {string} */
        SharingDuration: "SHARING_DURATION_UNSPECIFIED" | "SHARING_DURATION_FIFTEEN_MINUTES" | "SHARING_DURATION_ONE_HOUR" | "SHARING_DURATION_FOUR_HOURS";
        SharingSession: {
            sessionId: string;
            groupId: string;
            accountId: string;
            status: components["schemas"]["SharingStatus"];
            /** Format: date-time */
            startTime?: string;
            /** Format: date-time */
            expireTime?: string;
        };
        /** @enum {string} */
        SharingStatus: "SHARING_STATUS_UNSPECIFIED" | "SHARING_STATUS_ACTIVE" | "SHARING_STATUS_STOPPED" | "SHARING_STATUS_EXPIRED" | "SHARING_STATUS_REVOKED";
        SignedRequest: {
            method: string;
            url: string;
            headers: {
                [key: string]: string;
            };
            /** Format: date-time */
            expireTime?: string;
        };
        /** @enum {string} */
        SplitMethod: "SPLIT_METHOD_UNSPECIFIED" | "SPLIT_METHOD_EQUAL" | "SPLIT_METHOD_EXACT" | "SPLIT_METHOD_PERCENTAGE";
        /** @enum {string} */
        StartAction: "START_ACTION_UNSPECIFIED" | "START_ACTION_NOTIFY" | "START_ACTION_CALL";
        StartCallBody: {
            kind?: components["schemas"]["CallKind"];
        };
        StartCallResponse: {
            call?: components["schemas"]["Call"];
        };
        StartContactVerificationBody: {
            kind?: components["schemas"]["ContactKind"];
            address?: string;
        };
        StartContactVerificationResponse: {
            contact?: components["schemas"]["Contact"];
            /** Format: date-time */
            codeExpireTime?: string;
        };
        StartReportReviewResponse: {
            report?: components["schemas"]["Report"];
        };
        StartSharingBody: {
            duration?: components["schemas"]["SharingDuration"];
            /** @description Must be true. Recorded for this session only. */
            consent?: boolean;
        };
        StartSharingResponse: {
            session?: components["schemas"]["SharingSession"];
        };
        StopSharingResponse: {
            session?: components["schemas"]["SharingSession"];
        };
        SuspendAccountBody: {
            /** @description Required. Written to the audit log. */
            reason?: string;
        };
        SuspendAccountResponse: {
            account?: components["schemas"]["Account"];
        };
        SuspendGroupBody: {
            /** @description Required. Written to the audit log. */
            reason?: string;
        };
        SuspendGroupResponse: {
            group?: components["schemas"]["Group"];
        };
        TransferOwnershipBody: {
            newOwnerAccountId?: string;
        };
        TransferOwnershipResponse: {
            group?: components["schemas"]["Group"];
        };
        UnblockAccountResponse: Record<string, never>;
        UnreadChat: {
            groupId: string;
            /**
             * Format: int32
             * @description At most 100, which means 100 or more.
             */
            count: number;
        };
        UnregisterDeviceResponse: Record<string, never>;
        UpdateEventBody: {
            title?: string;
            description?: string;
            /** @description Omit to keep the current place. */
            place?: components["schemas"]["Place"];
            /** Format: date-time */
            startTime?: string;
            /** Format: date-time */
            endTime?: string;
            timeZone?: string;
            startAction?: components["schemas"]["StartAction"];
            /** @description Omit to keep. Send empty to remove all. */
            reminders?: components["schemas"]["ReminderSchedule"];
            /** Format: int64 */
            expectedVersion?: string;
            /** @description Omit to keep. */
            callKind?: components["schemas"]["CallKind"];
        };
        UpdateEventResponse: {
            event?: components["schemas"]["Event"];
        };
        UpdateExpenseBody: {
            description?: string;
            payerAccountId?: string;
            /** Format: int64 */
            amountMinor?: string;
            splitMethod?: components["schemas"]["SplitMethod"];
            shares?: components["schemas"]["Share"][];
            /** Format: date-time */
            expenseTime?: string;
            /** Format: int64 */
            expectedVersion?: string;
        };
        UpdateExpenseResponse: {
            expense?: components["schemas"]["Expense"];
        };
        UpdateGroupBody: {
            name?: string;
            description?: string;
            /** Format: int64 */
            expectedVersion?: string;
            /** @description Absent changes nothing. UNSPECIFIED is refused. */
            colour?: components["schemas"]["GroupColour"];
            /** @description Absent changes nothing. Empty removes the picture. */
            picturePhotoId?: string;
            bannerPhotoId?: string;
        };
        UpdateGroupResponse: {
            group?: components["schemas"]["Group"];
        };
        UpdateMyProfileBody: {
            displayName?: string;
            avatarUrl?: string;
        };
        UpdateMyProfileResponse: {
            account?: components["schemas"]["Account"];
        };
        UpdateOrganizationBody: {
            name?: string;
        };
        UpdateOrganizationResponse: {
            organization?: components["schemas"]["Organization"];
        };
        UpdatePreferencesBody: {
            preferences?: components["schemas"]["Preferences"];
        };
        UpdatePreferencesResponse: {
            preferences?: components["schemas"]["Preferences"];
        };
        ViewReportedPhotoResponse: {
            photo?: components["schemas"]["Photo"];
            /** @description Signed for at most 60 seconds. Do not cache. */
            download?: components["schemas"]["SignedRequest"];
        };
        VoidExpenseResponse: {
            expense?: components["schemas"]["Expense"];
        };
        VotePollBody: {
            optionId?: string;
        };
        VotePollResponse: {
            poll?: components["schemas"]["Poll"];
        };
    };
    responses: {
        /** @description Failure */
        Error: {
            headers: {
                "X-Request-ID": components["headers"]["RequestId"];
                [name: string]: unknown;
            };
            content: {
                "application/json": components["schemas"]["ErrorResponse"];
            };
        };
    };
    parameters: {
        /** @description Optional. An invalid value is replaced. */
        RequestId: string;
        /** @description Reuse the same key when retrying the same operation. */
        IdempotencyKey: string;
        /** @description Required. Reuse the same key when retrying the same operation. The same key with a different request fails with 409 IDEMPOTENCY_KEY_REUSED. */
        RequiredIdempotencyKey: string;
    };
    requestBodies: never;
    headers: {
        /** @description Identifies this request in logs. */
        RequestId: string;
    };
    pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
    registerAccount: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RegisterAccountBody"];
            };
        };
        responses: {
            /** @description Success */
            201: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RegisterAccountResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    adminListAccounts: {
        parameters: {
            query?: {
                organizationId?: string;
                status?: components["schemas"]["AccountStatus"];
                query?: string;
                pageSize?: number;
                pageToken?: string;
            };
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AdminListAccountsResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    adminGetAccount: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
            };
            path: {
                accountId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AdminGetAccountResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    reinstateAccount: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                accountId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ReinstateAccountBody"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ReinstateAccountResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    suspendAccount: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                accountId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SuspendAccountBody"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SuspendAccountResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    listAuditEntries: {
        parameters: {
            query?: {
                organizationId?: string;
                targetId?: string;
                pageSize?: number;
                pageToken?: string;
            };
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ListAuditEntriesResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    adminListGroups: {
        parameters: {
            query?: {
                organizationId?: string;
                region?: string;
                status?: components["schemas"]["GroupStatus"];
                query?: string;
                pageSize?: number;
                pageToken?: string;
            };
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AdminListGroupsResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    adminGetGroup: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
            };
            path: {
                groupId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AdminGetGroupResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    reinstateGroup: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                groupId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ReinstateGroupBody"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ReinstateGroupResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    suspendGroup: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                groupId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SuspendGroupBody"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SuspendGroupResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    listReports: {
        parameters: {
            query?: {
                status?: components["schemas"]["ReportStatus"];
                organizationId?: string;
                pageSize?: number;
                pageToken?: string;
            };
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ListReportsResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    getReport: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
            };
            path: {
                reportId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["GetReportResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    deleteReportedPhoto: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                reportId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["DeleteReportedPhotoBody"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DeleteReportedPhotoResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    viewReportedPhoto: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                reportId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ViewReportedPhotoResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    resolveReport: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                reportId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ResolveReportBody"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResolveReportResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    startReportReview: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                reportId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StartReportReviewResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    listRuleRevisions: {
        parameters: {
            query?: {
                scope?: components["schemas"]["RuleScope"];
                scopeId?: string;
                pageSize?: number;
                pageToken?: string;
            };
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ListRuleRevisionsResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    createRuleRevision: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateRuleRevisionBody"];
            };
        };
        responses: {
            /** @description Success */
            201: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CreateRuleRevisionResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    getActiveRules: {
        parameters: {
            query?: {
                scope?: components["schemas"]["RuleScope"];
                scopeId?: string;
            };
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["GetActiveRulesResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    listMyGroups: {
        parameters: {
            query?: {
                pageSize?: number;
                pageToken?: string;
            };
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ListMyGroupsResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    createGroup: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateGroupBody"];
            };
        };
        responses: {
            /** @description Success */
            201: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CreateGroupResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    getGroup: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
            };
            path: {
                groupId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["GetGroupResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    updateGroup: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                groupId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateGroupBody"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["UpdateGroupResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    getBalances: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
            };
            path: {
                groupId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["GetBalancesResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    listCalls: {
        parameters: {
            query?: {
                status?: components["schemas"]["CallStatus"];
                pageSize?: number;
                pageToken?: string;
            };
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
            };
            path: {
                groupId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ListCallsResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    startCall: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                groupId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["StartCallBody"];
            };
        };
        responses: {
            /** @description Success */
            201: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StartCallResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    getCall: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
            };
            path: {
                groupId: string;
                callId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["GetCallResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    declineCall: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                groupId: string;
                callId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DeclineCallResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    endCall: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                groupId: string;
                callId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EndCallResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    joinCall: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                groupId: string;
                callId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["JoinCallResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    leaveCall: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                groupId: string;
                callId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LeaveCallResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    setMediaState: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                groupId: string;
                callId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SetMediaStateBody"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SetMediaStateResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    closeGroup: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                groupId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CloseGroupResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    getSimplifiedDebts: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
            };
            path: {
                groupId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["GetSimplifiedDebtsResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    remindDebtor: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                groupId: string;
                debtorAccountId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RemindDebtorResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    listEvents: {
        parameters: {
            query?: {
                startAfter?: string;
                startBefore?: string;
                pageSize?: number;
                pageToken?: string;
            };
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
            };
            path: {
                groupId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ListEventsResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    createEvent: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                groupId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateEventBody"];
            };
        };
        responses: {
            /** @description Success */
            201: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CreateEventResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    getEvent: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
            };
            path: {
                groupId: string;
                eventId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["GetEventResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    updateEvent: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                groupId: string;
                eventId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateEventBody"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["UpdateEventResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    callOrNotify: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                groupId: string;
                eventId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CallOrNotifyBody"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CallOrNotifyResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    cancelEvent: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                groupId: string;
                eventId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CancelEventResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    getCircleDay: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
            };
            path: {
                groupId: string;
                eventId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["GetCircleDayResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    setJourney: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                groupId: string;
                eventId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SetJourneyBody"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SetJourneyResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    setRsvp: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                groupId: string;
                eventId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SetRsvpBody"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SetRsvpResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    listRsvps: {
        parameters: {
            query?: {
                pageSize?: number;
                pageToken?: string;
            };
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
            };
            path: {
                groupId: string;
                eventId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ListRsvpsResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    listExpenses: {
        parameters: {
            query?: {
                pageSize?: number;
                pageToken?: string;
                expenseAfter?: string;
                expenseBefore?: string;
            };
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
            };
            path: {
                groupId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ListExpensesResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    createExpense: {
        parameters: {
            query?: never;
            header: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Required. Reuse the same key when retrying the same operation. The same key with a different request fails with 409 IDEMPOTENCY_KEY_REUSED. */
                "Idempotency-Key": components["parameters"]["RequiredIdempotencyKey"];
            };
            path: {
                groupId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateExpenseBody"];
            };
        };
        responses: {
            /** @description Success */
            201: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CreateExpenseResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    getExpense: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
            };
            path: {
                groupId: string;
                expenseId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["GetExpenseResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    updateExpense: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                groupId: string;
                expenseId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateExpenseBody"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["UpdateExpenseResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    voidExpense: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                groupId: string;
                expenseId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["VoidExpenseResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    listFolders: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
            };
            path: {
                groupId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ListFoldersResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    createFolder: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                groupId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateFolderBody"];
            };
        };
        responses: {
            /** @description Success */
            201: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CreateFolderResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    deleteFolder: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                groupId: string;
                folderId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DeleteFolderResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    renameFolder: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                groupId: string;
                folderId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RenameFolderBody"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RenameFolderResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    listGroupInvitations: {
        parameters: {
            query?: {
                status?: components["schemas"]["InvitationStatus"];
                pageSize?: number;
                pageToken?: string;
            };
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
            };
            path: {
                groupId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ListGroupInvitationsResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    createInvitation: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                groupId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateInvitationBody"];
            };
        };
        responses: {
            /** @description Success */
            201: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CreateInvitationResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    revokeInvitation: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                groupId: string;
                invitationId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RevokeInvitationResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    leaveGroup: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                groupId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LeaveGroupResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    getLiveLocations: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
            };
            path: {
                groupId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["GetLiveLocationsResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    listPins: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
            };
            path: {
                groupId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ListPinsResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    createPin: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                groupId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreatePinBody"];
            };
        };
        responses: {
            /** @description Success */
            201: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CreatePinResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    deletePin: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                groupId: string;
                pinId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DeletePinResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    startSharing: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                groupId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["StartSharingBody"];
            };
        };
        responses: {
            /** @description Success */
            201: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StartSharingResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    publishPosition: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                groupId: string;
                sessionId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PublishPositionBody"];
            };
        };
        responses: {
            /** @description Success */
            202: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishPositionResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    stopSharing: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                groupId: string;
                sessionId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StopSharingResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    listMembers: {
        parameters: {
            query?: {
                pageSize?: number;
                pageToken?: string;
            };
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
            };
            path: {
                groupId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ListMembersResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    removeMember: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                groupId: string;
                accountId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RemoveMemberResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    listChatMessages: {
        parameters: {
            query?: {
                pageSize?: number;
                afterChange?: string;
                beforeSequence?: string;
            };
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
            };
            path: {
                groupId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ListChatMessagesResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    sendChatMessage: {
        parameters: {
            query?: never;
            header: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Required. Reuse the same key when retrying the same operation. The same key with a different request fails with 409 IDEMPOTENCY_KEY_REUSED. */
                "Idempotency-Key": components["parameters"]["RequiredIdempotencyKey"];
            };
            path: {
                groupId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SendChatMessageBody"];
            };
        };
        responses: {
            /** @description Success */
            201: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SendChatMessageResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    markChatRead: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                groupId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["MarkChatReadBody"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MarkChatReadResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    deleteChatMessage: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                groupId: string;
                messageId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DeleteChatMessageResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    editChatMessage: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                groupId: string;
                messageId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["EditChatMessageBody"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EditChatMessageResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    setChatReaction: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                groupId: string;
                messageId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SetChatReactionBody"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SetChatReactionResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    listPhotos: {
        parameters: {
            query?: {
                pageSize?: number;
                pageToken?: string;
                folderId?: string;
                createAfter?: string;
                createBefore?: string;
            };
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
            };
            path: {
                groupId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ListPhotosResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    movePhotos: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                groupId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["MovePhotosBody"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MovePhotosResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    getPhoto: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
            };
            path: {
                groupId: string;
                photoId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["GetPhotoResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    deletePhoto: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                groupId: string;
                photoId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DeletePhotoResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    createDownloadUrl: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                groupId: string;
                photoId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateDownloadUrlBody"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CreateDownloadUrlResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    listPolls: {
        parameters: {
            query?: {
                pageSize?: number;
                pageToken?: string;
            };
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
            };
            path: {
                groupId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ListPollsResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    createPoll: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                groupId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreatePollBody"];
            };
        };
        responses: {
            /** @description Success */
            201: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CreatePollResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    closePoll: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                groupId: string;
                pollId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ClosePollResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    votePoll: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                groupId: string;
                pollId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["VotePollBody"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["VotePollResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    getEffectiveRules: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
            };
            path: {
                groupId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["GetEffectiveRulesResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    listSettlements: {
        parameters: {
            query?: {
                status?: components["schemas"]["SettlementStatus"];
                pageSize?: number;
                pageToken?: string;
            };
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
            };
            path: {
                groupId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ListSettlementsResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    proposeSettlement: {
        parameters: {
            query?: never;
            header: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Required. Reuse the same key when retrying the same operation. The same key with a different request fails with 409 IDEMPOTENCY_KEY_REUSED. */
                "Idempotency-Key": components["parameters"]["RequiredIdempotencyKey"];
            };
            path: {
                groupId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ProposeSettlementBody"];
            };
        };
        responses: {
            /** @description Success */
            201: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ProposeSettlementResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    cancelSettlement: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                groupId: string;
                settlementId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CancelSettlementResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    confirmSettlement: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                groupId: string;
                settlementId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ConfirmSettlementResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    rejectSettlement: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                groupId: string;
                settlementId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RejectSettlementResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    getStorageUsage: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
            };
            path: {
                groupId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["GetStorageUsageResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    transferOwnership: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                groupId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["TransferOwnershipBody"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TransferOwnershipResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    createUpload: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                groupId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateUploadBody"];
            };
        };
        responses: {
            /** @description Success */
            201: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CreateUploadResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    abortUpload: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                groupId: string;
                uploadId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AbortUploadResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    completeUpload: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                groupId: string;
                uploadId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CompleteUploadResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    listMyInvitations: {
        parameters: {
            query?: {
                pageSize?: number;
                pageToken?: string;
            };
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ListMyInvitationsResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    acceptInvitation: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AcceptInvitationBody"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AcceptInvitationResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    declineInvitation: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["DeclineInvitationBody"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DeclineInvitationResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    resolveInvitation: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ResolveInvitationBody"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResolveInvitationResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    getMyAccount: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["GetMyAccountResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    deleteMyAccount: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DeleteMyAccountResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    updateMyProfile: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateMyProfileBody"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["UpdateMyProfileResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    listBlockedAccounts: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ListBlockedAccountsResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    blockAccount: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["BlockAccountBody"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BlockAccountResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    unblockAccount: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                accountId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["UnblockAccountResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    startContactVerification: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["StartContactVerificationBody"];
            };
        };
        responses: {
            /** @description Success */
            201: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StartContactVerificationResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    confirmContactVerification: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                contactId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ConfirmContactVerificationBody"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ConfirmContactVerificationResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    registerDevice: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RegisterDeviceBody"];
            };
        };
        responses: {
            /** @description Success */
            201: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RegisterDeviceResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    unregisterDevice: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                deviceId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["UnregisterDeviceResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    listMySharing: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ListMySharingResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    setGroupMute: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                groupId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SetGroupMuteBody"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SetGroupMuteResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    getPreferences: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["GetPreferencesResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    updatePreferences: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdatePreferencesBody"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["UpdatePreferencesResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    listNotifications: {
        parameters: {
            query?: {
                unreadOnly?: boolean;
                pageSize?: number;
                pageToken?: string;
            };
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ListNotificationsResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    markAllNotificationsRead: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MarkAllNotificationsReadResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    markNotificationRead: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                notificationId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MarkNotificationReadResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    getMyObligations: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["GetMyObligationsResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    reportPresence: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ReportPresenceResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    revokeMySessions: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RevokeMySessionsResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    listUnreadChats: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ListUnreadChatsResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    listMyOrganizationInvitations: {
        parameters: {
            query?: {
                pageSize?: number;
                pageToken?: string;
            };
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ListMyOrganizationInvitationsResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    acceptOrganizationInvitation: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AcceptOrganizationInvitationBody"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AcceptOrganizationInvitationResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    declineOrganizationInvitation: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["DeclineOrganizationInvitationBody"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DeclineOrganizationInvitationResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    listOrganizations: {
        parameters: {
            query?: {
                pageSize?: number;
                pageToken?: string;
            };
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ListOrganizationsResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    createOrganization: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateOrganizationBody"];
            };
        };
        responses: {
            /** @description Success */
            201: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CreateOrganizationResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    getOrganization: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
            };
            path: {
                organizationId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["GetOrganizationResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    updateOrganization: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                organizationId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateOrganizationBody"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["UpdateOrganizationResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    listOrganizationInvitations: {
        parameters: {
            query?: {
                status?: components["schemas"]["OrganizationInvitationStatus"];
                pageSize?: number;
                pageToken?: string;
            };
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
            };
            path: {
                organizationId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ListOrganizationInvitationsResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    createOrganizationInvitation: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                organizationId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateOrganizationInvitationBody"];
            };
        };
        responses: {
            /** @description Success */
            201: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CreateOrganizationInvitationResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    revokeOrganizationInvitation: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                organizationId: string;
                invitationId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RevokeOrganizationInvitationResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    leaveOrganization: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                organizationId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LeaveOrganizationResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    listOrganizationMembers: {
        parameters: {
            query?: {
                pageSize?: number;
                pageToken?: string;
            };
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
            };
            path: {
                organizationId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ListOrganizationMembersResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    setOrganizationMemberRole: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                organizationId: string;
                accountId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SetOrganizationMemberRoleBody"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SetOrganizationMemberRoleResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    removeOrganizationMember: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path: {
                organizationId: string;
                accountId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RemoveOrganizationMemberResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    batchGetProfiles: {
        parameters: {
            query?: {
                accountIds?: string[];
            };
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BatchGetProfilesResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    createReport: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional. An invalid value is replaced. */
                "X-Request-ID"?: components["parameters"]["RequestId"];
                /** @description Reuse the same key when retrying the same operation. */
                "Idempotency-Key"?: components["parameters"]["IdempotencyKey"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateReportBody"];
            };
        };
        responses: {
            /** @description Success */
            201: {
                headers: {
                    "X-Request-ID": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CreateReportResponse"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
}
