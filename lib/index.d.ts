export interface WAMessageKey {
    remoteJid?: string | null;
    fromMe?: boolean | null;
    id?: string | null;
    participant?: string | null;
}

export type StatusFont = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

export interface StatusOptions {
    /** Users allowed to receive the status. At least one valid user JID is required. */
    statusJidList: string[];
    /** Hex, named, or ARGB status background color. */
    backgroundColor?: string | number;
    font?: StatusFont;
    messageId?: string;
    additionalAttributes?: Record<string, string>;
    additionalNodes?: unknown[];
}

export interface PollVoteEvent {
    pollUpdateMessageKey: WAMessageKey;
    pollCreationMessageKey: WAMessageKey;
    vote: unknown;
    voterJid?: string;
    pollCreatorJid?: string;
    selectedOptions: string[];
    selectedOptionHashes: string[];
    unselectedOptions: string[];
    senderTimestampMs?: number;
}

export interface StatusContent {
    /** Convenience flag; alternatively send to `status@broadcast`. */
    status?: true;
    statusJidList?: string[];
    backgroundColor?: string | number;
    font?: StatusFont;
    text?: string;
    image?: unknown;
    video?: unknown;
    audio?: unknown;
    caption?: string;
    mimetype?: string;
    ptt?: boolean;
    seconds?: number;
    waveform?: Uint8Array;
    [key: string]: unknown;
}

export interface GroupStatusContent extends StatusContent {
    groupStatus: true;
}

/** One status distribution list entry as returned by `getStatusPrivacy`. */
export interface StatusPrivacyList {
    type?: string;
    id?: string;
    listname?: string;
    emoji?: string;
    selected?: boolean;
    deleted?: boolean;
    members: string[];
}

/** Custom named status list passed to `setStatusPrivacy`. */
export interface StatusCustomList {
    id: string;
    listname: string;
    emoji?: string;
    selected?: boolean;
    deleted?: boolean;
    members?: string[];
}

/** Result of `fetchBroadcastListQuota`. */
export interface BroadcastListQuota {
    messagesLeft: number;
    totalLimit: number;
    isHeavySender: boolean;
    startTs: number;
    endTs: number;
    resetTs: number;
}

/** Entry accepted by `storePrivacyTokens`. */
export interface PrivacyTokenEntry {
    jid: string;
    privacyToken: Buffer;
    privacyModeTs?: number | string;
}

/** A bot (persona) entry as returned by `getBotListV2` / `getBotProfile`. */
export interface BotProfile {
    jid?: string;
    personaId?: string;
    name?: string;
    description?: string;
}

/** A group profile picture as returned by `getGroupProfilePictures`. */
export interface GroupProfilePicture {
    jid?: string;
    type?: string;
    directPath?: string;
    url?: string;
}

/** Result of `groupJoinLinked`. */
export interface GroupJoinLinkedResult {
    approvalRequested: boolean;
}

/** Options for `aiGroupCreate`. */
export interface AIGroupCreateOptions {
    ephemeralExpiration?: number;
    memberAddMode?: string;
    memberShareGroupHistoryMode?: string;
    memberLinkMode?: string;
}

/** Options for `aiPrompt`. */
export interface AIPromptOptions {
    /** ms to wait for the bot response before rejecting (default 60000). */
    timeout?: number;
    /** Best-effort streaming hook — called with each bot message edit in the chat. */
    onPartial?: (message: unknown, key: WAMessageKey) => void;
    /** Canonical Meta AI bot JID (default `867051314767696@bot`). */
    botUser?: string;
    /** Extra JIDs to mention alongside the bot in group prompts. */
    mentions?: string[];
    /** Extra options forwarded to `sendMessage` (quoted, linkPreview, ...). */
    [key: string]: unknown;
}
/** Options for the verified Meta AI (Hatch) send path. */
export interface MetaAISendOptions {
    /** Destination JID; defaults to `867051314767696@bot` for a direct prompt. */
    jid?: string;
    invokerJid?: string;
    sessionId?: string;
    messageSecret?: Buffer;
    capabilities?: number[];
    /** F-BID used when invoking Meta AI in a group. */
    botFbid?: string;
    /** Add a visible Meta AI mention to a group prompt. */
    mention?: boolean;
    personaType?: string;
    agentEngagementType?: string;
    modeSelected?: string;
    conversationContext?: Uint8Array | Buffer;
    quoted?: unknown;
    links?: unknown;
}

export interface RichMenuButton {
    id?: string;
    text?: string;
    label?: string;
    toast?: string;
    url?: string;
    useWebview?: boolean;
    call?: string;
    copy?: string;
    icon?: string;
    sections?: unknown[];
}

export interface RichMenuContent {
    header?: {
        title?: string;
        disclaimer?: boolean;
        disclaimerText?: string;
        image?: { url: string; mime_type?: string; mimeType?: string; width?: number; height?: number; inline?: boolean };
    };
    body?: {
        title?: string;
        toast?: string;
        carousel?: boolean;
        row?: boolean;
        buttons?: Array<string | RichMenuButton>;
        cards?: Array<{ title?: string; toast?: string; buttons?: Array<string | RichMenuButton> }>;
    };
    footer?: {
        text?: string;
        url?: string;
        image?: { url: string; mime_type?: string; mimeType?: string; width?: number; height?: number };
    };
}

export interface RichGenerationContent {
    text?: string;
    mediaType?: 'image' | 'video' | string;
    url?: string;
    thumbnail?: string | Uint8Array | Record<string, unknown>;
    mimeType?: string;
    fileLength?: number;
    duration?: number;
    status?: 'GENERATING' | 'READY' | 'FAILED' | string;
    estimatedMs?: number;
    itemId?: string;
}

export interface RichGenerationResult {
    message: unknown;
    messageId: string;
    responseId: string;
    itemId: string;
    targetId?: string;
}

export interface WhatsAppFlowResponse {
    name: string;
    version?: number;
    paramsJson: string;
    params: Record<string, unknown>;
    isFlow: boolean;
    flowId?: string;
    flowToken?: string;
    screen?: string;
    action?: string;
    actionPayload: Record<string, unknown>;
    data: Record<string, unknown>;
    buttonId?: string;
    displayText?: string;
    raw: Record<string, unknown>;
}

export interface RelayMessageOptions {
    messageId?: string;
    /** Recipient-only delivery: skip the sender's own devices in a one-to-one chat. */
    participant?: { jid: string };
    /** Retry resend target; requires a device JID and retry count. */
    participants?: { jid: string; count: number };
    retryParticipants?: { jid: string; count: number };
    /** Keep only the target's primary device in supported private-chat fan-out paths; not encryption. */
    isSecret?: boolean;
    /** Skip the target's linked devices in supported private-chat fan-out paths; enforcement is client-dependent. */
    protected?: boolean;
    /** Keep only the sender's own devices in supported private-chat fan-out paths. */
    me?: boolean;
    [key: string]: unknown;
}

export interface AlbumMediaInput {
    image?: unknown;
    video?: unknown;
    type?: 'image' | 'video';
    data?: unknown;
    sourceUrl?: string;
    imagePreviewUrl?: string;
    imageHighResUrl?: string;
    darkModePreviewUrl?: string;
    darkModeHighResUrl?: string;
    width?: number;
    height?: number;
    darkWidth?: number;
    darkHeight?: number;
    caption?: string;
    [key: string]: unknown;
}

export interface AnimatedWallpaperInput {
    id?: string;
    animatedWallpaperId?: string;
    dimLevel?: number;
    opacity?: number;
}

export interface A2UIMessageContent {
    image?: unknown;
    bloksWidget?: { type?: string; data?: unknown; fallback?: string };
    nativeFlowMessage?: { messageParamsJson?: string; buttons?: unknown[]; [key: string]: unknown };
    [key: string]: unknown;
}

export interface A2UICommandMenuContent {
    image?: unknown;
    title?: string;
    rows?: Array<[string, string, string?] | { title?: string; description?: string; id?: string }>;
    buttons?: Array<{ text?: string; label?: string; url?: string }>;
    fallback?: string;
}

export interface SocialEntityContent {
    username?: string;
    platform?: string;
    title?: string;
    subtitle?: string;
    imageUrl?: string;
    entityId?: string | number;
    entityUrl?: string;
    entityType?: string;
    fullName?: string;
    isVerified?: boolean;
    resultText?: string;
    botJid?: string;
    responseId?: string;
}

export interface RichMapAnnotation {
    annotationNumber?: number;
    latitude: number;
    longitude: number;
    title?: string;
    body?: string;
}

export interface RichMapContent {
    centerLatitude: number;
    centerLongitude: number;
    latitudeDelta?: number;
    longitudeDelta?: number;
    annotations?: RichMapAnnotation[];
    showInfoList?: boolean;
    verificationMetadata?: Record<string, unknown>;
}

export interface BotPromptSuggestionsContent {
    text?: string;
    suggestions: string[];
    selectedPromptIndex?: number;
    selectedPromptId?: string;
    verificationMetadata?: Record<string, unknown>;
}

export interface BotSourceContent {
    provider?: number;
    thumbnailCdnUrl?: string;
    thumbnailUrl?: string;
    sourceProviderUrl?: string;
    url?: string;
    sourceQuery?: string;
    query?: string;
    faviconCdnUrl?: string;
    faviconUrl?: string;
    citationNumber?: number;
    sourceTitle?: string;
    title?: string;
}

export interface BotSourcesContent {
    text?: string;
    sources: BotSourceContent[];
    verificationMetadata?: Record<string, unknown>;
}

export interface RichDynamicMediaContent {
    url: string;
    type?: 'IMAGE' | 'GIF' | string;
    version?: number;
    loopCount?: number;
    verificationMetadata?: Record<string, unknown>;
}

export interface BotPttTranscriptContent {
    transcript: string;
    text?: string;
    verificationMetadata?: Record<string, unknown>;
}

export interface AIRichCommandMenuContent {
    image: string;
    title?: string;
    subtitle?: string;
    code?: string;
    rows?: Array<[string, string] | { command?: string; description?: string }>;
    latexImage?: string;
    latexExpression?: string;
    buttons?: Array<{ id?: string; text?: string; label?: string; url?: string; toast?: string }>;
    footer?: string;
}

export declare function parseUnifiedResponseData(data: unknown): Record<string, unknown> | null;
export declare function textFromUnifiedResponse(data: unknown): string | null;
export declare function textFromRichResponse(message: unknown): string | null;
export declare function extractMetaAiText(message: unknown): string | null;
export declare function decodeUnifiedResponseInPlace<T extends Record<string, unknown>>(message: T): T;
export interface MetaCompositedOptions {
    thinkingMs?: number;
    description?: string;
    steps?: Array<Record<string, unknown>>;
    estimatedMs?: number;
    placeholderText?: string;
    sendOptions?: Record<string, unknown>;
    useNativeMeta?: boolean;
    streamUpdates?: Array<string | Record<string, unknown>>;
    streamUpdateDelayMs?: number;
    streamContext?: Record<string, unknown>;
}
export declare function editMetaMessage(sock: WASocket, jid: string, key: WAMessageKey, content: Record<string, unknown>, sendOptions?: Record<string, unknown>, streamContext?: Record<string, unknown>): Promise<unknown>;
export declare function sendMetaComposited(sock: WASocket, jid: string, content: Record<string, unknown>, options?: MetaCompositedOptions): Promise<unknown>;

export interface WASocket {
    sendMessage(jid: string | string[], content: StatusContent | GroupStatusContent | Record<string, unknown>, options?: Partial<StatusOptions> & Record<string, unknown>): Promise<unknown>;
    /** Send at least two image/video URL items as a full-width AIRich vertical album. */
    sendAlbumMessage(jid: string, medias: AlbumMediaInput[], options?: Record<string, unknown>): Promise<unknown>;
    /** Send an AIRich unified-response grid of GenAIVideoPrimitive items. Requires at least two video URLs. */
    sendVideoGridMessage(jid: string, videos: Array<string | {
        url?: string;
        videoUrl?: string;
        reelsUrl?: string;
        postId?: string | number;
        title?: string;
        thumbnailUrl?: string;
        thumbnail?: string;
        creator?: string;
        avatarUrl?: string;
        contentHash?: string;
        likes?: number;
        comments?: number;
        shares?: number;
        isVerified?: boolean;
        sourceApp?: string;
        progressiveUrls?: string[];
        dashManifests?: string[];
    }>, options?: Record<string, unknown>): Promise<unknown>;
    /** Update the connected account's WhatsApp About/profile status. */
    updateProfileStatus(status: string): Promise<void>;
    /** Update the connected account's profile name. */
    updateProfileName(name: string): Promise<void>;
    /** Set or clear the connected account's own custom label in a group. */
    updateMemberLabel(groupJid: string, memberLabel: string): Promise<unknown>;
    /** Relay a prepared message with optional recipient/device-scoping compatibility controls. */
    relayMessage(jid: string, message: Record<string, unknown>, options?: RelayMessageOptions): Promise<unknown>;
    /** Send an experimental Meta AI-style rich menu with image, card buttons, and an optional URL footer. */
    richMenu(jid: string, content?: RichMenuContent, options?: Record<string, unknown>): Promise<unknown>;
    /** Send a provider-neutral AIRich social/entity result card. */
    sendSocialEntity(jid: string, content?: SocialEntityContent, options?: Record<string, unknown>): Promise<unknown>;
    /** Send a protocol-backed AIRich map with optional numbered annotations. */
    sendRichMap(jid: string, content: RichMapContent, options?: Record<string, unknown>): Promise<unknown>;
    /** Send BotSuggestedPromptMetadata with a rich-response text fallback. */
    sendBotPromptSuggestions(jid: string, content: BotPromptSuggestionsContent, options?: Record<string, unknown>): Promise<unknown>;
    /** Send BotSourcesMetadata for citation-aware bot responses. */
    sendBotSources(jid: string, content: BotSourcesContent, options?: Record<string, unknown>): Promise<unknown>;
    /** Send an experimental AIRich dynamic image/GIF submessage. */
    sendRichDynamicMedia(jid: string, content: RichDynamicMediaContent, options?: Record<string, unknown>): Promise<unknown>;
    /** Send BotPttPromptMetadata containing a caller-provided transcript. */
    sendBotPttTranscript(jid: string, content: BotPttTranscriptContent, options?: Record<string, unknown>): Promise<unknown>;
    /** Send the primary Instagram profile result using the universal social/entity format. */
    sendInstagramProfile(jid: string, content: SocialEntityContent, options?: Record<string, unknown>): Promise<unknown>;
    /** Send arbitrary A2UI/interactive payloads with immediate relay/edit rendering. */
    sendA2UIMessage(jid: string, content?: A2UIMessageContent, options?: Record<string, unknown>): Promise<unknown>;
    /** Send the large A2UI card/menu with an image header, command table, URL buttons, and native-flow selector. */
    sendA2UICommandMenu(jid: string, content?: A2UICommandMenuContent, options?: Record<string, unknown>): Promise<unknown>;
    /** Send the manually serialized AIRich command card with image, Markdown, widget CTAs, and footer actions. */
    sendAIRichCommandMenu(jid: string, content: AIRichCommandMenuContent, options?: Record<string, unknown>): Promise<unknown>;
    /** Send raw HTML through the experimental WhatsApp HTML primitive. */
    sendHtmlMessage(jid: string, content: { html: string; trustedSources?: string[] }, options?: Record<string, unknown>): Promise<unknown>;
    /** Post a personal status using explicit viewers or a configured contact source/provider. */
    sendStatus(content: Omit<StatusContent, 'statusJidList'>, options?: Partial<StatusOptions> & { statusJidList?: string[] }): Promise<unknown>;
    /** Publish a status and create status-mention references for the supplied users or groups. */
    sendStatusMention(content: Omit<StatusContent, 'statusJidList'> | Record<string, unknown>, jids: string[], options?: Record<string, unknown>): Promise<unknown>;
    /** Plural alias for sendStatusMention. */
    sendStatusMentions(content: Omit<StatusContent, 'statusJidList'> | Record<string, unknown>, jids: string[], options?: Record<string, unknown>): Promise<unknown>;
    /** Launch a published WhatsApp Flow through a native-flow button. */
    sendWhatsAppFlow(jid: string, flow: { flowId: string; flowToken: string; cta?: string; action?: string; actionPayload?: Record<string, unknown>; mode?: string; flowMessageVersion?: string | number; metadata?: Record<string, unknown>; text?: string; footer?: string; image?: unknown; caption?: string; nativeFlowName?: string }, options?: Record<string, unknown>): Promise<unknown>;
    /** Send a rich native-flow URL CTA that opens a hosted WebView/Mini App. */
    sendRichWebview(jid: string, content: { text?: string; title?: string; footer?: string; image?: unknown; caption?: string; buttonText?: string; url: string; useWebview?: boolean; toast?: string; [key: string]: unknown }, options?: Record<string, unknown>): Promise<unknown>;
    /** Send a rich response with experimental bot infrastructure diagnostics metadata. */
    sendBotDiagnostics(jid: string, content?: { text?: string; botBackend?: number; toolsUsed?: string[]; isThinking?: boolean; botJid?: string }, options?: Record<string, unknown>): Promise<unknown>;
    /** Send a rich response with experimental bot command metadata. */
    sendBotCommand(jid: string, content?: { text?: string; commandName?: string; commandDescription?: string; commandPrompt?: string; botJid?: string }, options?: Record<string, unknown>): Promise<unknown>;
    /** Send an agentic execution plan, advertising AGENTIC_PLANNING and QUERY_PLAN. */
    sendBotPlanning(jid: string, content?: { text?: string; steps?: Array<string | { title?: string; name?: string; body?: string }>; queryPlan?: boolean; botJid?: string }, options?: Record<string, unknown>): Promise<unknown>;
    /** Send a rich response with experimental resolved tool-call metadata. */
    sendBotToolResult(jid: string, content?: { text?: string; toolCallId?: string; resolutionData?: unknown; resolutionDataSerialized?: string; botJid?: string }, options?: Record<string, unknown>): Promise<unknown>;
    /** Send one tolerant AIRich response containing every supported section supplied in content. */
    sendPlogmeMessage(jid: string, content?: Record<string, unknown>, quoted?: unknown, options?: Record<string, unknown>): Promise<unknown>;
    /** Send a compact forwarded AIRich label bubble with optional colors and variant. */
    sendRichLabelMessage(jid: string, content?: { text?: string; variant?: string; backgroundColor?: string; textColor?: string; responseId?: string }, options?: Record<string, unknown>): Promise<Record<string, unknown>>;
    /** Send a prompt through the verified Meta AI/Hatch route and return its message ID. */
    sendMetaAI(text: string, options?: MetaAISendOptions): Promise<string>;
    /** Backward-compatible destination-first signature. */
    sendMetaAI(jid: string, text: string, options?: Omit<MetaAISendOptions, 'jid'>): Promise<string>;
    /** Resolve a WhatsApp Channel invite code or invite URL to channel metadata. */
    newsletterGetInviteInfo(inviteCodeOrUrl: string): Promise<Record<string, unknown> | null>;
    /** React to a Channel post; pass an empty string, null, or undefined to remove the reaction. */
    newsletterReactMessage(jid: string, serverId: string | number, reaction?: string | null): Promise<void>;
    /** Send Markdown text containing blockquotes in a forwarded GenAI rich response. */
    sendMarkdownQuote(jid: string, content?: { text?: string; copyText?: string; copyLabel?: string; alignment?: 'END' | 'START' | 'CENTER' }, options?: Record<string, unknown>): Promise<unknown>;
    /** Send Markdown blockquotes followed by a GenAI COPY_TO_CLIPBOARD action. */
    sendQuoteCopy(jid: string, content: { text?: string; copyText: string; copyLabel?: string; alignment?: 'END' | 'START' | 'CENTER' }, options?: Record<string, unknown>): Promise<unknown>;
    /** Send ordinary Markdown/text followed by a GenAI COPY_TO_CLIPBOARD action. */
    sendRichTextCopy(jid: string, content: { text?: string; copyText: string; copyLabel?: string; alignment?: 'END' | 'START' | 'CENTER' }, options?: Record<string, unknown>): Promise<unknown>;
    /** Send a native AI image/video generation card with a GENERATING or READY state. */
    sendRichGeneration(jid: string, content?: RichGenerationContent, quoted?: unknown, options?: Record<string, unknown>): Promise<RichGenerationResult>;
    /** Edit an existing AI generation card in place using WhatsApp's type-14 edit protocol. */
    updateRichGeneration(jid: string, targetId: string, content?: RichGenerationContent, options?: Record<string, unknown>): Promise<RichGenerationResult>;
    /** Send a carousel-style rich grid where each card exposes native reply buttons. */
    sendRichButtonGrid(jid: string, grid: { text?: string; footer?: string; cards: Array<{ title?: string; caption?: string; image?: unknown; buttons?: Array<{ id?: string; text?: string; buttonText?: string; url?: string; call?: string; copy?: string; sections?: unknown[] }>; nativeFlow?: unknown[] }> }, options?: Record<string, unknown>): Promise<unknown>;
    /** Send a Markdown-rendered table with optional image media and reply buttons. */
    sendInteractiveTable(jid: string, table: { title?: string; headers?: unknown[]; rows?: unknown[][]; image?: unknown; buttons?: Array<{ id?: string; text?: string; buttonText?: string }>; footer?: string }, options?: Record<string, unknown>): Promise<unknown>;
    deleteGroupStatus(jid: string, key: WAMessageKey): Promise<unknown>;
    /** Reports the contact and blocks it after WhatsApp accepts the report. */
    reportContact(jid: string, messageKeys?: WAMessageKey[]): Promise<unknown>;
    /** Reports the group and leaves it after WhatsApp accepts the report. */
    reportGroup(jid: string, messageKeys?: WAMessageKey[]): Promise<unknown>;

    // ---- WA-Web chat features (ported from baron-baileys-v2) ----
    getStatusPrivacy(): Promise<StatusPrivacyList[] | null>;
    setStatusPrivacy(type: 'contacts' | 'whitelist' | 'blacklist' | 'null', jids?: string[], customLists?: StatusCustomList[]): Promise<unknown>;
    fetchBroadcastListQuota(): Promise<BroadcastListQuota | null>;
    getChatBlockingStatus(): Promise<'blocked' | 'unblocked' | undefined>;
    updateChatBlockingStatus(action: 'block' | 'unblock'): Promise<'blocked' | 'unblocked' | undefined>;
    getUserDisclosures(t?: number): Promise<Record<string, string>[]>;
    acceptTosNotice(noticeId: string | number, result?: string | number): Promise<unknown>;
    reportSpam(jid: string, messages?: Array<{ id: string; t: number }>, spamFlow?: string, subject?: string): Promise<unknown>;
    getOptOutList(): Promise<unknown>;
    signPrivateCredential(blindedCredential: Buffer): Promise<Buffer | undefined>;
    getPushConfig(): Promise<unknown>;
    setPushConfig(config: Record<string, string>): Promise<unknown>;
    toggleCallLinkWaitingRoom(linkToken: string, enabled: boolean, media?: 'audio' | 'video'): Promise<Record<string, string> | undefined>;
    storePrivacyTokens(entries: PrivacyTokenEntry[]): Promise<void>;
    updateBioPrivacy(value: string): Promise<unknown>;
    blockBot(botJid: string): Promise<unknown>;
    unblockBot(botJid: string): Promise<unknown>;
    getBotListV2(): Promise<BotProfile[]>;
    getBotProfile(botJid: string): Promise<BotProfile | null>;
    fetchABProps(protocol?: string, hash?: string, refreshId?: string | null, group?: string | null): Promise<Record<string, string>>;
    removeCompanionDevice(jid: string, reason?: string): Promise<unknown>;
    updateKeyIndexList(ts: number | string, content: Buffer): Promise<unknown>;
    sendKeyIndexList(): Promise<void>;
    fetchMediaConn(lastId?: string | null): Promise<unknown>;
    deleteBroadcastList(listId: string | number): Promise<unknown>;
    fetchQRCode(code: string, addressingMode?: 'lid' | null): Promise<unknown>;
    confirmDeviceLogout(id: string | number, approve?: boolean): Promise<unknown>;

    // ---- Group calls ----
    /** Start a group call in `jid`, ringing each participant JID. Returns { id, to }. */
    groupCall(jid: string, participants?: string[], isVideo?: boolean): Promise<{ id: string; to: string }>;
    /** Cancel / hang up a group call started with `groupCall`. Returns { id, to }. */
    cancelGroupCall(jid: string, callId: string): Promise<{ id: string; to: string }>;

    // ---- AI groups (ported from baron-baileys-v2) ----
    aiGroupMetadata(jid: string): Promise<unknown>;
    /** Send a prompt to the Meta AI bot and resolve with the decrypted response. */
    aiPrompt(jid: string, prompt: string, options?: AIPromptOptions): Promise<unknown>;
    aiGroupCreate(subject: string, participants?: string[], options?: AIGroupCreateOptions): Promise<unknown>;
    aiGroupAddBot(jid: string, botUser?: string): Promise<unknown>;
    aiGroupLeave(id: string): Promise<unknown>;
    aiGroupParticipantsUpdate(jid: string, participants: string[], action: string): Promise<unknown>;
    aiGroupUpdateSubject(jid: string, subject: string): Promise<unknown>;
    aiGroupInviteCode(jid: string): Promise<unknown>;
    aiGroupRevokeInvite(jid: string): Promise<unknown>;
    aiGroupAcceptInvite(code: string): Promise<unknown>;
    aiGroupSettingUpdate(jid: string, setting: string): Promise<unknown>;
    aiGroupToggleEphemeral(jid: string, ephemeralExpiration: number): Promise<unknown>;

    // ---- Community / group extensions ----
    groupAcknowledge(jid: string): Promise<unknown>;
    groupGetLinkedParticipants(jid: string): Promise<Array<{ jid: string; phoneNumber?: string }>>;
    groupJoinLinked(parentJid: string, linkedGroupJid: string, type?: string): Promise<GroupJoinLinkedResult>;
    getGroupProfilePictures(jids: string[], type?: 'preview' | 'image'): Promise<GroupProfilePicture[]>;
    groupCreateSubGroupSuggestion(parentJid: string, suggestion: Array<Record<string, unknown>>): Promise<unknown>;
    groupSubGroupSuggestionsAction(parentJid: string, action: 'approve' | 'reject' | 'cancel', suggestions: Array<{ creator?: string; jid?: string }>): Promise<unknown>;

    // ---- Interop (Matrix bridge) ----
    initInterop(): Promise<unknown>;
    resetInteropSession(): Promise<unknown>;
    fetchIntegrators(): Promise<unknown>;
    acceptInteropTOS(): Promise<unknown>;
    optInIntegrators(): Promise<unknown>;
    optOutIntegrators(): Promise<unknown>;
    resolveInteropUser(jid: string): Promise<unknown>;
    resolveInteropUsers(jids: string[]): Promise<unknown>;
    getReachabilitySettings(): Promise<unknown>;
    setReachabilitySettings(settings: Record<string, unknown>): Promise<unknown>;
    blockInteropUser(jid: string): Promise<unknown>;
    unblockInteropUser(jid: string): Promise<unknown>;
    reportInteropSpam(jid: string): Promise<unknown>;
    trustInteropContact(jid: string): Promise<unknown>;
    createInteropGroup(subject: string, participants?: string[]): Promise<unknown>;
    leaveInteropGroup(jid: string): Promise<unknown>;
    addParticipantsToInteropGroup(jid: string, participants: string[]): Promise<unknown>;
    queryInteropGroupInfo(jid: string): Promise<unknown>;
    queryInteropPrivacySettings(): Promise<unknown>;
    updateInteropPrivacySetting(setting: string, value: string): Promise<unknown>;
    updateInteropPrivacySettingWithContactList(setting: string, value: string, contacts: string[]): Promise<unknown>;
    getInteropGroupAddPrivacy(): Promise<unknown>;

    // ---- Username / privacy / account layers ----
    checkUsername(username: string): Promise<unknown>;
    checkUsernameMulti(usernames: string[]): Promise<unknown>;
    setUsername(username: string, options?: Record<string, unknown>): Promise<unknown>;
    deleteUsername(): Promise<unknown>;
    getMyUsername(): Promise<unknown>;
    getUsernameRecommendations(): Promise<unknown>;
    setUsernamePin(pin: string): Promise<unknown>;
    findUserByUsername(username: string): Promise<unknown>;
    fetchContactUsernames(jids: string[]): Promise<unknown>;

    getPrivacySettings(): Promise<unknown>;
    setPrivacySetting(category: string, value: string): Promise<unknown>;
    updatePrivacyContactList(category: string, type: string, jids: string[]): Promise<unknown>;
    getPrivacyContactList(category: string): Promise<unknown>;
    updateTextStatus(status: string): Promise<unknown>;
    getTextStatusList(): Promise<unknown>;
    updateUserStatus(status: string): Promise<unknown>;
    fetchUserPictureInfo(jid: string): Promise<unknown>;
    setProfilePictureMex(jid: string, image: Buffer): Promise<unknown>;

    hasPassword(): Promise<unknown>;
    setPassword(password: string): Promise<unknown>;
    checkPassword(password: string): Promise<unknown>;
    deletePassword(): Promise<unknown>;
    passkeyExists(): Promise<unknown>;
    getRegistrationUpsells(): Promise<unknown>;
    contactsUpload(contacts: unknown[]): Promise<unknown>;
    submitAge(age: number): Promise<unknown>;

    managedAccountInitiateLinking(): Promise<unknown>;
    managedAccountValidateLinking(token: string): Promise<unknown>;
    managedAccountAcceptLinking(token: string): Promise<unknown>;
    managedAccountCompleteLinking(token: string): Promise<unknown>;
    managedAccountRevokeLinking(): Promise<unknown>;
    managedAccountSyncActivities(): Promise<unknown>;
    managedAccountUpdatePin(pin: string): Promise<unknown>;

    // ---- GraphQL layer ----
    setAccessToken(token: string): Promise<void>;
    setWamoAuth(token: string): Promise<void>;
    acquireAccessToken(): Promise<unknown>;
    executeWWWGraphQL(query: string, variables?: Record<string, unknown>): Promise<unknown>;
    executeFacebookGraphQL(query: string, variables?: Record<string, unknown>): Promise<unknown>;
    executeWamoGraphQL(query: string, variables?: Record<string, unknown>): Promise<unknown>;

    [key: string]: unknown;
}

export interface SocketConfig {
    [key: string]: unknown;
}

export interface CacheManagerStore {
    get(key: string): Promise<unknown>;
    set(key: string, value: unknown, ttl?: number): Promise<unknown>;
    delete(key: string): Promise<boolean>;
    keys(pattern?: string): Promise<string[]>;
    reset?(): Promise<void>;
}

/** Build a full auth-state (creds + keys) backed by a cache-manager store. */
export declare function makeCacheManagerAuthState(store: CacheManagerStore, sessionKey?: string): Promise<{
    state: unknown;
    saveCreds: () => Promise<void>;
}>;

declare function makeWASocket(config: SocketConfig): WASocket;
export { makeWASocket };
export default makeWASocket;
