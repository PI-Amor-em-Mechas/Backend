import { useEffect, useRef, useState } from "react";
import { Aviso, Topo, api, irPara } from "../util";

const SEGUNDOS_VOZ = 5;

async function gravarVoz(segundos) {
  const audio = new AudioContext({ sampleRate: 16000 });
  if (audio.state === "suspended") await audio.resume();
  const fluxo = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
  try {
    await audio.audioWorklet.addModule("/static/audio-processor.js");
    const origem = audio.createMediaStreamSource(fluxo);
    const processador = new AudioWorkletNode(audio, "pcm16-processor");
    const partes = [];
    processador.port.onmessage = (e) => partes.push(new Uint8Array(e.data));
    origem.connect(processador);
    await new Promise((fim) => setTimeout(fim, segundos * 1000));
    origem.disconnect();
    processador.disconnect();
    let binario = "";
    for (const parte of partes) for (const byte of parte) binario += String.fromCharCode(byte);
    return btoa(binario);
  } finally {
    fluxo.getTracks().forEach((t) => t.stop());
    await audio.close();
  }
}

function Pessoa({ pessoa, minimo, recarregar, avisar }) {
  const [nome, setNome] = useState(pessoa.name);
  const [gravando, setGravando] = useState(false);

  async function acao(url, corpo, esperado) {
    try {
      const { ok, dados } = await api(url, corpo);
      const certo = ok && dados.status === esperado;
      avisar({ texto: dados.message || (certo ? "Feito." : "Não foi possível concluir."), tipo: certo ? "sucesso" : "erro" });
      if (certo) recarregar();
    } catch (erro) {
      avisar({ texto: erro.message, tipo: "erro" });
    }
  }

  async function amostra() {
    setGravando(true);
    avisar({ texto: `Fale agora! Gravando por ${SEGUNDOS_VOZ} segundos...`, tipo: "alerta" });
    try {
      const pcm = await gravarVoz(SEGUNDOS_VOZ);
      if (pcm) await acao("/voice-biometry/enroll", { employee_id: pessoa.id, pcm_base64: pcm }, "enrolled");
      else avisar({ texto: "Falha ao capturar áudio.", tipo: "erro" });
    } catch (erro) {
      avisar({ texto: `Erro ao gravar voz: ${erro.message}`, tipo: "erro" });
    } finally {
      setGravando(false);
    }
  }

  function salvarNome() {
    if (!nome.trim()) avisar({ texto: "Informe um nome válido.", tipo: "alerta" });
    else acao("/employees/update", { employee_id: pessoa.id, employee_name: nome.trim() }, "updated");
  }

  function limparVoz() {
    if (window.confirm(`Remover todas as amostras de voz? Será preciso gravar pelo menos ${minimo} de novo.`)) {
      acao("/voice-biometry/clear", { employee_id: pessoa.id }, "cleared");
    }
  }

  function excluir() {
    if (window.confirm("LGPD: excluir remove as amostras biométricas e imagens de ponto, revoga o consentimento e anonimiza o histórico. Continuar?")) {
      acao("/employees/delete", { employee_id: pessoa.id }, "deleted");
    }
  }

  return (
    <li className="pessoa">
      <div className="pessoa-dados">
        <strong>{pessoa.name}</strong>
        <span className="suave">
          ID {pessoa.id} · {pessoa.sample_count} fotos · voz {pessoa.voiceprint_count || 0}/{pessoa.voiceprint_min_samples || minimo}
          {pessoa.voiceprint_ready ? " (pronta)" : ""}
        </span>
      </div>
      <details>
        <summary>Gerenciar</summary>
        <div className="linha">
          <input value={nome} maxLength={120} onChange={(e) => setNome(e.target.value)} />
          <button type="button" className="botao contorno" onClick={salvarNome}>Salvar nome</button>
        </div>
        <div className="linha">
          <button type="button" className="botao contorno" disabled={gravando} onClick={amostra}>{gravando ? "Gravando..." : "Gravar voz"}</button>
          <button type="button" className="botao contorno" onClick={limparVoz}>Limpar voz</button>
          <button type="button" className="botao contorno" onClick={() => window.open(`/lgpd/export/${encodeURIComponent(pessoa.id)}`, "_blank")}>Exportar dados (LGPD)</button>
          <button type="button" className="botao perigo" onClick={excluir}>Excluir</button>
        </div>
      </details>
    </li>
  );
}

export default function Admin() {
  const video = useRef(null);
  const arquivo = useRef(null);
  const [aba, setAba] = useState("cadastro");
  const [id, setId] = useState("");
  const [nome, setNome] = useState("");
  const [fotos, setFotos] = useState([]);
  const [consentiu, setConsentiu] = useState(false);
  const [privacidade, setPrivacidade] = useState(null);
  const [aviso, setAviso] = useState({ texto: "Inicializando câmera...", tipo: "info" });
  const [enviando, setEnviando] = useState(false);
  const [pessoas, setPessoas] = useState([]);
  const [minimo, setMinimo] = useState(3);
  const [avisoPessoas, setAvisoPessoas] = useState(null);
  const [frases, setFrases] = useState([]);
  const [busca, setBusca] = useState("");
  const [frase, setFrase] = useState("");
  const [lote, setLote] = useState("");
  const [avisoFrases, setAvisoFrases] = useState(null);

  async function carregarPessoas() {
    try {
      const { ok, dados } = await api("/employees");
      if (!ok || dados.status !== "ok") {
        setAvisoPessoas({ texto: dados.message || "Não foi possível carregar.", tipo: "erro" });
        return;
      }
      setPessoas(dados.employees || []);
      setMinimo(Number(dados.voice_biometry?.min_samples || 3));
    } catch (erro) {
      setAvisoPessoas({ texto: erro.message, tipo: "erro" });
    }
  }

  async function frasesAcao(url, corpo) {
    try {
      const { ok, dados } = await api(url, corpo);
      if (!ok || dados.status !== "ok") {
        setAvisoFrases({ texto: dados.message || "Falha ao atualizar frases.", tipo: "erro" });
        return false;
      }
      setFrases(dados.phrases || []);
      setAvisoFrases(dados.message ? { texto: dados.message, tipo: "sucesso" } : null);
      return true;
    } catch (erro) {
      setAvisoFrases({ texto: erro.message, tipo: "erro" });
      return false;
    }
  }

  useEffect(() => {
    let fluxo = null;
    navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } } })
      .then(async (stream) => {
        fluxo = stream;
        video.current.srcObject = stream;
        await video.current.play();
        setAviso({ texto: "Câmera pronta. Tire ao menos 3 fotos.", tipo: "sucesso" });
      })
      .catch((erro) => setAviso({ texto: `Não foi possível acessar a câmera: ${erro.message}`, tipo: "erro" }));
    carregarPessoas();
    frasesAcao("/voice-phrases");
    api("/lgpd/privacy-notice").then(({ dados }) => { if (dados.status === "ok") setPrivacidade(dados); }).catch(() => {});
    return () => fluxo?.getTracks().forEach((t) => t.stop());
  }, []);

  function capturar() {
    const v = video.current;
    if (!v?.videoWidth) {
      setAviso({ texto: "A câmera ainda não está pronta.", tipo: "alerta" });
      return;
    }
    const tela = document.createElement("canvas");
    tela.width = v.videoWidth;
    tela.height = v.videoHeight;
    tela.getContext("2d").drawImage(v, 0, 0);
    setFotos((atuais) => [...atuais, tela.toDataURL("image/jpeg", 0.95)]);
    setAviso({ texto: `Foto capturada. Total: ${fotos.length + 1}.`, tipo: "sucesso" });
  }

  function faltando() {
    if (!id.trim() || !nome.trim()) return "Preencha ID e nome da pessoa.";
    if (fotos.length === 0) return "Tire pelo menos uma foto.";
    if (!consentiu) return "Confirme o consentimento LGPD antes de cadastrar.";
    return "";
  }

  async function cadastrar() {
    const falta = faltando();
    if (falta) {
      setAviso({ texto: falta, tipo: "alerta" });
      return;
    }
    setEnviando(true);
    setAviso({ texto: "Cadastrando pessoa...", tipo: "info" });
    try {
      const { ok, dados } = await api("/register-person", { employee_id: id.trim(), employee_name: nome.trim(), images: fotos, consent: true });
      if (ok && dados.status === "registered") {
        setAviso({ texto: dados.message, tipo: "sucesso" });
        setFotos([]);
        setId("");
        setNome("");
        setConsentiu(false);
        carregarPessoas();
      } else {
        setAviso({ texto: dados.message || "Falha ao cadastrar.", tipo: "erro" });
      }
    } catch (erro) {
      setAviso({ texto: `Erro no cadastro: ${erro.message}`, tipo: "erro" });
    } finally {
      setEnviando(false);
    }
  }

  async function adicionar() {
    if (!frase.trim()) setAvisoFrases({ texto: "Informe uma frase.", tipo: "alerta" });
    else if (await frasesAcao("/voice-phrases/add", { phrase: frase.trim() })) setFrase("");
  }

  async function treinarLote() {
    if (!lote.trim()) setAvisoFrases({ texto: "Informe frases em lote.", tipo: "alerta" });
    else if (await frasesAcao("/voice-phrases/bulk", { text: lote.trim() })) setLote("");
  }

  async function importar() {
    const selecionado = arquivo.current?.files?.[0];
    if (!selecionado) {
      setAvisoFrases({ texto: "Selecione um arquivo JSON.", tipo: "alerta" });
      return;
    }
    const formulario = new FormData();
    formulario.append("file", selecionado);
    if (await frasesAcao("/voice-phrases/import-json", formulario)) arquivo.current.value = "";
  }

  function remover(item) {
    if (window.confirm("Remover esta frase do treino de voz?")) frasesAcao("/voice-phrases/remove", { phrase: item });
  }

  const filtradas = frases.filter((item) => item.toLowerCase().includes(busca.toLowerCase()));

  return (
    <>
      <Topo>
        <button type="button" className="botao contorno" onClick={() => irPara("/")}>Voltar ao início</button>
      </Topo>
      <main className="centro topo-alinhado">
        <nav className="abas largas">
          {[["cadastro", "Cadastrar pessoa"], ["pessoas", `Pessoas (${pessoas.length})`], ["frases", "Frases de voz"]].map(([valor, texto]) => (
            <button key={valor} type="button" className={aba === valor ? "ativa" : ""} onClick={() => setAba(valor)}>{texto}</button>
          ))}
        </nav>

        <section className="cartao camera" hidden={aba !== "cadastro"}>
          <h1>Cadastrar pessoa</h1>
          <div className="linha">
            <label>ID da pessoa<input value={id} maxLength={60} placeholder="Ex.: 123" onChange={(e) => setId(e.target.value)} /></label>
            <label>Nome da pessoa<input value={nome} maxLength={120} placeholder="Ex.: Maria Silva" onChange={(e) => setNome(e.target.value)} /></label>
          </div>
          <div className="palco">
            <video ref={video} autoPlay muted playsInline />
            <div className="oval" aria-hidden="true" />
          </div>
          <button type="button" className="botao contorno" onClick={capturar}>Tirar foto ({fotos.length})</button>
          {fotos.length > 0 && (
            <div className="fotos">
              {fotos.map((foto, indice) => (
                <button key={`${indice}-${foto.length}`} type="button" title="Remover foto" onClick={() => setFotos((atuais) => atuais.filter((_, i) => i !== indice))}>
                  <img src={foto} alt={`Foto ${indice + 1}`} /><span>×</span>
                </button>
              ))}
            </div>
          )}
          {privacidade && (
            <details className="privacidade">
              <summary>Aviso de privacidade (v{privacidade.version})</summary>
              <p>{privacidade.text}</p>
              <p>Retenção de imagens: {privacidade.retention_days} dias.</p>
            </details>
          )}
          <label className="consentimento">
            <input type="checkbox" checked={consentiu} onChange={(e) => setConsentiu(e.target.checked)} />
            <span>Declaro ter lido o aviso de privacidade e <strong>autorizo o tratamento dos dados biométricos</strong> desta pessoa para controle de ponto, conforme a LGPD (Lei 13.709/2018). O consentimento pode ser revogado a qualquer momento.</span>
          </label>
          <button type="button" className="botao" disabled={enviando} onClick={cadastrar}>{enviando ? "Cadastrando..." : "Cadastrar pessoa"}</button>
          <Aviso aviso={aviso} />
        </section>

        {aba === "pessoas" && (
          <section className="cartao largo">
            <h1>Pessoas cadastradas</h1>
            <Aviso aviso={avisoPessoas} />
            {pessoas.length === 0 && <p className="suave">Nenhuma pessoa cadastrada.</p>}
            <ul className="lista">
              {pessoas.map((pessoa) => (
                <Pessoa key={`${pessoa.id}-${pessoa.name}`} pessoa={pessoa} minimo={minimo} recarregar={carregarPessoas} avisar={setAvisoPessoas} />
              ))}
            </ul>
          </section>
        )}

        {aba === "frases" && (
          <section className="cartao largo">
            <h1>Frases de voz ({frases.length})</h1>
            <p className="suave">O reconhecimento entende as frases desta lista.</p>
            <div className="linha">
              <input value={frase} maxLength={200} placeholder="Nova frase" onChange={(e) => setFrase(e.target.value)} />
              <button type="button" className="botao" onClick={adicionar}>Adicionar</button>
            </div>
            <Aviso aviso={avisoFrases} />
            <details>
              <summary>Treino em lote, importar e exportar</summary>
              <textarea rows={4} value={lote} placeholder="Uma frase por linha" onChange={(e) => setLote(e.target.value)} />
              <button type="button" className="botao contorno" onClick={treinarLote}>Treinar em lote</button>
              <div className="linha">
                <input ref={arquivo} type="file" accept="application/json,.json" />
                <button type="button" className="botao contorno" onClick={importar}>Importar JSON</button>
                <button type="button" className="botao contorno" onClick={() => window.open("/voice-phrases/export-json", "_blank")}>Exportar JSON</button>
              </div>
            </details>
            <input type="search" value={busca} placeholder="Buscar frase..." onChange={(e) => setBusca(e.target.value)} />
            <ul className="lista">
              {filtradas.slice(0, 50).map((item) => (
                <li key={item} className="pessoa linha-frase">
                  <span>{item}</span>
                  <button type="button" className="link" onClick={() => remover(item)}>Remover</button>
                </li>
              ))}
            </ul>
            {filtradas.length > 50 && <p className="suave">Mostrando 50 de {filtradas.length}. Use a busca.</p>}
          </section>
        )}
      </main>
    </>
  );
}
