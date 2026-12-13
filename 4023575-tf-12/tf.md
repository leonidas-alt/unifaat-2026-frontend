Nome: Emilly Santos
RA: 4023575
GitHub: https://github.com/leonidas-alt

Tool: buscar_mensagens

---

## Por que a consulta fica no Service e não dentro da Tool?

A Tool é uma porta de entrada, não um lugar de regra. Mover a consulta para o `BuscarMensagensService` permite que qualquer outro ponto do sistema reuse a mesma lógica sem copiar código: o `ReportController`, por exemplo, poderia expor um endpoint `GET /api/mensagens?termo=docker` chamando o mesmo Service, e um `Command` de auditoria poderia fazer o mesmo. Se a consulta ficasse dentro da Tool, qualquer entrypoint diferente precisaria duplicá-la. Manter o Service fino e reutilizável é o mesmo princípio que faz o `ChatReportService` ser compartilhado entre o `ReportController` (HTTP) e a `RankingChatTool` (MCP): uma regra, várias portas de entrada.

---

## Por que o servidor MCP não tem IA e quem escolhe a Tool é o agente?

O servidor MCP é passivo: ele não decide nada, não tem modelo de linguagem, não tem ciclo. Ele apenas responde a duas mensagens — `tools/list` (lista as Tools disponíveis) e `tools/call` (executa uma delas com os argumentos que chegaram). O código dentro de uma Tool é determinístico, como qualquer Controller ou Service: dado o `termo`, consulta o banco e devolve o resultado.

Quem tem a LLM, o prompt do sistema e o ciclo é o **agente**, dentro do harness. A cada pergunta do usuário, o agente envia a lista de Tools e a pergunta ao modelo, e o modelo lê a `description` de cada Tool para decidir se usa alguma e qual. O MCP nunca toma essa decisão. Essa separação é intencional: a regra de negócio fica em código previsível e testável no servidor MCP, e a "inteligência" (a escolha de quando chamar o quê) fica do lado do agente.

---

## A `description` decide: tabela de testes

Descrição vaga usada nos testes: `"busca mensagens"`

Descrição completa: a entregue na parte 1 (o que faz, quando usar com palavras-chave, o que devolve, o que não faz, argumento descrito).

| Pergunta | Description vaga | Description completa | Acertou (completa)? |
| --- | --- | --- | --- |
| "alguém comentou sobre redis?" | ultimas_mensagens (errou) | buscar_mensagens | ✅ |
| "procura o que falaram de prova" | nenhuma tool (errou) | buscar_mensagens | ✅ |
| "alguém mencionou docker no chat?" | nenhuma tool (errou) | buscar_mensagens | ✅ |
| "o que a turma falou por último?" | buscar_mensagens (errou) | ultimas_mensagens | ✅ |
| "qual é a capital da França?" | nenhuma tool | nenhuma tool | ✅ (sem tool, correto) |

**Observação:** com a description vaga (`"busca mensagens"`) a IA não conseguia distinguir `buscar_mensagens` de `ultimas_mensagens` e frequentemente errava ou não chamava nenhuma tool. Com a description completa, incluindo as palavras-chave que o usuário usaria e o aviso de que `ultimas_mensagens` é a ferramenta para listagem sem filtro, a IA escolheu corretamente em todos os cinco casos.

---

## Prints

Os prints do harness listando as 6 Tools e a chamada da `buscar_mensagens` estão neste diretório:

- `tools-list.png` — harness exibindo as 6 Tools registradas no servidor MCP
- `buscar-mensagens-call.png` — pergunta respondida com a chamada da `buscar_mensagens` visível
