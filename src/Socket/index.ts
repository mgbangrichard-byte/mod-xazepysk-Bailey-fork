import { DEFAULT_CONNECTION_CONFIG } from '../Defaults'
import type { UserFacingSocketConfig } from '../Types'
import { makeAIGroupsSocket } from './aigroups'
import { checkStatusWA } from './ban-checker.js'
import { makeCommunitiesSocket } from './communities'
import { makeGraphQLSocket } from './graphql'
import { makeInteropSocket } from './interop'
import { makeManagedAccountSocket } from './managed-account'
import { makePrivacySocket } from './privacy.js'
import { makeRegistrationSocket } from './registration'
import { makeUsernameSocket } from './username'

// export the last socket layer

const makeWASocket = (config: UserFacingSocketConfig) => {
	const newConfig = {
		...DEFAULT_CONNECTION_CONFIG,
		...config
	}

	const sock = makeAIGroupsSocket(makeCommunitiesSocket(newConfig))
	const usernameSocket = makeUsernameSocket(sock)
	const interopSocket = makeInteropSocket(usernameSocket)
	const privacySocket = makePrivacySocket(interopSocket)
	const registrationSocket = makeRegistrationSocket(privacySocket)
	const managedAccountSocket = makeManagedAccountSocket(registrationSocket)
	const graphqlSocket = makeGraphQLSocket(managedAccountSocket, config)
	;(graphqlSocket as any).checkStatusWA = checkStatusWA
	return graphqlSocket
}

export { checkStatusWA }
export default makeWASocket
