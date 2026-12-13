import redis from '../../../database/connections/redis.js'
import ChatRecentService from '../../Services/ChatRecentService.js'
import { cacheRequests } from '../../../utils/metrics.js'

const CACHE_KEY = 'report:chat-recent'
const CACHE_TTL_SECONDS = 60

/**
 * GET /api/mensagens/recentes: as 10 últimas mensagens do chat com cache-aside no Redis.
 * Comportamento igual ao ReportController: pergunta ao Redis (HIT); se não está lá (MISS),
 * consulta o Postgres, grava com TTL de 60 s e responde.
 * A flag cache:ativo liga e desliga o cache (POST /api/admin/cache).
 * O header X-Cache informa de onde veio a resposta.
 * A chave é invalidada pelo SaveMessageJob toda vez que uma mensagem nova é gravada.
 */
export default async function ChatRecentController(request, response) {
    try {
        const isCacheOn = (await redis.get('cache:ativo')) === '1'

        if (isCacheOn) {
            const cached = await redis.get(CACHE_KEY)

            if (cached) {
                cacheRequests.inc({ result: 'hit', endpoint: 'chat-recent' })
                response.set('X-Cache', 'HIT')
                return response.json(JSON.parse(cached))
            }
        }

        const messages = await ChatRecentService.recent()

        if (isCacheOn) {
            await redis.set(CACHE_KEY, JSON.stringify(messages), CACHE_TTL_SECONDS)
        }

        cacheRequests.inc({ result: 'miss', endpoint: 'chat-recent' })
        response.set('X-Cache', 'MISS')
        return response.json(messages)
    } catch (error) {
        console.error(error)

        return response.status(500).json({
            error: 'Internal server error'
        })
    }
}
