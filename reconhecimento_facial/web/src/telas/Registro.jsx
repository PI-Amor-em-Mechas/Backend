import { useEffect, useRef, useState } from "react";
import { Aviso, Etapas, Topo, api, irPara } from "../util";

const RAPIDO = 900;
const NORMAL = 1400;
const LENTO = 2400;
const ERRO = 3600;

const DICAS = {
  booting: "Preparando câmera e reconhecimento...",
  ready: "Olhe para a câmera e mantenha o rosto dentro do oval.",
  checking: "Verificando identidade...",
  recognized: "Identidade confirmada. Revise e confirme o registro.",
  no_face: "Aproxime-se da câmera e mantenha o rosto centralizado.",
  unknown: "Olhe de frente e melhore a iluminação. Se continuar, atualize o cadastro.",
  cooldown: "Registro recente encontrado. Aguarde antes de tentar novamente.",
  error: "Não foi possível verificar agora. O sistema tentará novamente.",
};

const tipoDoPonto = (tipo) => (tipo === "OUT" ? "Saída" : "Entrada");
const classeDoTipo = (tipo) => (tipo === "OUT" ? "tipo saida" : "tipo entrada");

function textoBiometria(bio = {}) {
  if (bio.reason === "not_enrolled" || Number(bio.enrolled_samples || 0) === 0) return "voz ainda não cadastrada.";
  if (bio.reason === "audio_too_short") return "amostra muito curta, fale por mais alguns segundos.";
  if (bio.reason === "verification_error") return "não foi possível verificar a voz desta vez.";
  const percentual = Math.max(0, Math.min(100, Math.round(((Number(bio.score || 0) + 1) / 2) * 100)));
  return `confiança da voz ${percentual}%.`;
}

export default function Registro() {
  const video = useRef(null);
  const canvas = useRef(null);
  const reco = useRef({ timer: null, ocupado: false, token: null, espera: 1200, semRosto: 0, desconhecido: 0, erros: 0, parado: false });
  const voz = useRef({ socket: null, audio: null, microfone: null, saudacao: null });

  const [etapa, setEtapa] = useState(1);
  const [dica, setDica] = useState("booting");
  const [aviso, setAviso] = useState({ texto: "Inicializando câmera...", tipo: "info" });
  const [pessoa, setPessoa] = useState(null);
  const [confirmando, setConfirmando] = useState(false);
  const [ponto, setPonto] = useState(null);
  const [atividade, setAtividade] = useState("");
  const [ouvindo, setOuvindo] = useState("");
  const [avisoVoz, setAvisoVoz] = useState(null);
  const [frase, setFrase] = useState("");

  function estado(nome, texto, tipo) {
    setDica(nome);
    setAviso({ texto, tipo });
  }

  function pausar() {
    window.clearTimeout(reco.current.timer);
    reco.current.timer = null;
  }

  function agendar(espera) {
    const r = reco.current;
    pausar();
    if (r.parado) return;
    r.espera = espera || r.espera;
    r.timer = window.setTimeout(reconhecer, r.espera);
  }

  function quadro() {
    const v = video.current;
    if (!v?.videoWidth) return null;
    canvas.current.width = v.videoWidth;
    canvas.current.height = v.videoHeight;
    canvas.current.getContext("2d").drawImage(v, 0, 0);
    return canvas.current.toDataURL("image/jpeg", 0.95);
  }

  function tratarResposta(dados) {
    const r = reco.current;
    if (dados.status === "recognized") {
      r.token = dados.token;
      r.semRosto = r.desconhecido = r.erros = 0;
      r.espera = RAPIDO;
      setPessoa({ ...dados, confirmavel: true });
      estado("recognized", "Identidade confirmada.", "sucesso");
    } else if (dados.status === "cooldown") {
      r.semRosto = r.desconhecido = r.erros = 0;
      r.espera = LENTO;
      setPessoa(dados);
      estado("cooldown", dados.message, "alerta");
    } else if (dados.status === "unknown") {
      r.semRosto = r.erros = 0;
      r.desconhecido += 1;
      r.espera = r.desconhecido >= 3 ? LENTO : NORMAL;
      setPessoa(dados);
      estado("unknown", dados.guidance || "Cadastro facial não encontrado.", "alerta");
    } else if (dados.status === "no_face") {
      r.desconhecido = r.erros = 0;
      r.semRosto += 1;
      r.espera = r.semRosto >= 3 ? LENTO : NORMAL;
      setPessoa(null);
      estado("no_face", dados.message || "Centralize o rosto.", "info");
    } else {
      r.erros += 1;
      r.espera = r.erros >= 2 ? ERRO : LENTO;
      estado("error", dados.message || "Não foi possível verificar agora.", "erro");
    }
  }

  async function reconhecer() {
    const r = reco.current;
    if (r.ocupado || r.token || r.parado) return;
    const imagem = quadro();
    if (!imagem) {
      estado("ready", "Preparando imagem da câmera...", "info");
      agendar(NORMAL);
      return;
    }
    r.ocupado = true;
    estado("checking", "Verificando identidade...", "info");
    try {
      const { dados } = await api("/recognize-frame", { image: imagem });
      if (!r.parado) tratarResposta(dados);
    } catch {
      r.erros += 1;
      r.espera = r.erros >= 2 ? ERRO : LENTO;
      estado("error", "Falha de comunicação. Tentando novamente.", "erro");
    } finally {
      r.ocupado = false;
      if (!r.token) agendar();
    }
  }

  async function confirmar(aceito) {
    const r = reco.current;
    if (!r.token || confirmando) return;
    setConfirmando(true);
    pausar();
    const reconhecida = pessoa;
    setPessoa(null);
    try {
      const { dados } = await api("/confirm", { token: r.token, confirm: aceito });
      r.token = null;
      if (dados.status === "saved") {
        setPonto({ nome: dados.name, tipo: dados.punch_type, hora: new Date(), foto: reconhecida?.image });
        if (aceito && dados.voice_token) {
          iniciarVoz(dados.voice_token, dados.name);
          return;
        }
        estado("ready", `${dados.message} Registro: ${tipoDoPonto(dados.punch_type)}.`, "sucesso");
      } else {
        estado("ready", dados.message || "Operação concluída.", "alerta");
      }
      agendar();
    } catch {
      r.token = null;
      estado("error", "Não foi possível confirmar agora. Tente novamente.", "erro");
      agendar();
    } finally {
      setConfirmando(false);
    }
  }

  function pararVoz() {
    const v = voz.current;
    voz.current = { socket: null, audio: null, microfone: null, saudacao: null };
    v.saudacao?.pause();
    v.microfone?.getTracks().forEach((t) => t.stop());
    v.audio?.close();
    v.socket?.off("disconnect");
    v.socket?.disconnect();
  }

  async function saudar(nome) {
    const primeiro = String(nome || "").trim().split(/\s+/)[0] || "";
    const texto = `Olá ${primeiro}. Reconhecimento concluído com sucesso. Por favor, fale a atividade que deseja registrar e diga "salvar" ao final ou diga "apagar" para descartar a mensagem.`;
    try {
      const resposta = await fetch("/tts/speak", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: texto }) });
      if (!resposta.ok) return;
      const url = URL.createObjectURL(await resposta.blob());
      const audio = new Audio(url);
      audio.addEventListener("ended", () => URL.revokeObjectURL(url));
      voz.current.saudacao = audio;
      await audio.play();
    } catch (erro) {
      console.warn("Falha ao reproduzir a saudação:", erro);
    }
  }

  async function ligarMicrofone() {
    try {
      const audio = new AudioContext({ sampleRate: 16000 });
      voz.current.audio = audio;
      if (audio.state === "suspended") await audio.resume();
      const microfone = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, sampleRate: { ideal: 16000 }, echoCancellation: true, noiseSuppression: true },
      });
      voz.current.microfone = microfone;
      await audio.audioWorklet.addModule("/static/audio-processor.js");
      const processador = new AudioWorkletNode(audio, "pcm16-processor");
      processador.port.onmessage = (evento) => {
        const { saudacao, socket } = voz.current;
        // nao envia ao reconhecedor a propria saudacao, que diz "salvar" e "apagar"
        const falando = saudacao && !saudacao.paused && !saudacao.ended;
        if (!falando && socket?.connected) socket.emit("audio_chunk", evento.data);
      };
      audio.createMediaStreamSource(microfone).connect(processador);
    } catch (erro) {
      setAvisoVoz({ texto: `Erro ao acessar microfone: ${erro.message}`, tipo: "erro" });
    }
  }

  function iniciarVoz(token, nome) {
    pararVoz();
    pausar();
    reco.current.parado = true;
    video.current?.srcObject?.getTracks().forEach((t) => t.stop());
    setEtapa(2);
    setAvisoVoz({ texto: "Conectando ao servidor de voz...", tipo: "info" });
    saudar(nome);

    const socket = window.io({ transports: ["websocket"], upgrade: false, forceNew: true, autoConnect: false, reconnectionAttempts: 5, reconnectionDelay: 1000, timeout: 20000 });
    voz.current.socket = socket;
    socket.on("connect", () => socket.emit("voice_auth", { token }));
    socket.on("connect_error", (erro) => setAvisoVoz({ texto: `Erro de conexão: ${erro.message}`, tipo: "erro" }));
    socket.on("voice_ready", (dados) => {
      const semVoz = Boolean(dados?.biometry_enforced) && Number(dados?.voice_enrolled || 0) === 0;
      setAvisoVoz(semVoz
        ? { texto: "Microfone ativo. Sua voz ainda não foi cadastrada; comandos podem ser recusados.", tipo: "alerta" }
        : { texto: "Microfone ativo. Pode falar.", tipo: "sucesso" });
      ligarMicrofone();
    });
    socket.on("voice_partial", (dados) => {
      setAtividade(dados.accumulated || "");
      setOuvindo(dados.partial || "");
    });
    socket.on("voice_saved", (dados) => {
      setAtividade(dados.text);
      setAvisoVoz({ texto: `Atividade salva: ${textoBiometria(dados.biometry)}`, tipo: "sucesso" });
      pararVoz();
      setEtapa(3);
    });
    socket.on("voice_rejected", (dados) => {
      setOuvindo("");
      setAvisoVoz({ texto: `${dados.message || "A voz não corresponde ao cadastro."} ${textoBiometria(dados.biometry)}`, tipo: "erro" });
    });
    socket.on("voice_cleared", (dados) => {
      setAtividade("");
      setOuvindo("");
      setAvisoVoz({ texto: dados?.message || "Mensagem apagada.", tipo: "alerta" });
    });
    socket.on("voice_trained", (dados) => {
      setFrase("");
      setAvisoVoz({ texto: `Frase treinada: "${dados.phrase}".`, tipo: "sucesso" });
    });
    socket.on("voice_error", (dados) => setAvisoVoz({ texto: dados.message, tipo: "erro" }));
    socket.on("disconnect", () => setAvisoVoz({ texto: "Desconectado do servidor.", tipo: "alerta" }));
    socket.connect();
  }

  const emitir = (evento, dados) => voz.current.socket?.connected && voz.current.socket.emit(evento, dados);

  function pular() {
    pararVoz();
    setAtividade("");
    setEtapa(3);
  }

  useEffect(() => {
    const r = reco.current;
    r.parado = false;
    let fluxo = null;
    navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } } })
      .then(async (stream) => {
        fluxo = stream;
        video.current.srcObject = stream;
        await video.current.play();
        estado("ready", "Câmera pronta. Posicione o rosto.", "sucesso");
        agendar(1200);
      })
      .catch((erro) => estado("error", `Não foi possível acessar a câmera: ${erro.message}`, "erro"));
    return () => {
      r.parado = true;
      pausar();
      pararVoz();
      fluxo?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  return (
    <>
      <Topo>
        <button type="button" className="botao contorno" onClick={() => irPara("/")}>Voltar ao início</button>
      </Topo>
      <main className="centro topo-alinhado">
        <Etapas atual={etapa} />
        <canvas ref={canvas} hidden />

        <section className="cartao camera" hidden={etapa !== 1}>
          <h1>Registrar ponto</h1>
          <p className="suave">{DICAS[dica]}</p>
          <div className="palco">
            <video ref={video} autoPlay muted playsInline />
            <div className="oval" aria-hidden="true" />
          </div>
          <Aviso aviso={aviso} />
          {pessoa && (
            <div className="identidade" aria-live="polite">
              {pessoa.image && <img src={pessoa.image} alt="" />}
              <div>
                <strong>{pessoa.name || "Não reconhecido"}</strong>
                {pessoa.punch_type
                  ? <span className={classeDoTipo(pessoa.punch_type)}>{tipoDoPonto(pessoa.punch_type)}</span>
                  : <span className="suave">{pessoa.message}</span>}
              </div>
              {pessoa.confirmavel && (
                <div className="linha">
                  <button type="button" className="botao verde grande" disabled={confirmando} onClick={() => confirmar(true)}>Confirmar</button>
                  <button type="button" className="botao contorno grande" disabled={confirmando} onClick={() => confirmar(false)}>Cancelar</button>
                </div>
              )}
            </div>
          )}
        </section>

        {etapa === 2 && ponto && (
          <section className="cartao">
            <p className="confirmado">✓ {tipoDoPonto(ponto.tipo)} registrada para <strong>{ponto.nome}</strong></p>
            <h1>O que você vai fazer?</h1>
            <p className="suave">Espere a saudação terminar, fale a atividade e diga <strong>“salvar”</strong>. Para refazer, diga <strong>“apagar”</strong>.</p>
            <div className="microfone" aria-hidden="true">🎤</div>
            <div className="caixa"><span>Sua atividade</span><p>{atividade || "—"}</p></div>
            <div className="caixa"><span>Ouvindo agora</span><p>{ouvindo || "..."}</p></div>
            <Aviso aviso={avisoVoz} />
            <div className="linha">
              <button type="button" className="botao grande" onClick={() => emitir("force_save")}>Salvar agora</button>
              <button type="button" className="botao contorno grande" onClick={pular}>Pular</button>
            </div>
            <details>
              <summary>Opções avançadas</summary>
              <div className="linha">
                <input value={frase} placeholder="Frase para treinar (opcional)" onChange={(e) => setFrase(e.target.value)} />
                <button type="button" className="botao contorno" onClick={() => emitir("voice_train", { phrase: frase })}>Treinar voz</button>
              </div>
            </details>
          </section>
        )}

        {etapa === 3 && ponto && (
          <section className="cartao centralizado">
            <div className="sucesso-icone">✓</div>
            <h1>Tudo certo, {ponto.nome.split(" ")[0]}!</h1>
            {ponto.foto && <img className="foto" src={ponto.foto} alt="" />}
            <dl className="resumo">
              <div><dt>Registro</dt><dd><span className={classeDoTipo(ponto.tipo)}>{tipoDoPonto(ponto.tipo)}</span></dd></div>
              <div><dt>Data e hora</dt><dd>{ponto.hora.toLocaleString("pt-BR")}</dd></div>
              <div><dt>Atividade</dt><dd>{atividade || "Não informada"}</dd></div>
            </dl>
            <div className="linha">
              <button type="button" className="botao grande" onClick={() => window.location.reload()}>Novo registro</button>
              <button type="button" className="botao contorno grande" onClick={() => irPara("/")}>Concluir</button>
            </div>
          </section>
        )}
      </main>
    </>
  );
}
