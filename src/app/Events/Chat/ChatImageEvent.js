import { createEvent } from '../../../utils/event.js'
import ProcessChatImageJob from '../../Jobs/ProcessChatImageJob.js'

/**
 * Chat: o client emite chat:image com um arquivo em base64 (dataURL).
 * O Event NÃO processa nada: só valida e lança o job na fila images.
 * O worker cuida do pesado (gerar miniatura) e avisa o resultado pelo exchange results.
 */
export default createEvent({
    name: 'chat:image',
    handle: async (payload, context) => {
        const name = String(payload?.name ?? '').trim().slice(0, 30)
        const room = String(payload?.room ?? '').trim() || 'geral'
        const filename = String(payload?.filename ?? '').trim().slice(0, 255)
        const data = String(payload?.data ?? '').trim()

        if (!name || !data || !filename) {
            return
        }

        // Valida: data deve ser um dataURL de imagem
        if (!data.startsWith('data:image/')) {
            return
        }

        await ProcessChatImageJob.dispatch('images', { name, room, filename, data })
    }
})
