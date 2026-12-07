import { useEffect, useState } from "react";
import logo from "../assets/logo.png";
import { Aviso, api, irPara } from "../util";

export default function Login() {
  const [perfil, setPerfil] = useState("default");
  const [senha, setSenha] = useState("");
  const [aviso, setAviso] = useState(null);
  const [privacidade, setPrivacidade] = useState(null);

  useEffect(() => {
    api("/me").then(({ dados }) => { if (dados.profile) irPara("/"); }).catch(() => {});
  }, []);

  async function entrar(evento) {
    evento.preventDefault();
    if (perfil === "admin" && !senha) {
      setAviso({ texto: "Informe a senha do administrador.", tipo: "alerta" });
      return;
    }
    try {
      const { ok, dados } = await api("/set-profile", { profile: perfil, password: perfil === "admin" ? senha : "" });
      if (!ok || dados.status !== "ok") {
        setAviso({ texto: dados.message || "Falha ao autenticar.", tipo: "erro" });
        return;
      }
      irPara("/");
    } catch (erro) {
      setAviso({ texto: `Erro de conexão: ${erro.message}`, tipo: "erro" });
    }
  }

  async function verPrivacidade() {
    try {
      const { dados } = await api("/lgpd/privacy-notice");
      if (dados.status === "ok") setPrivacidade(dados);
    } catch { /* aviso indisponivel */ }
  }

  return (
    <main className="centro">
      <form className="cartao estreito" onSubmit={entrar}>
        <img className="logo-grande" src={logo} alt="Instituto Amor em Mechas" />
        <h1>Ponto das Madrinhas</h1>
        <p className="suave">Escolha como deseja entrar</p>
        <div className="abas">
          {[["default", "Voluntária"], ["admin", "Administração"]].map(([valor, nome]) => (
            <button key={valor} type="button" aria-pressed={perfil === valor} className={perfil === valor ? "ativa" : ""}
              onClick={() => { setPerfil(valor); setSenha(""); setAviso(null); }}>{nome}</button>
          ))}
        </div>
        {perfil === "admin" && (
          <input type="password" maxLength={120} placeholder="Senha do administrador" autoFocus
            value={senha} onChange={(e) => setSenha(e.target.value)} />
        )}
        <button type="submit" className="botao grande">Entrar</button>
        <Aviso aviso={aviso} />
        <button type="button" className="link" onClick={verPrivacidade}>Aviso de privacidade (LGPD)</button>
        {privacidade && (
          <div className="privacidade">
            <strong>Aviso de privacidade (v{privacidade.version})</strong>
            <p>{privacidade.text}</p>
            <p>Retenção de imagens: {privacidade.retention_days} dias.</p>
            <button type="button" className="link" onClick={() => setPrivacidade(null)}>Fechar</button>
          </div>
        )}
      </form>
    </main>
  );
}
