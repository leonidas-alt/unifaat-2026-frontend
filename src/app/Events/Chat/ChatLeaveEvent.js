import { createEvent } from '../../../utils/event.js'

/**
 * Chat: o client emite chat:leave ao sair de uma sala.
 * Tira o socket da sala do Socket.IO e avisa os outros pelo exchange.
 */
export default createEvent({
    name: 'chat:leave',
    handle: async (payload, context) => {
        const name = String(payload?.name ?? '').trim().slice(0, 30)
        const room = String(payload?.room ?? '').trim() || 'geral'

        if (!name) {
            return
        }

        context.socket.leave(room)

        await context.notify('chat:left', { name, room, sentAt: Date.now() })
    }
})
