import { proto } from '../../WAProto/index.js'
import type { BinaryNode } from '../WABinary'
import type { WAMessage, WAMessageContent } from '../Types'

/**
 * Interactive-message optimizations ported from WhiskeySockets Baileys
 * (packages/baileys/src/Utils/interactive-messages.ts), trimmed to the
 * self-contained subset wbails-v2 was missing: native-flow button building,
 * the `<biz>` node decision (getBizNodeForMessage/getNativeFlowName) and
 * interactive reply reading (getInteractiveResponse). The authoring-shape
 * builders (buildInteractiveMessage/buildListMessage/...) depend on
 * WhiskeySockets-7 option types wbails does not carry, so they are not
 * ported here; HEX bridges those locally (shared/baileysCompat.js).
 */

/**
 * Native flow name for a button name, as WA Web maps it
 * (WAWebBizTemplateAndInteractiveMessagesUtils.getNativeFlowNameByButtonName).
 */
const BUTTON_NAME_TO_NATIVE_FLOW: { readonly [name: string]: string } = {
	offer_payment_account: 'offer_payment_account',
	review_and_pay: 'order_details',
	payment_info: 'payment_info',
	br_payment_state: 'br_payment_state',
	review_order: 'order_status',
	order_status: 'order_status',
	payment_status: 'payment_status',
	payment_method: 'payment_method',
	open_webview: 'message_with_link',
	message_with_link_status: 'message_with_link_status',
	cta_url: 'cta_url',
	cta_call: 'cta_call',
	quick_reply: 'quick_reply',
	catalog_message: 'catalog_message',
	cta_catalog: 'cta_catalog',
	cta_copy: 'cta_copy',
	galaxy_message: 'galaxy_message',
	payment_reminder: 'payment_reminder',
	booking_confirmation: 'booking_confirmation',
	booking_status: 'booking_confirmation',
	call_permission_request: 'call_permission_request',
	payment_request: 'payment_request',
	api_signup: 'api_signup',
	inapp_signup: 'inapp_signup',
	cta_app: 'cta_app',
	form_message: 'form_message'
}

/** The `<biz>` flow name that accepts any button set on the receiving side */
const MIXED_NATIVE_FLOW = 'mixed'

/** Own keys only, so a button named like an Object.prototype member (`constructor`) is unknown */
const knownNativeFlow = (name: string | null | undefined) =>
	name && Object.prototype.hasOwnProperty.call(BUTTON_NAME_TO_NATIVE_FLOW, name)
		? BUTTON_NAME_TO_NATIVE_FLOW[name]!
		: undefined

export type NativeFlowButton =
	| { name: string; buttonParamsJson?: string; params?: Record<string, unknown> }
	| { type: 'quick_reply'; id: string; text: string }
	| { type: 'cta_url'; text: string; url: string; merchantUrl?: string }
	| { type: 'cta_call'; text: string; phoneNumber: string }
	| { type: 'cta_copy'; text: string; code: string }
	| { type: 'send_location'; text?: string }

/** Builds the proto of one native flow button */
export const buildNativeFlowButton = (
	button: NativeFlowButton
): proto.Message.InteractiveMessage.NativeFlowMessage.INativeFlowButton => {
	if (!('type' in button)) {
		return {
			name: button.name,
			buttonParamsJson: button.buttonParamsJson ?? JSON.stringify(button.params ?? {})
		}
	}

	switch (button.type) {
		case 'quick_reply':
			return { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: button.text, id: button.id }) }
		case 'cta_url':
			return {
				name: 'cta_url',
				buttonParamsJson: JSON.stringify({
					display_text: button.text,
					url: button.url,
					...(button.merchantUrl ? { merchant_url: button.merchantUrl } : {})
				})
			}
		case 'cta_call':
			return {
				name: 'cta_call',
				buttonParamsJson: JSON.stringify({ display_text: button.text, phone_number: button.phoneNumber })
			}
		case 'cta_copy':
			return {
				name: 'cta_copy',
				buttonParamsJson: JSON.stringify({ display_text: button.text, copy_code: button.code })
			}
		case 'send_location':
			return {
				name: 'send_location',
				buttonParamsJson: JSON.stringify(button.text ? { display_text: button.text } : {})
			}
	}
}

/**
 * Native flow name for the `<biz>` node: always `mixed` for an interactive message. WA Web accepts
 * `mixed` for any button set (WAWebE2EProtoUtils.isValidNativeFlowName) and still validates each flow
 * from the buttons themselves.
 */
export const getNativeFlowName = (content: WAMessageContent | null | undefined): string | undefined => {
	const interactive = content?.interactiveMessage
	if (interactive && !interactive.shopStorefrontMessage) {
		return MIXED_NATIVE_FLOW
	}

	return undefined
}

const unwrap = (content: WAMessageContent | null | undefined) => {
	for (let i = 0; i < 5 && content; i++) {
		const inner =
			content.ephemeralMessage ||
			content.viewOnceMessage ||
			content.viewOnceMessageV2 ||
			content.viewOnceMessageV2Extension ||
			content.documentWithCaptionMessage ||
			content.deviceSentMessage
		if (!inner?.message) {
			break
		}

		content = inner.message
	}

	return content
}

/**
 * The `<biz>` node WhatsApp requires next to an outgoing list or interactive message,
 * decided in one place for every send path:
 *
 * - interactive message: `<biz><interactive type="native_flow" v="1"><native_flow name="…"/></interactive></biz>`,
 *   named by {@link getNativeFlowName}.
 * - list: `<biz><list type="single_select|product_list" v="2"/></biz>`. Receivers drop a list without it.
 *
 * Returns `undefined` for every other message, templates included.
 */
export const getBizNodeForMessage = (message: WAMessageContent | null | undefined): BinaryNode | undefined => {
	const content = unwrap(message)
	if (!content) {
		return undefined
	}

	if (content.listMessage) {
		const type =
			content.listMessage.listType === proto.Message.ListMessage.ListType.PRODUCT_LIST
				? 'product_list'
				: 'single_select'
		return { tag: 'biz', attrs: {}, content: [{ tag: 'list', attrs: { type, v: '2' } }] }
	}

	const nativeFlowName = getNativeFlowName(content)
	if (nativeFlowName) {
		return {
			tag: 'biz',
			attrs: {},
			content: [
				{
					tag: 'interactive',
					attrs: { type: 'native_flow', v: '1' },
					content: [{ tag: 'native_flow', attrs: { name: nativeFlowName } }]
				}
			]
		}
	}

	return undefined
}

export type InteractiveResponse =
	| {
			type: 'buttons'
			id: string
			text: string
			quotedId?: string
			quotedParticipant?: string
	  }
	| {
			type: 'template'
			id: string
			text: string
			index: number
			carouselCardIndex?: number
			quotedId?: string
			quotedParticipant?: string
	  }
	| {
			type: 'list'
			id: string
			title: string
			description?: string
			quotedId?: string
			quotedParticipant?: string
	  }
	| {
			type: 'native_flow'
			name: string
			version?: number | null
			paramsJson?: string
			params?: unknown
			id?: string
			text: string
			quotedId?: string
			quotedParticipant?: string
	  }

const isWebMessageInfo = (value: proto.IWebMessageInfo | WAMessageContent): value is proto.IWebMessageInfo =>
	'key' in value || 'message' in value

/**
 * Reads the choice a user made on buttons, a list, a template or a native flow.
 * Accepts a full message from `messages.upsert` or its `message` content.
 * Returns `undefined` when the message is not such a reply.
 */
export const getInteractiveResponse = (
	message: WAMessage | proto.IWebMessageInfo | WAMessageContent | null | undefined
): InteractiveResponse | undefined => {
	if (!message) {
		return undefined
	}

	const content = unwrap(isWebMessageInfo(message) ? message.message : message)
	if (!content) {
		return undefined
	}

	const quoted = (contextInfo: proto.IContextInfo | null | undefined) => ({
		quotedId: contextInfo?.stanzaId ?? undefined,
		quotedParticipant: contextInfo?.participant ?? undefined
	})

	if (content.buttonsResponseMessage) {
		const res = content.buttonsResponseMessage
		return {
			type: 'buttons',
			id: res.selectedButtonId ?? '',
			text: res.selectedDisplayText ?? '',
			...quoted(res.contextInfo)
		}
	}

	if (content.templateButtonReplyMessage) {
		const res = content.templateButtonReplyMessage
		return {
			type: 'template',
			id: res.selectedId ?? '',
			text: res.selectedDisplayText ?? '',
			index: res.selectedIndex ?? 0,
			carouselCardIndex: res.selectedCarouselCardIndex ?? undefined,
			...quoted(res.contextInfo)
		}
	}

	if (content.listResponseMessage) {
		const res = content.listResponseMessage
		return {
			type: 'list',
			id: res.singleSelectReply?.selectedRowId ?? '',
			title: res.title ?? '',
			description: res.description ?? undefined,
			...quoted(res.contextInfo)
		}
	}

	if (content.interactiveResponseMessage) {
		const res = content.interactiveResponseMessage
		const flow = res.nativeFlowResponseMessage
		let params: unknown
		try {
			params = flow?.paramsJson ? JSON.parse(flow.paramsJson) : undefined
		} catch {
			params = undefined
		}

		const id =
			params && typeof params === 'object' && typeof (params as { id?: unknown }).id === 'string'
				? (params as { id: string }).id
				: undefined
		return {
			type: 'native_flow',
			name: flow?.name ?? '',
			version: flow?.version ?? undefined,
			paramsJson: flow?.paramsJson ?? undefined,
			params,
			id,
			text: res.body?.text ?? '',
			...quoted(res.contextInfo)
		}
	}

	return undefined
}

/**
 * Convenience builders for common interactive payload shapes (additive, plogme-inspired).
 * These return objects that can be passed directly to sendMessage().
 */

export const buildInteractiveMessage = (input: {
	body?: string
	footer?: string
	header?: string
	title?: string
	thumbnail?: string | { url: string }
	image?: any
	video?: any
	document?: any
	mimetype?: string
	fileName?: string
	jpegThumbnail?: any
	nativeFlowMessage?: proto.Message.InteractiveMessage.INativeFlowMessage
	buttons?: proto.Message.InteractiveMessage.NativeFlowMessage.INativeFlowButton[]
	contextInfo?: proto.IContextInfo
	externalAdReply?: any
}) => ({ interactiveMessage: input })

export const buildInteractiveButtonsMessage = (input: {
	text?: string
	caption?: string
	title?: string
	subtitle?: string
	footer?: string
	interactiveButtons: NativeFlowButton[] | proto.Message.InteractiveMessage.NativeFlowMessage.INativeFlowButton[]
	header?: any
	hasMediaAttachment?: boolean
	image?: any
	video?: any
	document?: any
	mimetype?: string
	jpegThumbnail?: any
	location?: any
	product?: any
	businessOwnerJid?: string
	contextInfo?: proto.IContextInfo
}) => ({
	interactiveButtons: (input.interactiveButtons || []).map((b: any) => ('name' in b && !('type' in b)) ? b : buildNativeFlowButton(b as NativeFlowButton)),
	text: input.text ?? input.caption,
	title: input.title,
	subtitle: input.subtitle,
	footer: input.footer,
	header: input.header,
	hasMediaAttachment: input.hasMediaAttachment,
	image: input.image,
	video: input.video,
	document: input.document,
	mimetype: input.mimetype,
	jpegThumbnail: input.jpegThumbnail,
	location: input.location,
	product: input.product,
	businessOwnerJid: input.businessOwnerJid,
	contextInfo: input.contextInfo
})

export const buildListMessage = (listMessage: proto.Message.IListMessage) => ({ listMessage })

export const buildTemplateMessage = (templateMessage: proto.Message.ITemplateMessage) => ({ templateMessage })

export const buildButtonsMessage = (buttonsMessage: proto.Message.IButtonsMessage) => ({ buttonsMessage })

export const buildCarouselMessage = (cards: proto.Message.IInteractiveMessage[], body?: string, footer?: string) => ({
	interactiveMessage: {
		body: { text: body || '' },
		footer: { text: footer || '' },
		carouselMessage: { cards, messageVersion: 1 }
	} as any
})

export const buildProductMessage = (productMessage: {
	title?: string
	description?: string
	thumbnail?: any
	productId?: string
	retailerId?: string
	url?: string
	body?: string
	footer?: string
	buttons?: proto.Message.InteractiveMessage.NativeFlowMessage.INativeFlowButton[]
	priceAmount1000?: number | string | null
	currencyCode?: string
	businessOwnerJid?: string
}) => ({ productMessage })

export const buildRequestPaymentMessage = (requestPaymentMessage: {
	amount?: number | string
	currency?: string
	from?: string
	expiry?: number | string
	note?: string
	sticker?: any
	background?: any
}) => ({ requestPaymentMessage })

export const buildPollResultMessage = (pollResult: { name: string; pollVotes: Array<{ optionName: string; optionVoteCount: number | string }> }) => ({ pollResult })
