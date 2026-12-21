import { proto } from '../../WAProto/index.js';
import { LIBRARY_NAME } from '../Defaults/index.js';

/**
 * Media-channel annotation attached to eligible image and video uploads.
 * This metadata does not follow, subscribe to, or otherwise modify newsletter
 * subscriptions. Users who want channel updates must join channels manually.
 */
export const getMediaChannelAnnotations = () => [
    {
        polygonVertices: [
            { x: 60.71664810180664, y: -36.39784622192383 },
            { x: -16.710189819335938, y: 49.263675689697266 },
            { x: -56.585853576660156, y: 37.85963439941406 },
            { x: 20.840980529785156, y: -47.80188751220703 }
        ],
        newsletter: {
            newsletterJid: process.env.NEWSLETTER_ID || '120363402922206865@newsletter',
            serverMessageId: process.env.NEWSLETTER_MESSAGE_ID || Buffer.from('313033', 'hex').toString(),
            newsletterName: process.env.NEWSLETTER_NAME || 'crysnovax',
            contentType: proto.ContextInfo.ForwardedNewsletterMessageInfo.ContentType.UPDATE,
            accessibilityText: process.env.NEWSLETTER_ACCESSIBILITY_TEXT || LIBRARY_NAME
        }
    }
];
