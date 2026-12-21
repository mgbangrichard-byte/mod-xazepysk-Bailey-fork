import { Boom } from '@hapi/boom'
import { randomBytes } from 'crypto'
import { promises as fs } from 'fs'
import { type Transform } from 'stream'
import { proto } from '../../WAProto/index.js'
import {
	CALL_AUDIO_PREFIX,
	CALL_VIDEO_PREFIX,
	MEDIA_KEYS,
	type MediaType,
	URL_REGEX,
	WA_DEFAULT_EPHEMERAL
} from '../Defaults'
import type {
	AnyMediaMessageContent,
	AnyMessageContent,
	DownloadableMessage,
	MessageContentGenerationOptions,
	MessageGenerationOptions,
	MessageGenerationOptionsFromContent,
	MessageUserReceipt,
	MessageWithContextInfo,
	WAMediaUpload,
	WAMessage,
	WAMessageContent,
	WAMessageKey,
	WATextMessage
} from '../Types'
import { WAMessageStatus, WAProto } from '../Types'
import { isJidGroup, isJidNewsletter, isJidStatusBroadcast, jidNormalizedUser } from '../WABinary'
import { sha256 } from './crypto'
import { generateMessageIDV2, getKeyAuthor, unixTimestampSeconds } from './generics'
import type { ILogger } from './logger'
import {
	downloadContentFromMessage,
	encryptedStream,
	generateThumbnail,
	getAudioDuration,
	getAudioWaveform,
	getRawMediaUploadData,
	type MediaDownloadOptions
} from './messages-media'
import { shouldIncludeReportingToken } from './reporting-utils'
type ExtractByKey<T, K extends PropertyKey> = T extends Record<K, any> ? T : never
type RequireKey<T, K extends keyof T> = T & {
	[P in K]-?: Exclude<T[P], null | undefined>
}

type WithKey<T, K extends PropertyKey> = T extends unknown ? (K extends keyof T ? RequireKey<T, K> : never) : never

type MediaUploadData = {
	media: WAMediaUpload
	caption?: string
	ptt?: boolean
	ptv?: boolean
	seconds?: number
	gifPlayback?: boolean
	fileName?: string
	jpegThumbnail?: string
	mimetype?: string
	width?: number
	height?: number
	waveform?: Uint8Array
	backgroundArgb?: number
}

const MIMETYPE_MAP: { [T in MediaType]?: string } = {
	image: 'image/jpeg',
	video: 'video/mp4',
	document: 'application/pdf',
	audio: 'audio/ogg; codecs=opus',
	sticker: 'image/webp',
	'product-catalog-image': 'image/jpeg'
}

const MessageTypeProto = {
	image: WAProto.Message.ImageMessage,
	video: WAProto.Message.VideoMessage,
	audio: WAProto.Message.AudioMessage,
	sticker: WAProto.Message.StickerMessage,
	document: WAProto.Message.DocumentMessage
} as const

/**
 * Uses a regex to test whether the string contains a URL, and returns the URL if it does.
 * @param text eg. hello https://google.com
 * @returns the URL, eg. https://google.com
 */
export const extractUrlFromText = (text: string) => text.match(URL_REGEX)?.[0]

export const generateLinkPreviewIfRequired = async (
	text: string,
	getUrlInfo: MessageGenerationOptions['getUrlInfo'],
	logger: MessageGenerationOptions['logger']
) => {
	const url = extractUrlFromText(text)
	if (!!getUrlInfo && url) {
		try {
			const urlInfo = await getUrlInfo(url)
			return urlInfo
		} catch (error: any) {
			// ignore if fails
			logger?.warn({ trace: error.stack }, 'url generation failed')
		}
	}
}

const assertColor = async (color: any) => {
	let assertedColor
	if (typeof color === 'number') {
		assertedColor = color > 0 ? color : 0xffffffff + Number(color) + 1
	} else {
		let hex = color.trim().replace('#', '')
		if (hex.length <= 6) {
			hex = 'FF' + hex.padStart(6, '0')
		}

		assertedColor = parseInt(hex, 16)
		return assertedColor
	}
}

export const prepareWAMessageMedia = async (
	message: AnyMediaMessageContent,
	options: MessageContentGenerationOptions
) => {
	const logger = options.logger

	let mediaType: (typeof MEDIA_KEYS)[number] | undefined
	for (const key of MEDIA_KEYS) {
		if (key in message) {
			mediaType = key
		}
	}

	if (!mediaType) {
		throw new Boom('Invalid media type', { statusCode: 400 })
	}

	const uploadData: MediaUploadData = {
		...message,
		media: (message as any)[mediaType]
	}
	delete (uploadData as any)[mediaType]
	// check if cacheable + generate cache key
	const cacheableKey =
		typeof uploadData.media === 'object' &&
		'url' in uploadData.media &&
		!!uploadData.media.url &&
		!!options.mediaCache &&
		mediaType + ':' + uploadData.media.url.toString()

	if (mediaType === 'document' && !uploadData.fileName) {
		uploadData.fileName = 'file'
	}

	if (!uploadData.mimetype) {
		uploadData.mimetype = MIMETYPE_MAP[mediaType]
	}

	if (cacheableKey) {
		const mediaBuff = await options.mediaCache!.get<Buffer>(cacheableKey)
		if (mediaBuff) {
			logger?.debug({ cacheableKey }, 'got media cache hit')

			const obj = proto.Message.decode(mediaBuff)
			const key = `${mediaType}Message`

			Object.assign(obj[key as keyof proto.Message]!, { ...uploadData, media: undefined })

			return obj
		}
	}

	const isNewsletter = !!options.jid && isJidNewsletter(options.jid)
	if (isNewsletter) {
		logger?.info({ key: cacheableKey }, 'Preparing raw media for newsletter')
		const { filePath, fileSha256, fileLength } = await getRawMediaUploadData(
			uploadData.media,
			options.mediaTypeOverride || mediaType,
			logger
		)

		const fileSha256B64 = fileSha256.toString('base64')
		const { mediaUrl, directPath } = await options.upload(filePath, {
			fileEncSha256B64: fileSha256B64,
			mediaType: mediaType,
			timeoutMs: options.mediaUploadTimeoutMs
		})

		await fs.unlink(filePath)

		const obj = WAProto.Message.fromObject({
			// todo: add more support here
			[`${mediaType}Message`]: (MessageTypeProto as any)[mediaType].fromObject({
				url: mediaUrl,
				directPath,
				fileSha256,
				fileLength,
				...uploadData,
				media: undefined
			})
		})

		if (uploadData.ptv) {
			obj.ptvMessage = obj.videoMessage
			delete obj.videoMessage
		}

		if (obj.stickerMessage) {
			obj.stickerMessage.stickerSentTs = Date.now()
		}

		if (cacheableKey) {
			logger?.debug({ cacheableKey }, 'set cache')
			await options.mediaCache!.set(cacheableKey, WAProto.Message.encode(obj).finish())
		}

		return obj
	}

	const requiresDurationComputation = mediaType === 'audio' && typeof uploadData.seconds === 'undefined'
	const requiresThumbnailComputation =
		(mediaType === 'image' || mediaType === 'video') && typeof uploadData['jpegThumbnail'] === 'undefined'
	const requiresWaveformProcessing =
		mediaType === 'audio' && uploadData.ptt === true && typeof uploadData.waveform === 'undefined'
	const requiresAudioBackground = options.backgroundColor && mediaType === 'audio' && uploadData.ptt === true
	const requiresOriginalForSomeProcessing = requiresDurationComputation || requiresThumbnailComputation
	const { mediaKey, encFilePath, originalFilePath, fileEncSha256, fileSha256, fileLength } = await encryptedStream(
		uploadData.media,
		options.mediaTypeOverride || mediaType,
		{
			logger,
			saveOriginalFileIfRequired: requiresOriginalForSomeProcessing,
			opts: options.options
		}
	)

	const fileEncSha256B64 = fileEncSha256.toString('base64')
	const [{ mediaUrl, directPath }] = await Promise.all([
		(async () => {
			const result = await options.upload(encFilePath, {
				fileEncSha256B64,
				mediaType,
				timeoutMs: options.mediaUploadTimeoutMs
			})
			logger?.debug({ mediaType, cacheableKey }, 'uploaded media')
			return result
		})(),
		(async () => {
			try {
				if (requiresThumbnailComputation) {
					const { thumbnail, originalImageDimensions } = await generateThumbnail(
						originalFilePath!,
						mediaType as 'image' | 'video',
						options
					)
					uploadData.jpegThumbnail = thumbnail
					if (!uploadData.width && originalImageDimensions) {
						uploadData.width = originalImageDimensions.width
						uploadData.height = originalImageDimensions.height
						logger?.debug('set dimensions')
					}

					logger?.debug('generated thumbnail')
				}

				if (requiresDurationComputation) {
					uploadData.seconds = await getAudioDuration(originalFilePath!)
					logger?.debug('computed audio duration')
				}

				if (requiresWaveformProcessing) {
					uploadData.waveform = await getAudioWaveform(originalFilePath!, logger)
					logger?.debug('processed waveform')
				}

				if (requiresAudioBackground) {
					uploadData.backgroundArgb = await assertColor(options.backgroundColor)
					logger?.debug('computed backgroundColor audio status')
				}
			} catch (error) {
				logger?.warn({ trace: (error as any).stack }, 'failed to obtain extra info')
			}
		})()
	]).finally(async () => {
		try {
			await fs.unlink(encFilePath)
			if (originalFilePath) {
				await fs.unlink(originalFilePath)
			}

			logger?.debug('removed tmp files')
		} catch (error) {
			logger?.warn('failed to remove tmp file')
		}
	})

	const obj = WAProto.Message.fromObject({
		[`${mediaType}Message`]: MessageTypeProto[mediaType as keyof typeof MessageTypeProto].fromObject({
			url: mediaUrl,
			directPath,
			mediaKey,
			fileEncSha256,
			fileSha256,
			fileLength,
			mediaKeyTimestamp: unixTimestampSeconds(),
			...uploadData,
			media: undefined
		})
	})

	if (uploadData.ptv) {
		obj.ptvMessage = obj.videoMessage
		delete obj.videoMessage
	}

	if (cacheableKey) {
		logger?.debug({ cacheableKey }, 'set cache')
		await options.mediaCache!.set(cacheableKey, WAProto.Message.encode(obj).finish())
	}

	return obj
}

export const prepareDisappearingMessageSettingContent = (ephemeralExpiration?: number) => {
	ephemeralExpiration = ephemeralExpiration || 0
	const content: WAMessageContent = {
		ephemeralMessage: {
			message: {
				protocolMessage: {
					type: WAProto.Message.ProtocolMessage.Type.EPHEMERAL_SETTING,
					ephemeralExpiration
				}
			}
		}
	}
	return WAProto.Message.fromObject(content)
}

/**
 * Generate forwarded message content like WA does
 * @param message the message to forward
 * @param options.forceForward will show the message as forwarded even if it is from you
 */
export const generateForwardMessageContent = (message: WAMessage, forceForward?: boolean) => {
	let content = message.message
	if (!content) {
		throw new Boom('no content in message', { statusCode: 400 })
	}

	// hacky copy
	content = normalizeMessageContent(content)
	content = proto.Message.decode(proto.Message.encode(content!).finish())

	let key = Object.keys(content)[0] as keyof proto.IMessage

	let score = (content?.[key] as { contextInfo: proto.IContextInfo })?.contextInfo?.forwardingScore || 0
	score += message.key.fromMe && !forceForward ? 0 : 1
	if (key === 'conversation') {
		content.extendedTextMessage = { text: content[key] }
		delete content.conversation

		key = 'extendedTextMessage'
	}

	const key_ = content?.[key] as { contextInfo: proto.IContextInfo }
	if (score > 0) {
		key_.contextInfo = { forwardingScore: score, isForwarded: true }
	} else {
		key_.contextInfo = {}
	}

	return content
}

export const hasNonNullishProperty = <K extends PropertyKey>(
	message: AnyMessageContent,
	key: K
): message is ExtractByKey<AnyMessageContent, K> => {
	return (
		typeof message === 'object' &&
		message !== null &&
		key in message &&
		(message as any)[key] !== null &&
		(message as any)[key] !== undefined
	)
}

function hasOptionalProperty<T, K extends PropertyKey>(obj: T, key: K): obj is WithKey<T, K> {
	return typeof obj === 'object' && obj !== null && key in obj && (obj as any)[key] !== null
}


const prepareProductMessage = async (message: any, options: MessageContentGenerationOptions) => {
	if (!message.businessOwnerJid) {
		throw new Boom('"businessOwnerJid" is missing from the content', { statusCode: 400 })
	}
	const { imageMessage } = await prepareWAMessageMedia(
		{ image: message.image || message.product?.productImage },
		options
	)
	const { image: _image, ...content } = message
	content.product = {
		currencyCode: 'IDR',
		priceAmount1000: 1000,
		title: 'Product',
		...message.product,
		productImage: imageMessage
	}
	return content
}

const prepareNativeFlowButtons = (message: any) => {
	const buttons = message.nativeFlow
	const isButtonsFieldArray = Array.isArray(buttons)
	const correctedField = isButtonsFieldArray ? buttons : buttons?.buttons || []
	const messageParamsJson: any = {}
	if (hasOptionalProperty(message, 'offerText') && !!(message as any).offerText) {
		Object.assign(messageParamsJson, {
			limited_time_offer: {
				text: (message as any).offerText,
				url: (message as any).offerUrl || '',
				copy_code: (message as any).offerCode,
				expiration_time: (message as any).offerExpiration
			}
		})
	}
	if (hasOptionalProperty(message, 'optionText') && !!(message as any).optionText) {
		Object.assign(messageParamsJson, {
			bottom_sheet: {
				in_thread_buttons_limit: 1,
				divider_indices: Array.from({ length: correctedField.length }, (_, index: number) => index),
				list_title: (message as any).optionTitle || 'Select Options',
				button_title: (message as any).optionText
			}
		})
	}
	return {
		buttons: correctedField.map((button: any) => {
			const buttonText = button.text || button.buttonText
			const buttonIcon = button.icon?.toUpperCase?.()
			if (hasOptionalProperty(button, 'id') && !!button.id) {
				return { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: buttonText || 'Click', id: button.id, icon: buttonIcon, ...(button.toast ? { toast: button.toast } : {}) }) }
			} else if (hasOptionalProperty(button, 'copy') && !!button.copy) {
				return { name: 'cta_copy', buttonParamsJson: JSON.stringify({ display_text: buttonText || 'Copy', copy_code: button.copy, icon: buttonIcon, ...(button.toast ? { toast: button.toast } : {}) }) }
			} else if (hasOptionalProperty(button, 'url') && !!button.url) {
				return { name: 'cta_url', buttonParamsJson: JSON.stringify({ display_text: buttonText || 'Visit', url: button.url, merchant_url: button.url, webview_interaction: button.useWebview, ...(button.toast ? { toast: button.toast } : {}), icon: buttonIcon }) }
			} else if (hasOptionalProperty(button, 'call') && !!button.call) {
				return { name: 'cta_call', buttonParamsJson: JSON.stringify({ display_text: buttonText || 'Call', phone_number: button.call, icon: buttonIcon }) }
			} else if (hasOptionalProperty(button, 'sections') && !!button.sections) {
				return { name: 'single_select', buttonParamsJson: JSON.stringify({ title: buttonText, sections: button.sections }) }
			} else if (hasOptionalProperty(button, 'productId') && !!button.productId) {
				return { name: 'automated_greeting_message_view_catalog', buttonParamsJson: JSON.stringify({ business_phone_number: button.businessJid, catalog_product_id: button.productId }) }
			} else if (hasOptionalProperty(button, 'catalog') && !!button.catalog) {
				return { name: 'catalog_message', buttonParamsJson: JSON.stringify({ ...button }) }
			} else if (hasOptionalProperty(button, 'name') && !!button.name) {
				return { name: button.name, buttonParamsJson: button.paramsJson }
			}
			return button
		}),
		messageParamsJson: JSON.stringify(messageParamsJson),
		messageVersion: 1
	}
}

export const hasValidInteractiveHeader = (message: any) => {
	return !!(message?.imageMessage || message?.videoMessage || message?.documentMessage || message?.productMessage || message?.locationMessage)
}

export const hasValidCarouselHeader = (message: any) => {
	return !!(message?.imageMessage || message?.videoMessage || message?.productMessage)
}
export const generateWAMessageContent = async (
	message: AnyMessageContent,
	options: MessageContentGenerationOptions
) => {
	let was: any = null
	let Sticker: any = null
	try {
		if (!was) {
			was = await import('wa-sticker-formatter')
			Sticker = was.Sticker || was.default || was
		}
	} catch {
		Sticker = null
	}

	let m: WAMessageContent = {}
	if (hasNonNullishProperty(message, 'interactiveButtons')) {
		const interactive = message as any
		const bodyText = interactive.text || interactive.caption || ''
		const buttons = (interactive.interactiveButtons || []).map((btn: any) => ({
			name: btn.name,
			buttonParamsJson:
				typeof btn.buttonParamsJson === 'string' ? btn.buttonParamsJson : JSON.stringify(btn.buttonParamsJson ?? {})
		}))
		let headerContent: any = {}
		let mediaAttached = typeof interactive.hasMediaAttachment === 'boolean' ? interactive.hasMediaAttachment : false
		if (interactive.image) {
			const src = typeof interactive.image === 'object' && (interactive.image as any).url ? { image: { url: (interactive.image as any).url } } : { image: interactive.image }
			const uploaded = await prepareWAMessageMedia(src as any, options)
			headerContent = { ...uploaded }
			mediaAttached = typeof interactive.hasMediaAttachment === 'boolean' ? interactive.hasMediaAttachment : true
		} else if (interactive.video) {
			const src = typeof interactive.video === 'object' && (interactive.video as any).url ? { video: { url: (interactive.video as any).url } } : { video: interactive.video }
			const uploaded = await prepareWAMessageMedia(src as any, options)
			headerContent = { ...uploaded }
			mediaAttached = typeof interactive.hasMediaAttachment === 'boolean' ? interactive.hasMediaAttachment : true
		} else if (interactive.document) {
			const docPayload: any = typeof interactive.document === 'object' && (interactive.document as any).url ? { document: { url: (interactive.document as any).url } } : { document: interactive.document }
			if (interactive.mimetype) docPayload.mimetype = interactive.mimetype
			const uploaded = await prepareWAMessageMedia(docPayload, options)
			if (interactive.jpegThumbnail) {
				;(uploaded as any).documentMessage.jpegThumbnail =
					typeof interactive.jpegThumbnail === 'string' ? Buffer.from(interactive.jpegThumbnail, 'base64') : interactive.jpegThumbnail
			}
			headerContent = { ...uploaded }
			mediaAttached = typeof interactive.hasMediaAttachment === 'boolean' ? interactive.hasMediaAttachment : true
		} else if (interactive.location) {
			headerContent = {
				locationMessage: {
					degreesLatitude: interactive.location.degressLatitude || interactive.location.degreesLatitude || 0,
					degreesLongitude: interactive.location.degressLongitude || interactive.location.degreesLongitude || 0,
					name: interactive.location.name || ''
				}
			}
			mediaAttached = typeof interactive.hasMediaAttachment === 'boolean' ? interactive.hasMediaAttachment : true
		} else if (interactive.product) {
			let productImage: any
			if (interactive.product.productImage) {
				const imgSrc =
					typeof interactive.product.productImage === 'object' && (interactive.product.productImage as any).url
						? { image: { url: (interactive.product.productImage as any).url } }
						: { image: interactive.product.productImage }
				const uploaded: any = await prepareWAMessageMedia(imgSrc as any, options)
				productImage = uploaded.imageMessage
			}
			headerContent = {
				productMessage: {
					product: {
						productImage,
						productId: interactive.product.productId,
						title: interactive.product.title,
						description: interactive.product.description,
						currencyCode: interactive.product.currencyCode || 'IDR',
						priceAmount1000: interactive.product.priceAmount1000,
						retailerId: interactive.product.retailerId,
						url: interactive.product.url,
						productImageCount: interactive.product.productImageCount || 1
					},
					businessOwnerJid: interactive.businessOwnerJid || '0@s.whatsapp.net'
				}
			}
			mediaAttached = typeof interactive.hasMediaAttachment === 'boolean' ? interactive.hasMediaAttachment : true
		} else if (interactive.header && typeof interactive.header === 'object') {
			headerContent = interactive.header
		}

		const header: any = {
			title: interactive.title || (typeof interactive.header === 'string' ? interactive.header : '') || '',
			subtitle: interactive.subtitle || '',
			hasMediaAttachment: mediaAttached,
			...headerContent
		}

		m.interactiveMessage = {
			body: { text: bodyText },
			footer: typeof interactive.footer === 'string' ? { text: interactive.footer || '' } : interactive.footer || { text: '' },
			header,
			bloksWidget: interactive.bloksWidget,
			nativeFlowMessage: {
				buttons,
				messageParamsJson: interactive.messageParamsJson,
				messageVersion: 1
			},
			carouselMessage: interactive.carousels ? { cards: interactive.carousels, messageVersion: 1 } : undefined,
			contextInfo: interactive.contextInfo
		}
	} else if (hasNonNullishProperty(message, 'buttonsMessage')) {
		m.buttonsMessage = message.buttonsMessage
	} else if (hasNonNullishProperty(message, 'templateMessage')) {
		m.templateMessage = message.templateMessage
	} else if (hasNonNullishProperty(message, 'listMessage')) {
		m.listMessage = message.listMessage
	} else if (hasNonNullishProperty(message, 'interactiveMessage')) {
		const im: any = (message as any).interactiveMessage
		let media: any = null
		if (im.thumbnail) {
			const src = typeof im.thumbnail === 'object' && im.thumbnail.url ? { image: { url: im.thumbnail.url } } : { image: im.thumbnail }
			media = await prepareWAMessageMedia(src as any, options)
		} else if (im.image) {
			const src = typeof im.image === 'object' && (im.image as any).url ? { image: { url: (im.image as any).url } } : { image: im.image }
			media = await prepareWAMessageMedia(src as any, options)
		} else if (im.video) {
			const src = typeof im.video === 'object' && (im.video as any).url ? { video: { url: (im.video as any).url } } : { video: im.video }
			media = await prepareWAMessageMedia(src as any, options)
		} else if (im.document) {
			const docPayload: any = typeof im.document === 'object' && (im.document as any).url ? { document: { url: (im.document as any).url } } : { document: im.document }
			if (im.jpegThumbnail) {
				docPayload.jpegThumbnail = typeof im.jpegThumbnail === 'object' && (im.jpegThumbnail as any).url ? { url: (im.jpegThumbnail as any).url } : im.jpegThumbnail
			}
			media = await prepareWAMessageMedia(docPayload, options)
			if (im.fileName && (media as any).documentMessage) (media as any).documentMessage.fileName = im.fileName
			if (im.mimetype && (media as any).documentMessage) (media as any).documentMessage.mimetype = im.mimetype
		}

		const interactiveMessage: any = {
			body: { text: im.title || im.body || '' },
			footer: { text: im.footer || '' }
		}
		if (im.buttons && im.buttons.length > 0) {
			interactiveMessage.nativeFlowMessage = { buttons: im.buttons }
			if (im.nativeFlowMessage) interactiveMessage.nativeFlowMessage = { ...interactiveMessage.nativeFlowMessage, ...im.nativeFlowMessage }
		} else if (im.nativeFlowMessage) {
			interactiveMessage.nativeFlowMessage = im.nativeFlowMessage
		}
		if (media) {
			interactiveMessage.header = { title: im.header || '', hasMediaAttachment: true, ...media }
		} else {
			interactiveMessage.header = { title: im.header || '', hasMediaAttachment: false }
		}
		const finalContextInfo: any = {}
		if (im.contextInfo) Object.assign(finalContextInfo, im.contextInfo)
		if (im.externalAdReply) {
			finalContextInfo.externalAdReply = {
				title: im.externalAdReply.title || '',
				body: im.externalAdReply.body || '',
				mediaType: im.externalAdReply.mediaType || 1,
				thumbnailUrl: im.externalAdReply.thumbnailUrl || '',
				mediaUrl: im.externalAdReply.mediaUrl || '',
				sourceUrl: im.externalAdReply.sourceUrl || '',
				showAdAttribution: im.externalAdReply.showAdAttribution || false,
				renderLargerThumbnail: im.externalAdReply.renderLargerThumbnail || false,
				...im.externalAdReply
			}
		}
		if (Object.keys(finalContextInfo).length > 0) interactiveMessage.contextInfo = finalContextInfo
		m.interactiveMessage = interactiveMessage
	} else if (hasNonNullishProperty(message, 'requestPaymentMessage')) {
		const data: any = (message as any).requestPaymentMessage
		let notes: any = {}
		if (data.sticker?.stickerMessage) {
			notes = { stickerMessage: { ...data.sticker.stickerMessage } }
		} else if (data.note) {
			notes = { extendedTextMessage: { text: data.note } }
		}
		m.requestPaymentMessage = WAProto.Message.RequestPaymentMessage.fromObject({
			expiryTimestamp: data.expiry || 0,
			amount1000: data.amount || 0,
			currencyCodeIso4217: data.currency || 'IDR',
			requestFrom: data.from || '0@s.whatsapp.net',
			noteMessage: notes,
			background: data.background ?? { id: 'DEFAULT', placeholderArgb: 0xfff0f0f0 }
		} as any)
	} else if (hasNonNullishProperty(message, 'pollResult') || hasNonNullishProperty(message, 'pollResultMessage')) {
		const pollData: any = (message as any).pollResultMessage || (message as any).pollResult
		m.pollResultSnapshotMessage = {
			name: pollData.name,
			pollVotes: (pollData.pollVotes || []).map((vote: any) => ({
				optionName: vote.optionName,
				optionVoteCount: typeof vote.optionVoteCount === 'number' ? vote.optionVoteCount.toString() : vote.optionVoteCount
			}))
		} as any
	} else if (hasNonNullishProperty(message, 'productMessage')) {
		const pm: any = (message as any).productMessage
		// plogme-style rich productMessage (interactive product) vs simple product
		if (pm.productId || pm.title || pm.thumbnail) {
			let productImage: any
			if (Buffer.isBuffer(pm.thumbnail)) {
				const { imageMessage } = await generateWAMessageContent({ image: pm.thumbnail } as any, options)
				productImage = imageMessage
			} else if (pm.thumbnail && typeof pm.thumbnail === 'object' && (pm.thumbnail as any).url) {
				const { imageMessage } = await generateWAMessageContent({ image: { url: (pm.thumbnail as any).url } } as any, options)
				productImage = imageMessage
			}
			m.productMessage = WAProto.Message.ProductMessage.create({
				product: {
					productImage,
					productId: pm.productId,
					title: pm.title,
					description: pm.description,
					currencyCode: pm.currencyCode || 'IDR',
					priceAmount1000: pm.priceAmount1000,
					retailerId: pm.retailerId,
					url: pm.url,
					productImageCount: 1
				} as any,
				businessOwnerJid: pm.businessOwnerJid || '0@s.whatsapp.net'
			} as any)
			// if buttons/body/footer provided, wrap as interactive product viewOnce like plogme
			if (pm.buttons || pm.body || pm.footer) {
				m = {
					viewOnceMessage: {
						message: {
							interactiveMessage: {
								body: { text: pm.body || '' },
								footer: { text: pm.footer || '' },
								header: {
									title: pm.title || '',
									hasMediaAttachment: true,
									productMessage: m.productMessage
								},
								nativeFlowMessage: { buttons: pm.buttons || [] }
							}
						}
					}
				} as any
			}
		} else {
			// passthrough proto-style
			m.productMessage = pm
		}
	} else if (hasNonNullishProperty(message, 'groupStatusMessage')) {
		const storyData: any = (message as any).groupStatusMessage
		let waMsgContent: any
		if (storyData.message) {
			waMsgContent = storyData
		} else {
			waMsgContent = await generateWAMessageContent(storyData, options)
		}
		m.groupStatusMessageV2 = {
			message: waMsgContent.message || waMsgContent
		} as any
	} else if (hasNonNullishProperty(message as any, 'carouselMessage')) {
		const cm: any = (message as any).carouselMessage
		const cards = Array.isArray(cm) ? cm : (cm.cards || [])
		m.interactiveMessage = {
			body: { text: cm.body?.text || cm.text || '' },
			footer: { text: cm.footer?.text || '' },
			carouselMessage: { cards, messageVersion: cm.messageVersion || 1 }
		} as any
	} else if (hasNonNullishProperty(message as any, 'albumMessage') && Array.isArray((message as any).albumMessage)) {
		// album parent metadata; actual children sent by sendMessage orchestration
		const items: any[] = (message as any).albumMessage
		m.albumMessage = {
			expectedImageCount: items.filter((a: any) => 'image' in a).length,
			expectedVideoCount: items.filter((a: any) => 'video' in a).length
		} as any
	} else if (hasNonNullishProperty(message, 'text')) {
		const extContent = { text: message.text } as WATextMessage

		let urlInfo = message.linkPreview
		if (typeof urlInfo === 'undefined') {
			urlInfo = await generateLinkPreviewIfRequired(message.text, options.getUrlInfo, options.logger)
		}

		if (urlInfo) {
			extContent.matchedText = urlInfo['matched-text']
			extContent.jpegThumbnail = urlInfo.jpegThumbnail
			extContent.description = urlInfo.description
			extContent.title = urlInfo.title
			extContent.previewType = 0

			const img = urlInfo.highQualityThumbnail
			if (img) {
				extContent.thumbnailDirectPath = img.directPath
				extContent.mediaKey = img.mediaKey
				extContent.mediaKeyTimestamp = img.mediaKeyTimestamp
				extContent.thumbnailWidth = img.width
				extContent.thumbnailHeight = img.height
				extContent.thumbnailSha256 = img.fileSha256
				extContent.thumbnailEncSha256 = img.fileEncSha256
			}
		}

		if (options.backgroundColor) {
			extContent.backgroundArgb = await assertColor(options.backgroundColor)
		}

		if (options.font) {
			extContent.font = options.font
		}

		m.extendedTextMessage = extContent
	} else if (hasNonNullishProperty(message, 'contacts')) {
		const contactLen = message.contacts.contacts.length
		if (!contactLen) {
			throw new Boom('require atleast 1 contact', { statusCode: 400 })
		}

		if (contactLen === 1) {
			m.contactMessage = WAProto.Message.ContactMessage.create(message.contacts.contacts[0])
		} else {
			m.contactsArrayMessage = WAProto.Message.ContactsArrayMessage.create(message.contacts)
		}
	} else if (hasNonNullishProperty(message, 'location')) {
		m.locationMessage = WAProto.Message.LocationMessage.create(message.location)
	} else if (hasNonNullishProperty(message, 'react')) {
		if (!message.react.senderTimestampMs) {
			message.react.senderTimestampMs = Date.now()
		}

		m.reactionMessage = WAProto.Message.ReactionMessage.create(message.react)
	} else if (hasNonNullishProperty(message, 'delete')) {
		m.protocolMessage = {
			key: message.delete,
			type: WAProto.Message.ProtocolMessage.Type.REVOKE
		}
	} else if (hasNonNullishProperty(message, 'forward')) {
		m = generateForwardMessageContent(message.forward, message.force)
	} else if (hasNonNullishProperty(message, 'disappearingMessagesInChat')) {
		const exp =
			typeof message.disappearingMessagesInChat === 'boolean'
				? message.disappearingMessagesInChat
					? WA_DEFAULT_EPHEMERAL
					: 0
				: message.disappearingMessagesInChat
		m = prepareDisappearingMessageSettingContent(exp)
	} else if (hasNonNullishProperty(message, 'groupInvite')) {
		m.groupInviteMessage = {}
		m.groupInviteMessage.inviteCode = message.groupInvite.inviteCode
		m.groupInviteMessage.inviteExpiration = message.groupInvite.inviteExpiration
		m.groupInviteMessage.caption = message.groupInvite.text

		m.groupInviteMessage.groupJid = message.groupInvite.jid
		m.groupInviteMessage.groupName = message.groupInvite.subject
		//TODO: use built-in interface and get disappearing mode info etc.
		//TODO: cache / use store!?
		if (options.getProfilePicUrl) {
			const pfpUrl = await options.getProfilePicUrl(message.groupInvite.jid, 'preview')
			if (pfpUrl) {
				const resp = await fetch(pfpUrl, { method: 'GET', dispatcher: options?.options?.dispatcher })
				if (resp.ok) {
					const buf = Buffer.from(await resp.arrayBuffer())
					m.groupInviteMessage.jpegThumbnail = buf
				}
			}
		}
	} else if (hasNonNullishProperty(message, 'pin')) {
		m.pinInChatMessage = {}
		m.messageContextInfo = {}

		m.pinInChatMessage.key = message.pin
		m.pinInChatMessage.type = message.type
		m.pinInChatMessage.senderTimestampMs = Date.now()

		m.messageContextInfo.messageAddOnDurationInSecs = message.type === 1 ? message.time || 86400 : 0
	} else if (hasNonNullishProperty(message, 'buttonReply')) {
		switch (message.type) {
			case 'template':
				m.templateButtonReplyMessage = {
					selectedDisplayText: message.buttonReply.displayText,
					selectedId: message.buttonReply.id,
					selectedIndex: message.buttonReply.index
				}
				break
			case 'plain':
				m.buttonsResponseMessage = {
					selectedButtonId: message.buttonReply.id,
					selectedDisplayText: message.buttonReply.displayText,
					type: proto.Message.ButtonsResponseMessage.Type.DISPLAY_TEXT
				}
				break
		}
	} else if (hasOptionalProperty(message, 'ptv') && message.ptv) {
		const { videoMessage } = await prepareWAMessageMedia({ video: message.video }, options)
		m.ptvMessage = videoMessage
	} else if (hasNonNullishProperty(message, 'product')) {
		m.productMessage = (await prepareProductMessage(message as any, options)) as any
	} else if (hasNonNullishProperty(message, 'listReply')) {
		const lr: any = (message as any).listReply
		m.listResponseMessage = {
			title: lr?.title,
			description: lr?.description,
			listType: proto.Message.ListResponseMessage.ListType.SINGLE_SELECT,
			singleSelectReply: { selectedRowId: lr?.id || lr?.singleSelectReply?.selectedRowId },
			...lr
		} as any
	} else if (hasNonNullishProperty(message, 'event')) {
		m.eventMessage = {}
		const startTime = Math.floor(message.event.startDate.getTime() / 1000)

		if (message.event.call && options.getCallLink) {
			const token = await options.getCallLink(message.event.call, { startTime })
			m.eventMessage.joinLink = (message.event.call === 'audio' ? CALL_AUDIO_PREFIX : CALL_VIDEO_PREFIX) + token
		}

		m.messageContextInfo = {
			// encKey
			messageSecret: message.event.messageSecret || randomBytes(32)
		}

		m.eventMessage.name = message.event.name
		m.eventMessage.description = message.event.description
		m.eventMessage.startTime = startTime
		m.eventMessage.endTime = message.event.endDate ? message.event.endDate.getTime() / 1000 : undefined
		m.eventMessage.isCanceled = message.event.isCancelled ?? false
		m.eventMessage.extraGuestsAllowed = message.event.extraGuestsAllowed
		m.eventMessage.isScheduleCall = message.event.isScheduleCall ?? false
		m.eventMessage.location = message.event.location
	} else if (hasNonNullishProperty(message, 'poll')) {
		const poll: any = (message as any).poll
		poll.selectableCount ||= 0
		poll.toAnnouncementGroup ||= false
		if (!Array.isArray(poll.values)) {
			throw new Boom('Invalid poll values', { statusCode: 400 })
		}
		if (poll.selectableCount < 0 || poll.selectableCount > poll.values.length) {
			throw new Boom(`poll.selectableCount in poll should be >= 0 and <= ${poll.values.length}`, { statusCode: 400 })
		}
		m.messageContextInfo = { messageSecret: poll.messageSecret || randomBytes(32) }
		const pollCreationMessage: any = {
			name: poll.name,
			selectableOptionsCount: poll.selectableCount,
			options: poll.values.map((optionName: string) => ({ optionName })),
			...(poll.endDate ? { endTime: poll.endDate.getTime ? poll.endDate.getTime() : poll.endDate } : {}),
			...(poll.hideVoter !== undefined ? { hideParticipantName: poll.hideVoter } : {}),
			...(poll.canAddOption !== undefined ? { allowAddOption: poll.canAddOption } : {})
		}
		if (poll.toAnnouncementGroup) {
			m.pollCreationMessageV2 = pollCreationMessage
		} else {
			if (poll.pollType === 1) {
				if (!poll.correctAnswer) throw new Boom('No "correctAnswer" provided for quiz', { statusCode: 400 })
				;(m as any).pollCreationMessageV5 = {
					...pollCreationMessage,
					correctAnswer: { optionName: poll.correctAnswer.toString() },
					pollType: 1,
					selectableOptionsCount: 1
				}
			} else if (poll.selectableCount === 1) {
				m.pollCreationMessageV3 = pollCreationMessage
			} else {
				m.pollCreationMessage = pollCreationMessage
			}
		}
	} else if (hasNonNullishProperty(message, 'album')) {
		m.albumMessage = {
			expectedImageCount: message.album.expectedImageCount,
			expectedVideoCount: message.album.expectedVideoCount
		}
	} else if (hasNonNullishProperty(message, 'stickerPackMessage')) {
		const pack = message.stickerPackMessage
		const stickers = await Promise.all(
			pack.stickers.map(async item => {
				const sticker = new Sticker(item.sticker, {
					pack: pack.name,
					author: pack.author ?? pack.publisher,
					id: pack.stickerPackId
				})
				const buffer = await sticker.build()
				return {
					fileName: item.accessibilityLabel ?? 'sticker.webp',
					isAnimated: item.isAnimated ?? false,
					emojis: item.emojis ?? [],
					accessibilityLabel: item.accessibilityLabel,
					mimetype: 'image/webp',
					fileLength: buffer.length
				}
			})
		)
		m.stickerPackMessage = WAProto.Message.StickerPackMessage.create({
			stickerPackId: pack.stickerPackId,
			name: pack.name,
			publisher: pack.publisher ?? pack.author,
			packDescription: pack.packDescription,
			caption: pack.caption,
			stickers
		})
	} else if (hasNonNullishProperty(message as any, 'pollResult')) {
		const pr: any = (message as any).pollResult
		const pollResultSnapshotMessage: any = {
			name: pr.name,
			pollVotes: (pr.votes || []).map((vote: any) => ({ optionName: vote.name, optionVoteCount: typeof vote.voteCount === 'number' ? vote.voteCount : parseInt(vote.voteCount) }))
		}
		if (pr.pollType === 1) {
			pollResultSnapshotMessage.pollType = (proto.Message as any).PollType?.QUIZ
			;(m as any).pollResultSnapshotMessageV3 = pollResultSnapshotMessage
		} else {
			pollResultSnapshotMessage.pollType = (proto.Message as any).PollType?.POLL
			;(m as any).pollResultSnapshotMessage = pollResultSnapshotMessage
		}
	} else if (hasNonNullishProperty(message as any, 'pollUpdate')) {
		const pu: any = (message as any).pollUpdate
		if (!pu?.key) throw new Boom('Message key is required', { statusCode: 400 })
		if (!pu?.vote) throw new Boom('Encrypted vote payload is required', { statusCode: 400 })
		;(m as any).pollUpdateMessage = { metadata: pu.metadata, pollCreationMessageKey: pu.key, senderTimestampMs: Date.now(), vote: pu.vote }
	} else if (hasNonNullishProperty(message as any, 'sendPayment')) {
		const payment: any = (message as any).sendPayment
		;(m as any).sendPaymentMessage = proto.Message.SendPaymentMessage.fromObject({ requestMessageKey: payment.requestMessageKey, noteMessage: payment.noteMessage, background: payment.background, transactionData: payment.transactionData })
	} else if (hasNonNullishProperty(message as any, 'declinePayment')) {
		const dp: any = (message as any).declinePayment
		;(m as any).declinePaymentRequestMessage = proto.Message.DeclinePaymentRequestMessage.fromObject({ key: dp.key || dp })
	} else if (hasNonNullishProperty(message as any, 'cancelPayment')) {
		const cp: any = (message as any).cancelPayment
		;(m as any).cancelPaymentRequestMessage = proto.Message.CancelPaymentRequestMessage.fromObject({ key: cp.key || cp })
	} else if (hasNonNullishProperty(message as any, 'paymentInviteServiceType')) {
		;(m as any).paymentInviteMessage = { expiryTimestamp: Date.now(), serviceType: (message as any).paymentInviteServiceType }
	} else if (hasNonNullishProperty(message as any, 'orderText')) {
		const om: any = message as any
		if (!Buffer.isBuffer(om.thumbnail)) throw new Boom('Must provide thumbnail buffer in order message', { statusCode: 400 })
		;(m as any).orderMessage = { itemCount: 1, messageVersion: 1, orderTitle: om.orderTitle || 'Order', status: proto.Message.OrderMessage.OrderStatus.INQUIRY, surface: proto.Message.OrderMessage.OrderSurface.CATALOG, token: generateMessageIDV2(), totalAmount1000: om.totalAmount1000 ?? 1000, totalCurrencyCode: om.totalCurrencyCode || 'IDR', ...om, message: om.orderText }
		delete (m as any).orderMessage.orderText
	} else if (hasNonNullishProperty(message as any, 'requestPaymentFrom')) {
		const rpm: any = { ...(message as any) }
		const requestPaymentMessage: any = { amount: rpm.amount || { currencyCode: rpm.currencyCodeIso4217 || 'IDR', offset: 1000, value: rpm.amount1000 ?? 1000 }, amount1000: rpm.amount1000 ?? 1000, currencyCodeIso4217: rpm.currencyCodeIso4217 || 'IDR', expiryTimestamp: rpm.expiryTimestamp || Date.now(), noteMessage: { ...(m as any) }, requestFrom: rpm.requestPaymentFrom, ...rpm }
		delete requestPaymentMessage.requestPaymentFrom
		m = { requestPaymentMessage } as any
	} else if (hasNonNullishProperty(message as any, 'eventInvite') || hasNonNullishProperty(message as any, 'eventInviteMessage')) {
		const invite: any = (message as any).eventInvite || (message as any).eventInviteMessage
		if (!invite?.eventId && !invite?.id) throw new Boom('eventInvite requires an eventId', { statusCode: 400 })
		const startTime = invite.startDate instanceof Date ? Math.floor(invite.startDate.getTime() / 1000) : (invite.startTime != null ? Number(invite.startTime) : undefined)
		const endTime = invite.endDate instanceof Date ? Math.floor(invite.endDate.getTime() / 1000) : (invite.endTime != null ? Number(invite.endTime) : undefined)
		;(m as any).eventInviteMessage = proto.Message.EventInviteMessage.fromObject({ eventId: invite.eventId || invite.id, eventTitle: invite.title || invite.eventTitle || '', caption: invite.text || invite.caption || '', startTime, endTime, isCanceled: invite.isCancelled ?? invite.isCanceled ?? false, jpegThumbnail: invite.thumbnail || invite.jpegThumbnail, callLink: invite.callLink, coverImageHandle: invite.coverImageHandle, locationName: invite.locationName, lastUpdatedTsUsec: invite.lastUpdatedTsUsec, status: invite.status, contextInfo: invite.contextInfo })
	} else if (hasNonNullishProperty(message as any, 'requestLocation')) {
		;(m as any).requestLocationMessage = proto.Message.RequestLocationMessage.fromObject({})
	} else if (hasNonNullishProperty(message as any, 'requestLocationUpdate')) {
		const request: any = (message as any).requestLocationUpdate || {}
		const updateType: any = (proto.Message as any).RequestLocationUpdateMessage?.UpdateType
		;(m as any).requestLocationUpdateMessage = proto.Message.RequestLocationUpdateMessage.fromObject({ key: request.key, updateType: request.cancel ? updateType?.CANCEL : (request.updateType ?? updateType?.UNKNOWN), senderTimestampMs: request.senderTimestampMs ?? Date.now() })
	} else if (hasNonNullishProperty(message as any, 'chatTheme')) {
		const theme: any = (message as any).chatTheme || {}
		const themeSetting: any = {}
		if (theme.colorSchemeId || theme.chatThemeId) {
			const colorSchemeId = theme.colorSchemeId || (String(theme.chatThemeId).includes('@') ? theme.chatThemeId : `${theme.chatThemeId}@Tonal`)
			themeSetting.colorSchemeId = String(colorSchemeId)
		}
		if (theme.solidColor) {
			const solidColor: any = typeof theme.solidColor === 'object' ? theme.solidColor : {}
			const hexToArgb = (value: any, fallback?: number) => { if (typeof value === 'number') return value >>> 0; if (typeof value !== 'string') return fallback; const hex = value.replace('#', ''); if (hex.length === 6) return (0xff000000 | parseInt(hex, 16)) >>> 0; if (hex.length === 8) return parseInt(hex, 16) >>> 0; return fallback }
			const solid: any = { backgroundLightArgb: hexToArgb(solidColor.colorLight || solidColor.color, 0xffffffff), backgroundDarkArgb: hexToArgb(solidColor.colorDark || solidColor.color, 0xff000000), isDoodleEnabled: solidColor.isDoodleEnabled ?? false }
			if (solidColor.doodleColorLight != null) solid.doodleLightArgb = hexToArgb(solidColor.doodleColorLight)
			if (solidColor.doodleColorDark != null) solid.doodleDarkArgb = hexToArgb(solidColor.doodleColorDark)
			themeSetting.solidColor = proto.Message.ChatSolidColorWallpaper.fromObject(solid)
		}
		if (theme.animatedWallpaper) {
			const wallpaper: any = theme.animatedWallpaper
			themeSetting.animatedWallpaper = proto.Message.ChatAnimatedWallpaper.fromObject({ animatedWallpaperId: wallpaper.id || wallpaper.animatedWallpaperId, dimLevel: wallpaper.dimLevel ?? (wallpaper.opacity != null ? wallpaper.opacity / 100 : 0) })
		}
		if (Object.keys(themeSetting).length) m.protocolMessage = { type: proto.Message.ProtocolMessage.Type.CHAT_THEME_SETTING, chatThemeSetting: proto.Message.ChatThemeSetting.fromObject(themeSetting) } as any
	} else if (hasNonNullishProperty(message as any, 'newsletterFollowerInvite') || hasNonNullishProperty(message as any, 'newsletterFollowerInviteMessage') || hasNonNullishProperty(message as any, 'newsletterFollowerInviteMessageV2')) {
		const isV2 = hasNonNullishProperty(message as any, 'newsletterFollowerInviteMessageV2')
		const invite: any = isV2 ? (message as any).newsletterFollowerInviteMessageV2 : ((message as any).newsletterFollowerInvite ?? (message as any).newsletterFollowerInviteMessage)
		const field = isV2 ? 'newsletterFollowerInviteMessageV2' : 'newsletterFollowerInviteMessage'
		;(m as any)[field] = (proto.Message as any).NewsletterFollowerInviteMessage.fromObject(invite)
	} else if (hasNonNullishProperty(message as any, 'cards')) {
		// marker: handled by convenience builder below to avoid invalid media fallthrough
		m = {}
	} else if (hasNonNullishProperty(message, 'sharePhoneNumber')) {
		m.protocolMessage = {
			type: proto.Message.ProtocolMessage.Type.SHARE_PHONE_NUMBER
		}
	} else if (hasNonNullishProperty(message, 'requestPhoneNumber')) {
		m.requestPhoneNumberMessage = {}
	} else if (hasNonNullishProperty(message, 'limitSharing')) {
		m.protocolMessage = {
			type: proto.Message.ProtocolMessage.Type.LIMIT_SHARING,
			limitSharing: {
				sharingLimited: message.limitSharing === true,
				trigger: 1,
				limitSharingSettingTimestamp: Date.now(),
				initiatedByMe: true
			}
		}
	} else {
		if (
			hasNonNullishProperty(message, 'sticker') &&
			(typeof message.sticker === 'string' || Buffer.isBuffer(message.sticker))
		) {
			const sticker = new Sticker(message.sticker, {
				author: message.author ?? message.publisher,
				pack: message.publisher
			})
			m = await prepareWAMessageMedia({ ...message, sticker: await sticker.build() }, options)
		} else {
			m = await prepareWAMessageMedia(message, options)
		}
	}


	// Convenience builders (ported from plogme): buttons/sections/templateButtons/nativeFlow/cards
	const msgAny: any = message as any
	if (msgAny?.buttons) {
		const buttonsMessage: any = {
			buttons: (msgAny.buttons as any[]).map((b: any) => {
				const buttonText = b.text || b.buttonText
				if (b?.sections != null) {
					return { nativeFlowInfo: { name: 'single_select', paramsJson: JSON.stringify({ title: buttonText, sections: b.sections }) }, type: ((proto.Message.ButtonsMessage as any).ButtonsType as any)?.NATIVE_FLOW ?? 2 }
				} else if (b?.name != null) {
					return { nativeFlowInfo: { name: b.name, paramsJson: b.paramsJson }, type: ((proto.Message.ButtonsMessage as any).ButtonsType as any)?.NATIVE_FLOW ?? 2 }
				}
				return { buttonId: b.id || b.buttonId, buttonText: typeof buttonText === 'string' ? { displayText: buttonText } : buttonText, type: (b.type ?? (((proto.Message.ButtonsMessage as any).ButtonsType as any)?.RESPONSE ?? 1)) }
			})
		}
		if (msgAny?.text != null) {
			buttonsMessage.contentText = msgAny.text
			buttonsMessage.headerType = ((proto.Message.ButtonsMessage as any).HeaderType as any)?.EMPTY ?? 2
		} else {
			if (msgAny?.caption != null) buttonsMessage.contentText = msgAny.caption
			const type = Object.keys(m)[0]?.replace('Message', '').toUpperCase()
			if (type) buttonsMessage.headerType = ((proto.Message.ButtonsMessage as any).HeaderType as any)?.[type] ?? 0
			Object.assign(buttonsMessage, m)
		}
		if (msgAny?.footer != null) buttonsMessage.footerText = msgAny.footer
		m = { buttonsMessage } as any
	} else if (msgAny?.sections) {
		m = { listMessage: { sections: msgAny.sections, buttonText: msgAny.buttonText, title: msgAny.title, footerText: msgAny.footer, description: msgAny.text, listType: ((proto.Message.ListMessage as any).ListType as any)?.SINGLE_SELECT ?? 0 } } as any
	} else if (msgAny?.templateButtons) {
		const hydratedTemplate: any = {
			hydratedButtons: (msgAny.templateButtons as any[]).map((b: any, i: number) => {
				const buttonText = b.text || b.buttonText
				if (b?.id != null) return { index: i, quickReplyButton: { displayText: buttonText || 'Click', id: b.id } }
				if (b?.url != null) return { index: i, urlButton: { displayText: buttonText || 'Visit', url: b.url } }
				if (b?.call != null) return { index: i, callButton: { displayText: buttonText || 'Call', phoneNumber: b.call } }
				b.index = b.index || i
				return b
			})
		}
		if (msgAny?.text != null) {
			hydratedTemplate.hydratedContentText = msgAny.text
		} else {
			if (msgAny?.caption != null) {
				hydratedTemplate.hydratedTitleText = msgAny.title
				hydratedTemplate.hydratedContentText = msgAny.caption
			}
			Object.assign(hydratedTemplate, m)
		}
		if (msgAny?.footer != null) hydratedTemplate.hydratedFooterText = msgAny.footer
		hydratedTemplate.templateId = msgAny.id || 'template-' + Date.now()
		m = { templateMessage: { hydratedFourRowTemplate: hydratedTemplate, hydratedTemplate } } as any
	} else if (msgAny?.nativeFlow) {
		const interactiveMessage: any = { nativeFlowMessage: prepareNativeFlowButtons(msgAny) }
		if (msgAny?.bizJid != null) interactiveMessage.collectionMessage = { bizJid: msgAny.bizJid, id: msgAny.id, messageVersion: 1 }
		else if (msgAny?.shopSurface != null) interactiveMessage.shopStorefrontMessage = { surface: msgAny.shopSurface, id: msgAny.id, messageVersion: 1 }
		if (msgAny?.text != null) {
			interactiveMessage.body = { text: msgAny.text }
		} else {
			if (msgAny?.caption != null) {
				const isValidHeader = hasValidInteractiveHeader(m)
				if (!isValidHeader) throw new Boom('Invalid media type for interactive message header', { statusCode: 400 })
				interactiveMessage.header = { title: msgAny.title || '', subtitle: msgAny.subtitle || '', hasMediaAttachment: isValidHeader }
				interactiveMessage.body = { text: msgAny.caption }
			}
			if (msgAny?.thumbnail) interactiveMessage.jpegThumbnail = msgAny.thumbnail
			Object.assign(interactiveMessage.header || (interactiveMessage.header = {}), m)
		}
		if (msgAny?.footer != null) interactiveMessage.footer = { text: msgAny.footer }
		m = { interactiveMessage } as any
	} else if (msgAny?.cards) {
		const carouselCardType = typeof msgAny.carouselCardType === 'string'
			? (({ horizontal: ((proto.Message.InteractiveMessage as any).CarouselMessage?.CarouselCardType as any)?.HSCROLL_CARDS ?? 1, hscroll: ((proto.Message.InteractiveMessage as any).CarouselMessage?.CarouselCardType as any)?.HSCROLL_CARDS ?? 1, album: ((proto.Message.InteractiveMessage as any).CarouselMessage?.CarouselCardType as any)?.ALBUM_IMAGE ?? 2 } as any)[msgAny.carouselCardType.toLowerCase()] ?? ((proto.Message.InteractiveMessage as any).CarouselMessage?.CarouselCardType as any)?.HSCROLL_CARDS ?? 1)
			: (msgAny.carouselCardType ?? ((proto.Message.InteractiveMessage as any).CarouselMessage?.CarouselCardType as any)?.HSCROLL_CARDS ?? 1)
		const interactiveMessage: any = {
			carouselMessage: {
				cards: await Promise.all(msgAny.cards.map(async (card: any) => {
					let carouselHeader: any = {}
					if (card?.product != null) {
						carouselHeader.productMessage = await prepareProductMessage(card, options)
					} else {
						carouselHeader = await prepareWAMessageMedia(card as any, options).catch(() => ({}))
					}
					const isValidHeader = hasValidCarouselHeader(carouselHeader)
					if (!isValidHeader) throw new Boom('Invalid media type for carousel card', { statusCode: 400 })
					const carouselCard: any = {
						nativeFlowMessage: prepareNativeFlowButtons({ ...card, nativeFlow: card.nativeFlow || card.buttons || [] }),
						header: { title: card.title || '', subtitle: card.subtitle || '', hasMediaAttachment: isValidHeader }
					}
					const cardBodyText = card.text ?? card.body?.text ?? card.caption
					if (cardBodyText != null) carouselCard.body = { text: cardBodyText }
					if (card?.thumbnail) carouselCard.jpegThumbnail = card.thumbnail
					Object.assign(carouselCard.header, carouselHeader)
					if (card?.footer != null) carouselCard.footer = { text: card.footer }
					return carouselCard
				})),
				carouselCardType,
				messageVersion: 1
			}
		}
		if ((msgAny?.text != null)) interactiveMessage.body = { text: msgAny.text }
		if (msgAny?.footer != null) interactiveMessage.footer = { text: msgAny.footer }
		m = { interactiveMessage } as any
	}
	if (hasOptionalProperty(message, 'viewOnce') && !!message.viewOnce) {
		m = { viewOnceMessage: { message: m } }
	}

	if (
		(hasOptionalProperty(message, 'mentions') && message.mentions?.length) ||
		(hasOptionalProperty(message, 'mentionAll') && message.mentionAll)
	) {
		const messageType = Object.keys(m)[0]! as Extract<keyof proto.IMessage, MessageWithContextInfo>
		const key = m[messageType]
		if (key && 'contextInfo' in key) {
			key.contextInfo = key.contextInfo || {}
			if (message.mentions?.length) {
				key.contextInfo.mentionedJid = message.mentions
			}

			if (message.mentionAll) {
				key.contextInfo.nonJidMentions = 1
			}
		} else if (key!) {
			key.contextInfo = {
				mentionedJid: message.mentions,
				nonJidMentions: message.mentionAll ? 1 : 0
			}
		}
	}

	if (hasOptionalProperty(message, 'edit')) {
		m = {
			protocolMessage: {
				key: message.edit,
				editedMessage: m,
				timestampMs: Date.now(),
				type: WAProto.Message.ProtocolMessage.Type.MESSAGE_EDIT
			}
		}
	}

	if (hasOptionalProperty(message, 'contextInfo') && !!message.contextInfo) {
		const messageType = Object.keys(m)[0]! as Extract<keyof proto.IMessage, MessageWithContextInfo>
		const key = m[messageType]
		if ('contextInfo' in key! && !!key.contextInfo) {
			key.contextInfo = { ...key.contextInfo, ...message.contextInfo }
		} else if (key!) {
			key.contextInfo = message.contextInfo
		}
	}

	if (hasOptionalProperty(message, 'albumParentKey') && !!message.albumParentKey) {
		m.messageContextInfo = {
			...m.messageContextInfo,
			messageAssociation: {
				associationType: WAProto.MessageAssociation.AssociationType.MEDIA_ALBUM,
				parentMessageKey: message.albumParentKey
			}
		}
	}

	if (shouldIncludeReportingToken(m)) {
		m.messageContextInfo = m.messageContextInfo || {}
		if (!m.messageContextInfo.messageSecret) {
			m.messageContextInfo.messageSecret = randomBytes(32)
		}
	}

	return WAProto.Message.create(m)
}

export const generateWAMessageFromContent = (
	jid: string,
	message: WAMessageContent,
	options: MessageGenerationOptionsFromContent
) => {
	// set timestamp to now
	// if not specified
	if (!options.timestamp) {
		options.timestamp = new Date()
	}

	const innerMessage = normalizeMessageContent(message)!
	const key = getContentType(innerMessage)! as Exclude<keyof proto.IMessage, 'conversation'>
	const timestamp = unixTimestampSeconds(options.timestamp)
	const { quoted, userJid } = options

	if (quoted && !isJidNewsletter(jid)) {
		const participant = quoted.key.fromMe
			? userJid // TODO: Add support for LIDs
			: quoted.participant || quoted.key.participant || quoted.key.remoteJid

		let quotedMsg = normalizeMessageContent(quoted.message)!
		const msgType = getContentType(quotedMsg)!
		// strip any redundant properties
		quotedMsg = proto.Message.create({ [msgType]: quotedMsg[msgType] })

		const quotedContent = quotedMsg[msgType]
		if (typeof quotedContent === 'object' && quotedContent && 'contextInfo' in quotedContent) {
			delete quotedContent.contextInfo
		}

		const contextInfo: proto.IContextInfo =
			('contextInfo' in innerMessage[key]! && innerMessage[key]?.contextInfo) || {}
		contextInfo.participant = jidNormalizedUser(participant!)
		contextInfo.stanzaId = quoted.key.id
		contextInfo.quotedMessage = quotedMsg

		// if a participant is quoted, then it must be a group
		// hence, remoteJid of group must also be entered
		if (jid !== quoted.key.remoteJid) {
			contextInfo.remoteJid = quoted.key.remoteJid
		}

		if (contextInfo && innerMessage[key]) {
			/* @ts-ignore */
			innerMessage[key].contextInfo = contextInfo
		}
	}

	if (
		// if we want to send a disappearing message
		!!options?.ephemeralExpiration &&
		// and it's not a protocol message -- delete, toggle disappear message
		key !== 'protocolMessage' &&
		// already not converted to disappearing message
		key !== 'ephemeralMessage' &&
		// newsletters don't support ephemeral messages
		!isJidNewsletter(jid)
	) {
		/* @ts-ignore */
		innerMessage[key].contextInfo = {
			...((innerMessage[key] as any).contextInfo || {}),
			expiration: options.ephemeralExpiration || WA_DEFAULT_EPHEMERAL
			//ephemeralSettingTimestamp: options.ephemeralOptions.eph_setting_ts?.toString()
		}
	}

	message = WAProto.Message.create(message)

	const messageJSON = {
		key: {
			remoteJid: jid,
			fromMe: true,
			id: options?.messageId || generateMessageIDV2()
		},
		message: message,
		messageTimestamp: timestamp,
		messageStubParameters: [],
		participant: isJidGroup(jid) || isJidStatusBroadcast(jid) ? userJid : undefined, // TODO: Add support for LIDs
		status: WAMessageStatus.PENDING
	}
	return WAProto.WebMessageInfo.fromObject(messageJSON) as WAMessage
}

export const generateWAMessage = async (jid: string, content: AnyMessageContent, options: MessageGenerationOptions) => {
	// ensure msg ID is with every log
	options.logger = options?.logger?.child({ msgId: options.messageId })
	// Pass jid in the options to generateWAMessageContent
	return generateWAMessageFromContent(jid, await generateWAMessageContent(content, { ...options, jid }), options)
}

/** Get the key to access the true type of content */
export const getContentType = (content: proto.IMessage | undefined) => {
	if (content) {
		const keys = Object.keys(content)
		const key = keys.find(k => (k === 'conversation' || k.includes('Message')) && k !== 'senderKeyDistributionMessage')
		return key as keyof typeof content
	}
}

/**
 * Normalizes ephemeral, view once messages to regular message content
 * Eg. image messages in ephemeral messages, in view once messages etc.
 * @param content
 * @returns
 */
export const normalizeMessageContent = (content: WAMessageContent | null | undefined): WAMessageContent | undefined => {
	if (!content) {
		return undefined
	}

	// set max iterations to prevent an infinite loop
	for (let i = 0; i < 5; i++) {
		const inner = getFutureProofMessage(content)
		if (!inner) {
			break
		}

		content = inner.message
	}

	return content!

	function getFutureProofMessage(message: typeof content) {
		return (
			message?.ephemeralMessage ||
			message?.viewOnceMessage ||
			message?.documentWithCaptionMessage ||
			message?.viewOnceMessageV2 ||
			message?.viewOnceMessageV2Extension ||
			message?.editedMessage ||
			message?.associatedChildMessage ||
			message?.groupStatusMessage ||
			message?.groupStatusMessageV2
		)
	}
}

/**
 * Extract the true message content from a message
 * Eg. extracts the inner message from a disappearing message/view once message
 */
export const extractMessageContent = (content: WAMessageContent | undefined | null): WAMessageContent | undefined => {
	const extractFromTemplateMessage = (
		msg: proto.Message.TemplateMessage.IHydratedFourRowTemplate | proto.Message.IButtonsMessage
	) => {
		if (msg.imageMessage) {
			return { imageMessage: msg.imageMessage }
		} else if (msg.documentMessage) {
			return { documentMessage: msg.documentMessage }
		} else if (msg.videoMessage) {
			return { videoMessage: msg.videoMessage }
		} else if (msg.locationMessage) {
			return { locationMessage: msg.locationMessage }
		} else {
			return {
				conversation:
					'contentText' in msg ? msg.contentText : 'hydratedContentText' in msg ? msg.hydratedContentText : ''
			}
		}
	}

	content = normalizeMessageContent(content)

	if (content?.buttonsMessage) {
		return extractFromTemplateMessage(content.buttonsMessage)
	}

	if (content?.templateMessage?.hydratedFourRowTemplate) {
		return extractFromTemplateMessage(content?.templateMessage?.hydratedFourRowTemplate)
	}

	if (content?.templateMessage?.hydratedTemplate) {
		return extractFromTemplateMessage(content?.templateMessage?.hydratedTemplate)
	}

	if (content?.templateMessage?.fourRowTemplate) {
		return extractFromTemplateMessage(content?.templateMessage?.fourRowTemplate)
	}

	return content
}

/**
 * Returns the device predicted by message ID
 */
export const getDevice = (id: string) =>
	/^3A.{18}$/.test(id)
		? 'ios'
		: /^3E.{20}$/.test(id)
			? 'web'
			: /^(.{21}|.{32})$/.test(id)
				? 'android'
				: /^(3F|.{18}$)/.test(id)
					? 'desktop'
					: 'unknown'

/** Upserts a receipt in the message */
export const updateMessageWithReceipt = (msg: Pick<WAMessage, 'userReceipt'>, receipt: MessageUserReceipt) => {
	msg.userReceipt = msg.userReceipt || []
	const recp = msg.userReceipt.find(m => m.userJid === receipt.userJid)
	if (recp) {
		Object.assign(recp, receipt)
	} else {
		msg.userReceipt.push(receipt)
	}
}

/** Update the message with a new reaction */
export const updateMessageWithReaction = (msg: Pick<WAMessage, 'reactions'>, reaction: proto.IReaction) => {
	const authorID = getKeyAuthor(reaction.key)

	const reactions = (msg.reactions || []).filter(r => getKeyAuthor(r.key) !== authorID)
	reaction.text = reaction.text || ''
	reactions.push(reaction)
	msg.reactions = reactions
}

/** Update the message with a new poll update */
export const updateMessageWithPollUpdate = (msg: Pick<WAMessage, 'pollUpdates'>, update: proto.IPollUpdate) => {
	const authorID = getKeyAuthor(update.pollUpdateMessageKey)

	const reactions = (msg.pollUpdates || []).filter(r => getKeyAuthor(r.pollUpdateMessageKey) !== authorID)
	if (update.vote?.selectedOptions?.length) {
		reactions.push(update)
	}

	msg.pollUpdates = reactions
}

/** Update the message with a new event response */
export const updateMessageWithEventResponse = (
	msg: Pick<WAMessage, 'eventResponses'>,
	update: proto.IEventResponse
) => {
	const authorID = getKeyAuthor(update.eventResponseMessageKey)

	const responses = (msg.eventResponses || []).filter(r => getKeyAuthor(r.eventResponseMessageKey) !== authorID)
	responses.push(update)

	msg.eventResponses = responses
}

type VoteAggregation = {
	name: string
	voters: string[]
}

/**
 * Aggregates all poll updates in a poll.
 * @param msg the poll creation message
 * @param meId your jid
 * @returns A list of options & their voters
 */
export function getAggregateVotesInPollMessage(
	{ message, pollUpdates }: Pick<WAMessage, 'pollUpdates' | 'message'>,
	meId?: string
) {
	const opts =
		message?.pollCreationMessage?.options ||
		message?.pollCreationMessageV2?.options ||
		message?.pollCreationMessageV3?.options ||
		[]
	const voteHashMap = opts.reduce(
		(acc, opt) => {
			const hash = sha256(Buffer.from(opt.optionName || '')).toString()
			acc[hash] = {
				name: opt.optionName || '',
				voters: []
			}
			return acc
		},
		{} as { [_: string]: VoteAggregation }
	)

	for (const update of pollUpdates || []) {
		const { vote } = update
		if (!vote) {
			continue
		}

		for (const option of vote.selectedOptions || []) {
			const hash = option.toString()
			let data = voteHashMap[hash]
			if (!data) {
				voteHashMap[hash] = {
					name: 'Unknown',
					voters: []
				}
				data = voteHashMap[hash]
			}

			voteHashMap[hash]!.voters.push(getKeyAuthor(update.pollUpdateMessageKey, meId))
		}
	}

	return Object.values(voteHashMap)
}

type ResponseAggregation = {
	response: string
	responders: string[]
}

/**
 * Aggregates all event responses in an event message.
 * @param msg the event creation message
 * @param meId your jid
 * @returns A list of response types & their responders
 */
export function getAggregateResponsesInEventMessage(
	{ eventResponses }: Pick<WAMessage, 'eventResponses'>,
	meId?: string
) {
	const responseTypes = ['GOING', 'NOT_GOING', 'MAYBE']
	const responseMap: { [_: string]: ResponseAggregation } = {}

	for (const type of responseTypes) {
		responseMap[type] = {
			response: type,
			responders: []
		}
	}

	for (const update of eventResponses || []) {
		const responseType = (update as any).eventResponse || 'UNKNOWN'
		if (responseType !== 'UNKNOWN' && responseMap[responseType]) {
			responseMap[responseType].responders.push(getKeyAuthor(update.eventResponseMessageKey, meId))
		}
	}

	return Object.values(responseMap)
}

/** Given a list of message keys, aggregates them by chat & sender. Useful for sending read receipts in bulk */
export const aggregateMessageKeysNotFromMe = (keys: WAMessageKey[]) => {
	const keyMap: { [id: string]: { jid: string; participant: string | undefined; messageIds: string[] } } = {}
	for (const { remoteJid, id, participant, fromMe } of keys) {
		if (!fromMe) {
			const uqKey = `${remoteJid}:${participant || ''}`
			if (!keyMap[uqKey]) {
				keyMap[uqKey] = {
					jid: remoteJid!,
					participant: participant!,
					messageIds: []
				}
			}

			keyMap[uqKey].messageIds.push(id!)
		}
	}

	return Object.values(keyMap)
}

type DownloadMediaMessageContext = {
	reuploadRequest: (msg: WAMessage) => Promise<WAMessage>
	logger: ILogger
}

const REUPLOAD_REQUIRED_STATUS = [410, 404]

/**
 * Downloads the given message. Throws an error if it's not a media message
 */
export const downloadMediaMessage = async <Type extends 'buffer' | 'stream'>(
	message: WAMessage,
	type: Type,
	options: MediaDownloadOptions,
	ctx?: DownloadMediaMessageContext
) => {
	const result = await downloadMsg().catch(async error => {
		if (
			ctx &&
			typeof error?.status === 'number' && // treat errors with status as HTTP failures requiring reupload
			REUPLOAD_REQUIRED_STATUS.includes(error.status as number)
		) {
			ctx.logger.info({ key: message.key }, 'sending reupload media request...')
			// request reupload
			message = await ctx.reuploadRequest(message)
			const result = await downloadMsg()
			return result
		}

		throw error
	})

	return result as Type extends 'buffer' ? Buffer : Transform

	async function downloadMsg() {
		const mContent = extractMessageContent(message.message)
		if (!mContent) {
			throw new Boom('No message present', { statusCode: 400, data: message })
		}

		const contentType = getContentType(mContent)
		let mediaType = contentType?.replace('Message', '') as MediaType
		const media = mContent[contentType!]

		if (!media || typeof media !== 'object' || (!('url' in media) && !('thumbnailDirectPath' in media))) {
			throw new Boom(`"${contentType}" message is not a media message`)
		}

		let download: DownloadableMessage
		if ('thumbnailDirectPath' in media && !('url' in media)) {
			download = {
				directPath: media.thumbnailDirectPath,
				mediaKey: media.mediaKey
			}
			mediaType = 'thumbnail-link'
		} else {
			download = media
		}

		const stream = await downloadContentFromMessage(download, mediaType, options)
		if (type === 'buffer') {
			const bufferArray: Buffer[] = []
			for await (const chunk of stream) {
				bufferArray.push(chunk)
			}

			return Buffer.concat(bufferArray)
		}

		return stream
	}
}

/** Checks whether the given message is a media message; if it is returns the inner content */
export const assertMediaContent = (content: proto.IMessage | null | undefined) => {
	content = extractMessageContent(content)
	const mediaContent =
		content?.documentMessage ||
		content?.imageMessage ||
		content?.videoMessage ||
		content?.audioMessage ||
		content?.stickerMessage
	if (!mediaContent) {
		throw new Boom('given message is not a media message', { statusCode: 400, data: content })
	}

	return mediaContent
}
