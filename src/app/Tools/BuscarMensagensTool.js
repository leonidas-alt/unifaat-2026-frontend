import { z } from 'zod'
import { createTool } from '../../utils/tool.js'
import BuscarMensagensService from '../Services/BuscarMensagensService.js'

export default createTool({
    name: 'buscar_mensagens',
    description:
        'Busca mensagens do chat da turma que contenham um termo ou trecho específico, sem distinção de maiúsculas e minúsculas. ' +
        'Use quando perguntarem se alguém falou de um assunto, se alguém comentou sobre algo, se o termo apareceu no chat, ' +
        'ou para procurar o que foi dito sobre uma palavra (ex.: "alguém falou de docker?", "procura o que disseram sobre prova", "alguém mencionou redis?"). ' +
        'Devolve autor, mensagem e horário de cada resultado, da mais nova para a mais antiga. ' +
        'Não usa para listar as últimas mensagens sem filtro (use ultimas_mensagens para isso); só faz busca por conteúdo. ' +
        'Termo sem resultado devolve lista vazia.',
    input: {
        termo: z.string().describe('Palavra ou trecho a procurar no conteúdo das mensagens.'),
        limite: z
            .number()
            .int()
            .min(1)
            .max(50)
            .default(10)
            .describe('Quantidade máxima de mensagens a devolver (1 a 50). Padrão: 10.')
    },
    handle: async ({ termo, limite }) => BuscarMensagensService.buscar(termo, limite)
})
