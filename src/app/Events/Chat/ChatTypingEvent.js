import { createEvent } from '../../../utils/event.js'

/**
 * Chat: o client emite chat:typing enquanto digita.
 * O Event apenas republica no exchange; o _websocket.js entrega só para a sala.
 */
export default createEvent({
    name: 'chat:typing',
    handle: async (payload, context) => {
        const name = String(payload?.name ?? '').trim().slice(0, 30)
        const room = String(payload?.room ?? '').trim() || 'geral'

        if (!name) {
            return
        }

        await context.notify('chat:typing', { name, room })
    }
})
