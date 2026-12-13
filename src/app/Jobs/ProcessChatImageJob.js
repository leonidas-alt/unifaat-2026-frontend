import { createJob } from '../../utils/job.js'
import rabbit from '../../database/connections/rabbit.js'
import { sleep } from '../../utils/sleep.js'

// Tenta usar sharp para gerar uma miniatura real; se não estiver instalado, simula o processamento
async function generateThumb(data) {
    try {
        const { default: sharp } = await import('sharp')

        // data é um dataURL: "data:image/png;base64,ABC123..."
        const base64 = data.split(',')[1]
        const buffer = Buffer.from(base64, 'base64')

        const thumbBuffer = await sharp(buffer)
            .resize({ width: 200, withoutEnlargement: true })
            .jpeg({ quality: 70 })
            .toBuffer()

        const thumb = `data:image/jpeg;base64,${thumbBuffer.toString('base64')}`

        return thumb
    } catch {
        // sharp não instalado: simula o processamento pesado
        console.warn('ProcessChatImageJob: sharp não disponível, simulando processamento (3 s)')
        await sleep(3)
        // Devolve a imagem original como "miniatura" na simulação
        return data
    }
}

/**
 * Fila images. Disparado pelo ChatImageEvent.
 * Faz o trabalho pesado (gerar miniatura com sharp) e avisa o resultado pelo exchange results:
 * o _websocket.js escuta o exchange results e entrega o chat:image para a sala.
 *
 * O notify usa a conexão já aberta pelo worker (_worker.js faz rabbit.connect() antes de consumir).
 * Não fechamos o rabbit aqui porque o worker precisa da conexão para continuar consumindo a fila.
 *
 * Para instalar sharp no container: npm install sharp em src/ e reconstruir a imagem.
 */
export default createJob({
    name: 'ProcessChatImageJob',
    handle: async (payload) => {
        const { name, room, filename, data } = payload

        console.log(`ProcessChatImageJob: processando imagem de ${name} (${filename}) na sala ${room}`)

        const thumb = await generateThumb(data)

        // Avisa o resultado pelo exchange results: o _websocket.js entrega à sala.
        // A conexão já está aberta pelo worker; notify usa o channel existente.
        await rabbit.notify('results', 'chat:image', { name, room, filename, thumb, sentAt: Date.now() })

        console.log(`ProcessChatImageJob: miniatura gerada para ${name} (${filename})`)
    }
})
