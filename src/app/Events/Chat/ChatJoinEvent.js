import { createEvent } from '../../../utils/event.js'

/**
 * Chat: o client entra na sala e diz o nome e a sala (chat:join), logo depois de o túnel abrir.
 * O nome e a sala ficam no socket.data, o socket é adicionado à sala do Socket.IO,
 * a presença é publicada para as outras réplicas e a sala é avisada (chat:joined).
 */
export default createEvent({
    name: 'chat:join',
    handle: async (payload, context) => {
        const name = String(payload?.name ?? '').trim().slice(0, 30)
        const room = String(payload?.room ?? '').trim() || 'geral'

        if (!name) {
            return
        }

        context.socket.data.name = name
        context.socket.data.room = room

        // Coloca o socket na sala do Socket.IO: io.to(room) só entrega a quem está nela
        context.socket.join(room)

        await context.presence.publish()

        // "fulano entrou na sala": vai pelo exchange, então chega a quem está em qualquer réplica
        await context.notify('chat:joined', { name, room, sentAt: Date.now() })
    }
})
