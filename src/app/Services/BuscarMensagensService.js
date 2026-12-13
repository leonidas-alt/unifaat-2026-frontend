import { Op } from 'sequelize'
import MessageModel from '../Models/MessageModel.js'

/**
 * Busca mensagens do chat que contenham um termo (case-insensitive).
 * A consulta fica aqui e não na Tool: o ReportController ou qualquer outra
 * entrada pode reutilizar a mesma regra sem duplicar código.
 */
export default {
    async buscar(termo, limite = 10) {
        const messages = await MessageModel.findAll({
            where: {
                message: { [Op.iLike]: `%${termo}%` }
            },
            order: [['date', 'DESC']],
            limit: limite,
            attributes: ['name', 'message', 'date']
        })

        return messages.map((message) => message.toJSON())
    }
}
