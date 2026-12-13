import { useEffect, useRef, useState } from "react"
import { useEffect, useRef, useState } from "react"
import type { ChangeEvent, FormEvent, KeyboardEvent, MouseEvent } from "react"
import { io } from "socket.io-client"
import type { Socket } from "socket.io-client"
import type {
    ChatFeedItem,
    ChatImage,
    ChatJoin,
    ChatLeave,
    ChatMessage,
    ChatRoom,
    ChatTyping,
    OnlineUser,
} from "../types/chat"
import { LoadButton } from "./LoadButton"

// Os botões de reação: clicar manda o emoji como mensagem
const EMOJIS = [
    { emoji: "🔥", label: "fogo" },
    { emoji: "💣", label: "bomba" },
    { emoji: "😉", label: "piscar" },
    { emoji: "💧", label: "água" },
    { emoji: "🎉", label: "festa" },
]

// O assistente é um "usuário" do chat
const BOT_NAME = "🤖 ia"
const ASSISTANT_MENTION = "@ia "
const BOT_TIMEOUT_MS = 40000

// Throttle de digitando: no máximo 1 emissão a cada 1,5 s
const TYPING_THROTTLE_MS = 1500

// O aviso de digitando some após 3 s sem novo chat:typing
const TYPING_CLEAR_MS = 3000

// Limite de tamanho da imagem: 500 KB
const IMAGE_MAX_BYTES = 500 * 1024

const ROOMS: ChatRoom[] = ["geral", "dev"]

function formatTime(sentAt: number): string {
    return new Date(sentAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })
}

// O chat (sem login): primeiro o nome, depois a sala. As mensagens chegam pelo túnel WebSocket
// (nginx → websocket → RabbitMQ) e o React só mostra o estado.
export function ChatApp() {
    const [nameDraft, setNameDraft] = useState("")
    const [name, setName] = useState("")
    const [isJoined, setIsJoined] = useState(false)
    const [room, setRoom] = useState<ChatRoom>("geral")
    // Feed separado por sala
    const [feeds, setFeeds] = useState<Record<ChatRoom, ChatFeedItem[]>>({ geral: [], dev: [] })
    const [text, setText] = useState("")
    const [isConnected, setIsConnected] = useState(false)
    const [online, setOnline] = useState<OnlineUser[]>([])
    const [isBotThinking, setIsBotThinking] = useState(false)
    const [isMentionDismissed, setIsMentionDismissed] = useState(false)
    // Mapa de quem está digitando: nome → timeout id
    const [typingNames, setTypingNames] = useState<string[]>([])
    const [imageError, setImageError] = useState("")
    const [isSending, setIsSending] = useState(false)

    // Referências: o socket vive no heap (não renderiza) e o fim da lista é um elemento do HTML
    const socketRef = useRef<Socket | null>(null)
    const listRef = useRef<HTMLDivElement>(null)
    const fileInputRef = useRef<HTMLInputElement>(null)
    // Throttle do digitando: guarda o momento do último envio
    const lastTypingSentRef = useRef<number>(0)
    // Timers de digitando por nome: nome → NodeJS.Timeout
    const typingTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map())

    // Efeito 1: depois de entrar na sala, abre o túnel; a limpeza fecha a conexão
    useEffect(() => {
        if (!isJoined) {
            return
        }

        const socket = io({ transports: ["websocket"] })

        const aoConectar = () => {
            setIsConnected(true)
            socket.emit("chat:join", { name, room })
        }

        const aoDesconectar = () => setIsConnected(false)

        const aoReceberMensagem = (message: ChatMessage) => {
            setFeeds(current => {
                const targetRoom = (message.room ?? "geral") as ChatRoom
                const prev = current[targetRoom] ?? []
                return { ...current, [targetRoom]: [...prev, { kind: "message", message }] }
            })

            // Remove o "digitando" de quem enviou
            limparDigitando(message.name)

            if (message.name === BOT_NAME) {
                setIsBotThinking(false)
            }
        }

        const aoEntrarAlguem = (join: ChatJoin) => {
            setFeeds(current => {
                const targetRoom = (join.room ?? "geral") as ChatRoom
                const prev = current[targetRoom] ?? []
                return { ...current, [targetRoom]: [...prev, { kind: "join", join }] }
            })
        }

        const aoSairAlguem = (leave: ChatLeave) => {
            setFeeds(current => {
                const targetRoom = (leave.room ?? "geral") as ChatRoom
                const prev = current[targetRoom] ?? []
                return { ...current, [targetRoom]: [...prev, { kind: "leave", leave }] }
            })
        }

        const aoReceberDigitando = (typing: ChatTyping) => {
            // Nunca mostra o próprio digitando
            if (typing.name === name) {
                return
            }

            setTypingNames(current => {
                const isAlready = current.includes(typing.name)
                return isAlready ? current : [...current, typing.name]
            })

            limparDigitando(typing.name, true)
        }

        const aoReceberImagem = (image: ChatImage) => {
            setFeeds(current => {
                const targetRoom = (image.room ?? "geral") as ChatRoom
                const prev = current[targetRoom] ?? []
                return { ...current, [targetRoom]: [...prev, { kind: "image", image }] }
            })
        }

        const aoReceberOnline = (users: OnlineUser[]) => setOnline(users)

        socket.on("connect", aoConectar)
        socket.on("disconnect", aoDesconectar)
        socket.on("chat:message", aoReceberMensagem)
        socket.on("chat:joined", aoEntrarAlguem)
        socket.on("chat:left", aoSairAlguem)
        socket.on("chat:typing", aoReceberDigitando)
        socket.on("chat:image", aoReceberImagem)
        socket.on("presence:list", aoReceberOnline)

        socketRef.current = socket

        return () => {
            socket.off("connect", aoConectar)
            socket.off("disconnect", aoDesconectar)
            socket.off("chat:message", aoReceberMensagem)
            socket.off("chat:joined", aoEntrarAlguem)
            socket.off("chat:left", aoSairAlguem)
            socket.off("chat:typing", aoReceberDigitando)
            socket.off("chat:image", aoReceberImagem)
            socket.off("presence:list", aoReceberOnline)
            socket.disconnect()
        }
    }, [isJoined, name])  // eslint-disable-line react-hooks/exhaustive-deps
    // "room" fica fora das deps: a troca de sala é feita via handleTrocarSala (emit + join)

    // Efeito 2: rolar a caixa do chat até o fim quando o feed ou o "pensando" mudar
    useEffect(() => {
        const list = listRef.current
        if (!list) {
            return
        }
        list.scrollTo({ top: list.scrollHeight, behavior: "smooth" })
    }, [feeds, isBotThinking, typingNames])

    // Efeito 3: timeout do bot (40 s sem resposta)
    useEffect(() => {
        if (!isBotThinking) {
            return
        }

        const timer = setTimeout(() => setIsBotThinking(false), BOT_TIMEOUT_MS)

        return () => clearTimeout(timer)
    }, [isBotThinking])

    // Limpeza dos timers de digitando ao desmontar
    useEffect(() => {
        return () => {
            for (const timer of typingTimersRef.current.values()) {
                clearTimeout(timer)
            }
        }
    }, [])

    // Remove um nome da lista de "digitando" e cancela o timer dele
    function limparDigitando(nomeDig: string, agendarTimer = false) {
        const timers = typingTimersRef.current

        const timerExistente = timers.get(nomeDig)
        if (timerExistente !== undefined) {
            clearTimeout(timerExistente)
        }

        if (!agendarTimer) {
            timers.delete(nomeDig)
            setTypingNames(current => current.filter(n => n !== nomeDig))
            return
        }

        const timer = setTimeout(() => {
            timers.delete(nomeDig)
            setTypingNames(current => current.filter(n => n !== nomeDig))
        }, TYPING_CLEAR_MS)

        timers.set(nomeDig, timer)
    }

    // Entrar: guarda o nome e liga o efeito do túnel
    function handleEntrar(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()

        const trimmed = nameDraft.trim()

        if (!trimmed) {
            return
        }

        setName(trimmed)
        setIsJoined(true)
    }

    // Digitar no campo do nome
    function handleDigitarNome(event: ChangeEvent<HTMLInputElement>) {
        setNameDraft(event.target.value)
    }

    // Trocar de sala: emite leave na atual, join na nova
    function handleTrocarSala(novaRoom: ChatRoom) {
        if (novaRoom === room || !isConnected) {
            return
        }

        socketRef.current?.emit("chat:leave", { name, room })
        setRoom(novaRoom)
        socketRef.current?.emit("chat:join", { name, room: novaRoom })
    }

    // Clique na aba de sala: lê data-room e delega para handleTrocarSala
    function handleClicarSala(event: MouseEvent<HTMLButtonElement>) {
        const novaRoom = event.currentTarget.dataset.room as ChatRoom
        handleTrocarSala(novaRoom)
    }

    // Sair da sala: emite leave e volta para a tela do nome
    function handleSair() {
        socketRef.current?.emit("chat:leave", { name, room })
        setIsJoined(false)
        setName("")
        setRoom("geral")
        setFeeds({ geral: [], dev: [] })
        setTypingNames([])
        setText("")
        setIsBotThinking(false)
        setIsMentionDismissed(false)
        setImageError("")
    }

    // Enviar mensagem: emite pelo túnel; a mensagem só aparece quando VOLTA do exchange
    function handleEnviar(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()

        const trimmed = text.trim()

        if (!trimmed || !isConnected) {
            return
        }

        if (trimmed.toLowerCase().startsWith(ASSISTANT_MENTION)) {
            setIsBotThinking(true)
        }

        socketRef.current?.emit("chat:message", { name, room, text: trimmed })
        setText("")
    }

    // Digitar no campo: atualiza o texto e emite chat:typing com throttle de 1,5 s
    function handleDigitar(event: ChangeEvent<HTMLInputElement>) {
        setText(event.target.value)
        setIsMentionDismissed(false)

        const agora = Date.now()

        if (agora - lastTypingSentRef.current < TYPING_THROTTLE_MS) {
            return
        }

        lastTypingSentRef.current = agora
        socketRef.current?.emit("chat:typing", { name, room })
    }

    // Escolher @ia no menu autocomplete
    function handleEscolherMencao() {
        setText(current => current.replace(/@\w*$/, ASSISTANT_MENTION))
    }

    // Enter/Tab com o menu aberto: escolhe o @ia em vez de enviar; Esc fecha
    function handleTeclar(event: KeyboardEvent<HTMLInputElement>) {
        if (!isMentionOpen) {
            return
        }

        if (event.key === "Enter" || event.key === "Tab") {
            event.preventDefault()
            handleEscolherMencao()
            return
        }

        if (event.key === "Escape") {
            setIsMentionDismissed(true)
        }
    }

    // Clique no item do menu: mousedown mantém o foco no campo
    function handleClicarMencao(event: MouseEvent<HTMLButtonElement>) {
        event.preventDefault()
        handleEscolherMencao()
    }

    // Clicar no emoji: emite como mensagem
    function handleClicarEmoji(event: MouseEvent<HTMLButtonElement>) {
        const emoji = event.currentTarget.dataset.emoji

        if (!emoji || !isConnected) {
            return
        }

        socketRef.current?.emit("chat:message", { name, room, text: emoji })
    }

    // Clicar no botão 📎: abre o input file
    function handleClicarAnexo() {
        fileInputRef.current?.click()
    }

    // Escolher arquivo: valida tamanho e envia como base64
    function handleEscolherArquivo(event: ChangeEvent<HTMLInputElement>) {
        const file = event.target.files?.[0]

        // Reseta o input para permitir re-envio do mesmo arquivo
        event.target.value = ""

        if (!file) {
            return
        }

        if (file.size > IMAGE_MAX_BYTES) {
            setImageError(`Imagem muito grande (${(file.size / 1024).toFixed(0)} KB). Limite: 500 KB.`)
            return
        }

        setImageError("")
        setIsSending(true)

        const reader = new FileReader()

        reader.onload = () => {
            const data = reader.result as string
            socketRef.current?.emit("chat:image", { name, room, filename: file.name, data })
            setIsSending(false)
        }

        reader.onerror = () => {
            setImageError("Erro ao ler o arquivo.")
            setIsSending(false)
        }

        reader.readAsDataURL(file)
    }

    if (!isJoined) {
        return (
            <form className="card" onSubmit={handleEntrar}>
                <div className="card-body d-flex flex-column gap-3">
                    <label className="form-label mb-0" htmlFor="chat-name">Seu nome</label>
                    <input
                        id="chat-name"
                        className="form-control"
                        value={nameDraft}
                        onChange={handleDigitarNome}
                        placeholder="Como você quer aparecer?"
                        maxLength={30}
                        autoFocus
                    />
                    <button className="btn btn-primary" type="submit">Entrar na sala</button>
                </div>
            </form>
        )
    }

    // Menu de menção: aparece enquanto o texto termina em "@..." e o usuário não fechou
    const mentionFragment = text.match(/(?:^|\s)@(\w*)$/)?.[1]
    const isMentionOpen =
        mentionFragment !== undefined &&
        "ia".startsWith(mentionFragment.toLowerCase()) &&
        !isMentionDismissed

    const statusClass = isConnected ? "text-bg-success" : "text-bg-secondary"
    const statusLabel = isConnected ? "conectado" : "conectando..."

    const currentFeed = feeds[room]

    // Aviso de digitando: "ana está digitando…" / "ana e beto estão digitando…"
    const typingLabel = (() => {
        if (typingNames.length === 0) {
            return ""
        }

        const names = typingNames.join(" e ")
        const verb = typingNames.length === 1 ? "está digitando" : "estão digitando"

        return `${names} ${verb}…`
    })()

    return (
        <>
        <div className="card">
            <div className="card-header d-flex justify-content-between align-items-center gap-2">
                {/* Abas de sala */}
                <div className="d-flex gap-1">
                    {ROOMS.map(r => (
                        <button
                            key={r}
                            type="button"
                            className={`btn btn-sm ${r === room ? "btn-primary" : "btn-outline-secondary"}`}
                            data-room={r}
                            onClick={handleClicarSala}
                            disabled={!isConnected}
                        >
                            # {r}
                        </button>
                    ))}
                </div>

                <strong className="me-auto ms-2">{name}</strong>

                <span className={`badge ${statusClass}`}>{statusLabel}</span>

                <button
                    type="button"
                    className="btn btn-sm btn-outline-danger"
                    onClick={handleSair}
                >
                    Sair da sala
                </button>
            </div>

            <div ref={listRef} className="card-body" style={{ height: "55vh", overflowY: "auto" }}>
                {currentFeed.length === 0 && (
                    <p className="text-muted">Nenhuma mensagem ainda. Escreva a primeira.</p>
                )}

                {currentFeed.map(item => {
                    if (item.kind === "join") {
                        const who = item.join.name === name ? "Você" : item.join.name

                        return (
                            <p key={`join-${item.join.sentAt}-${item.join.name}`} className="text-center my-2">
                                <span className="badge rounded-pill bg-success-subtle text-success-emphasis fw-normal px-3 py-2">
                                    ➜ {who} entrou · {formatTime(item.join.sentAt)}
                                </span>
                            </p>
                        )
                    }

                    if (item.kind === "leave") {
                        const who = item.leave.name === name ? "Você" : item.leave.name

                        return (
                            <p key={`leave-${item.leave.sentAt}-${item.leave.name}`} className="text-center my-2">
                                {/* Cor diferente da entrada: amarelo/aviso */}
                                <span className="badge rounded-pill bg-warning-subtle text-warning-emphasis fw-normal px-3 py-2">
                                    ← {who} saiu da sala · {formatTime(item.leave.sentAt)}
                                </span>
                            </p>
                        )
                    }

                    if (item.kind === "image") {
                        const image = item.image
                        const isMine = image.name === name
                        const align = isMine ? "align-items-end" : "align-items-start"

                        return (
                            <div key={`img-${image.sentAt}-${image.name}-${image.filename}`} className={`d-flex flex-column ${align} mb-2`}>
                                <small className="text-muted">{isMine ? "você" : image.name} · {formatTime(image.sentAt)}</small>
                                <div className="rounded-3 overflow-hidden" style={{ maxWidth: "75%" }}>
                                    <img
                                        src={image.thumb}
                                        alt={image.filename}
                                        className="img-fluid rounded-3"
                                        style={{ maxWidth: 200 }}
                                    />
                                </div>
                                <small className="text-muted">{image.filename}</small>
                            </div>
                        )
                    }

                    // kind === "message"
                    const message = item.message
                    const isMine = message.name === name
                    const isBot = message.name === BOT_NAME
                    const align = isMine ? "align-items-end" : "align-items-start"
                    const bubble = isMine
                        ? "bg-primary text-white"
                        : isBot
                        ? "bg-success-subtle text-success-emphasis"
                        : "bg-light"
                    const isEmoji = EMOJIS.some(emojiItem => emojiItem.emoji === message.text)
                    const size = isEmoji ? "fs-1" : ""

                    return (
                        <div key={`${message.sentAt}-${message.name}-${message.text}`} className={`d-flex flex-column ${align} mb-2`}>
                            <small className="text-muted">{isMine ? "você" : message.name} · {formatTime(message.sentAt)}</small>
                            <span className={`rounded-3 px-3 py-2 ${bubble} ${size}`} style={{ maxWidth: "75%", whiteSpace: "pre-wrap" }}>
                                {message.text}
                            </span>
                        </div>
                    )
                })}

                {isBotThinking && (
                    <p className="text-muted small mb-0">{BOT_NAME} está consultando as Tools do servidor MCP...</p>
                )}
            </div>

            {/* Aviso de digitando */}
            <div className="card-footer py-1 border-top-0" style={{ minHeight: "2rem" }}>
                {typingLabel && (
                    <small className="text-muted fst-italic">{typingLabel}</small>
                )}
            </div>

            <div className="card-footer d-flex gap-2 pb-0 border-top-0">
                {EMOJIS.map(item => (
                    <button
                        key={item.emoji}
                        type="button"
                        className="btn btn-outline-secondary fs-4 py-0"
                        data-emoji={item.emoji}
                        title={item.label}
                        aria-label={item.label}
                        disabled={!isConnected}
                        onClick={handleClicarEmoji}
                    >
                        {item.emoji}
                    </button>
                ))}

                {/* Botão de imagem */}
                <button
                    type="button"
                    className="btn btn-outline-secondary ms-auto"
                    title="Enviar imagem (máx. 500 KB)"
                    disabled={!isConnected || isSending}
                    onClick={handleClicarAnexo}
                >
                    📎 imagem
                </button>

                {/* Input file oculto */}
                <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    className="d-none"
                    onChange={handleEscolherArquivo}
                />
            </div>

            {/* Erro de imagem */}
            {imageError && (
                <div className="card-footer py-1 border-top-0">
                    <small className="text-danger">{imageError}</small>
                </div>
            )}

            <form className="card-footer d-flex gap-2 position-relative" onSubmit={handleEnviar}>
                {isMentionOpen && (
                    <div className="list-group position-absolute bottom-100 start-0 ms-3 mb-1 shadow-sm">
                        <button
                            type="button"
                            className="list-group-item list-group-item-action"
                            onMouseDown={handleClicarMencao}
                        >
                            <strong>@ia</strong> <small className="text-muted">pergunte sobre tarefas, usuários e mensagens · Enter</small>
                        </button>
                    </div>
                )}

                <input
                    className="form-control"
                    value={text}
                    onChange={handleDigitar}
                    onKeyDown={handleTeclar}
                    placeholder="Digite uma mensagem... ou @ para chamar a IA"
                    maxLength={500}
                    autoFocus
                />
                <button className="btn btn-primary" type="submit" disabled={!isConnected}>
                    Enviar
                </button>
            </form>
        </div>

        <div className="card mt-3">
            <div className="card-header"><strong>Online agora ({online.length})</strong></div>

            <ul className="list-group list-group-flush">
                {online.length === 0 && (
                    <li className="list-group-item text-muted">Ninguém por aqui ainda.</li>
                )}

                {online.map(user => {
                    const isMe = user.name === name

                    return (
                        <li key={user.id} className="list-group-item d-flex justify-content-between align-items-center">
                            <span>🟢 {user.name}{isMe ? " (você)" : ""}</span>
                            <code>{user.ip}</code>
                        </li>
                    )
                })}
            </ul>
        </div>

        <LoadButton />
        </>
    )
}
