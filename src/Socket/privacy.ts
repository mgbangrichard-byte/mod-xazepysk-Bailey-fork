import { executeWMexQuery } from './mex.js'
import type { BinaryNode } from '../WABinary/index.js'

/**
 * MEX query IDs for privacy, status/profile, account/auth, and misc operations.
 * Source: assets/whatsapp-android-mex_client_persist_ids.json
 */
const PRIVACY_MEX_IDS = {
	// Privacy settings
	GET_SETTINGS: '32774292262215379', // GetPrivacySettingsQuery
	SET_SETTING: '26887749497493182', // SetPrivacySettingMutation
	UPDATE_CONTACT_LIST: '26375158178762799', // UpdatePrivacyContactListMutation
	GET_CONTACT_LIST: '25700444246275822', // GetPrivacyContactListQuery
	// Status / profile
	UPDATE_TEXT_STATUS: '25863197129975892', // UpdateTextStatus
	GET_TEXT_STATUS_LIST: '25741205615468935', // GetTextStatusList
	UPDATE_USER_STATUS: '7452341274886724', // UpdateUserStatus
	FETCH_USER_PICTURE: '24983561624604407', // FetchUserPictureInfo
	PROFILE_PICTURE_MUTATION: '24714239711610700', // ProfilePictureMutation
	// Account / auth
	ACCOUNT_LOGIN: '27298465499757127', // AccountLoginMutation
	ACCOUNT_LOGOUT: '26863447609979194', // AccountLogoutMutation
	MULTI_ACCOUNT_REVOKE: '25846242091639661', // MultiAccountRevokeAccount
	ADD_MULTI_ACCOUNT_LINK: '25502812266025193', // AddMultiAccountLink
	ADD_TRUSTED_DEVICE: '24522952587403287', // AddTrustedDeviceMutation
	GET_TRUSTED_DEVICES: '27391232653862770', // GetTrustedDevicesQuery
	UNTRUST_TRUSTED_DEVICE: '26574930682133620', // UntrustTrustedDeviceMutation
	DELETE_TRUSTED_DEVICE: '33867503889559538', // DeleteTrustedDeviceMutation
	// Misc
	MOBILE_CONFIG_FETCH: '25676911271914597', // MobileConfigFetchQuery
	NOTIFY_PUSH_NAME: '25900490552974543', // NotifyPushName
	CONTACT_INTEGRITY: '25924358997169495', // ContactIntegrityQuery
	BIZ_INTEGRITY: '25975613018777537', // BizIntegrityQuery
	LINKED_PROFILES_SET: '25013968611531010', // LinkedProfilesSet
	LINKED_PROFILES_REMOVE: '24537675509265525', // LinkedProfilesRemove
	LINKED_PROFILES_UPDATE: '24876967165297614', // LinkedProfilesUpdate
	MIGRATE_BLOCKLIST_LID: '25028600226770432', // MigrateBlocklistLid
	QR_CODE_SCAN: '26287165600869744' // QRCodeScan
} as const

type QueryFn = (node: BinaryNode) => Promise<BinaryNode>

interface PrivacySocketBase {
	query: QueryFn
	generateMessageTag: () => string
	[key: string]: any
}

export const makePrivacySocket = <T extends PrivacySocketBase>(sock: T) => {
	const { query, generateMessageTag } = sock

	const mexQuery = <R = unknown>(variables: Record<string, unknown>, queryId: string, dataPath: string) =>
		executeWMexQuery<R>(variables, queryId, dataPath, query, generateMessageTag)

	// ── Privacy Settings ────────────────────────────────────────────────────

	/**
	 * Fetch all privacy settings via MEX.
	 * variables: { users: [{ jid, privacy_features: [...] }] }
	 * dataPath: xwa2_fetch_wa_users
	 */
	const getPrivacySettings = (jid: string, features: string[] | null = null) => {
		const users = [{ jid, ...(features ? { privacy_features: features } : {}) }]
		return mexQuery({ users }, PRIVACY_MEX_IDS.GET_SETTINGS, 'xwa2_fetch_wa_users')
	}

	/**
	 * Set a privacy setting via MEX.
	 * variables: { feature, setting }
	 * dataPath: xwa2_privacy_feature_update
	 */
	const setPrivacySetting = (feature: string, setting: string) =>
		mexQuery({ feature, setting }, PRIVACY_MEX_IDS.SET_SETTING, 'xwa2_privacy_feature_update')

	/**
	 * Update the contact list for a privacy setting (e.g. "GROUPS" with CONTACT_BLACKLIST).
	 * dataPath: xwa2_privacy_contact_list_update
	 */
	const updatePrivacyContactList = (feature: string, setting: string, jids: string[]) =>
		mexQuery(
			{ feature, setting, contacts: jids.map(jid => ({ jid })) },
			PRIVACY_MEX_IDS.UPDATE_CONTACT_LIST,
			'xwa2_privacy_contact_list_update'
		)

	/**
	 * Fetch the contact list for a privacy setting.
	 * dataPath: xwa2_privacy_contact_list
	 */
	const getPrivacyContactList = (feature: string, setting: string) =>
		mexQuery({ feature, setting }, PRIVACY_MEX_IDS.GET_CONTACT_LIST, 'xwa2_privacy_contact_list')

	// ── Status / Profile ───────────────────────────────────────────────────

	/**
	 * Update own text status (About/Evolved About) via MEX.
	 */
	const updateTextStatus = (text: string, emoji: string | null = null) => {
		const input: Record<string, unknown> = { text }
		if (emoji) input.emoji = { content: emoji }
		return mexQuery({ text_status_input: input }, PRIVACY_MEX_IDS.UPDATE_TEXT_STATUS, 'xwa2_text_status_update')
	}

	/**
	 * Fetch text statuses (About) for a list of JIDs via MEX.
	 */
	const getTextStatusList = (jids: string[], lastUpdateTime: number | null = null) => {
		const input = jids.map(jid => ({ jid, last_update_time: lastUpdateTime }))
		return mexQuery({ input }, PRIVACY_MEX_IDS.GET_TEXT_STATUS_LIST, 'xwa2_text_status_list')
	}

	/**
	 * Update own user status string via MEX.
	 */
	const updateUserStatus = (status: string) =>
		mexQuery({ status }, PRIVACY_MEX_IDS.UPDATE_USER_STATUS, 'xwa2_update_user_status')

	/**
	 * Fetch picture info for a user via MEX.
	 */
	const fetchUserPictureInfo = (jid: string) =>
		mexQuery({ jid }, PRIVACY_MEX_IDS.FETCH_USER_PICTURE, 'xwa2_fetch_user_picture_info')

	/**
	 * Set own profile picture via MEX.
	 */
	const setProfilePictureMex = (imageBase64: string, type: 'image' | 'preview' = 'image') =>
		mexQuery(
			{ input: { image: imageBase64, type } },
			PRIVACY_MEX_IDS.PROFILE_PICTURE_MUTATION,
			'xwa2_profile_picture_mutation'
		)

	// ── Account / Auth ─────────────────────────────────────────────────────

	/** Mark account as logged-in via MEX (companion device registration flow). */
	const accountLogin = (phoneNumber: string) =>
		mexQuery({ input: { phone_number: phoneNumber } }, PRIVACY_MEX_IDS.ACCOUNT_LOGIN, 'xwa2_account_login')

	/** Mark account as logged-out via MEX. */
	const accountLogout = (phoneNumber: string, enabledBiometric = false) =>
		mexQuery(
			{ input: { phone_number: phoneNumber, enabled_biometric: enabledBiometric } },
			PRIVACY_MEX_IDS.ACCOUNT_LOGOUT,
			'xwa2_account_logout'
		)

	/** Add a multi-account link (secondary account) via MEX. */
	const addMultiAccountLink = (phoneNumber: string) =>
		mexQuery(
			{ input: { phone_number: phoneNumber } },
			PRIVACY_MEX_IDS.ADD_MULTI_ACCOUNT_LINK,
			'xwa2_add_multi_account_link'
		)

	/** Add a trusted device (biometric/passkey) via MEX. */
	const addTrustedDevice = (deviceId: string, deviceName: string) =>
		mexQuery(
			{ device_id: deviceId, device_name: deviceName },
			PRIVACY_MEX_IDS.ADD_TRUSTED_DEVICE,
			'xwa2_add_trusted_device'
		)

	/** Fetch list of trusted devices for the account via MEX. */
	const getTrustedDevices = () => mexQuery({}, PRIVACY_MEX_IDS.GET_TRUSTED_DEVICES, 'xwa2_get_trusted_devices')

	/** Untrust (remove) a trusted device via MEX. */
	const untrustTrustedDevice = (deviceId: string, reason = 'USER_INITIATED') =>
		mexQuery({ device_id: deviceId, reason }, PRIVACY_MEX_IDS.UNTRUST_TRUSTED_DEVICE, 'xwa2_untrust_trusted_device')

	/** Delete a trusted device entirely via MEX. */
	const deleteTrustedDevice = (deviceId: string) =>
		mexQuery({ device_id: deviceId }, PRIVACY_MEX_IDS.DELETE_TRUSTED_DEVICE, 'xwa2_delete_trusted_device')

	return {
		...sock,
		getPrivacySettings,
		setPrivacySetting,
		updatePrivacyContactList,
		getPrivacyContactList,
		updateTextStatus,
		getTextStatusList,
		updateUserStatus,
		fetchUserPictureInfo,
		setProfilePictureMex,
		accountLogin,
		accountLogout,
		addMultiAccountLink,
		addTrustedDevice,
		getTrustedDevices,
		untrustTrustedDevice,
		deleteTrustedDevice
	}
}

export type PrivacySocket = ReturnType<typeof makePrivacySocket>
