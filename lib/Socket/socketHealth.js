// socketHealth.mjs — Baileys socket connection health monitoring.
// Ported from Cody/plogme src/Plugin/socketHealth.js. LUMYX edition.
// Installs listeners on a WASocket to track connection state and message
// activity, exposing getSocketHealth(sock) for diagnostics.

const INSTALLED = Symbol.for('lumyx.socketHealthInstalled');
const STATE = Symbol.for('lumyx.socketHealthState');

export function installSocketHealth(sock, { now = Date.now } = {}) {
    if (!sock || !sock.ev || typeof sock.ev.on !== 'function') return false;
    if (sock[INSTALLED]) return false;

    const state = {
        openedAt: null,
        lastInboundAt: null,
        inboundEvents: 0,
        connectionUpdates: 0,
        closed: false
    };
    sock[STATE] = state;

    sock.ev.on('messages.upsert', payload => {
        const count = Array.isArray(payload?.messages) ? payload.messages.length : 0;
        if (count > 0) {
            state.inboundEvents += count;
            state.lastInboundAt = now();
        }
    });

    sock.ev.on('connection.update', update => {
        state.connectionUpdates += 1;
        if (update?.connection === 'open') {
            state.openedAt = now();
            state.closed = false;
        } else if (update?.connection === 'close') {
            state.closed = true;
        }
    });

    Object.defineProperty(sock, INSTALLED, { value: true });
    return true;
}

export function getSocketHealth(sock) {
    return sock?.[STATE] || null;
}

export { INSTALLED, STATE };
