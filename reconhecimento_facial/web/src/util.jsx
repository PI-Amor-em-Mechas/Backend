import logo from "./assets/logo.png";

export const irPara = (caminho) => window.location.assign(caminho);

export async function api(url, corpo) {
  let opcoes = {};
  if (corpo instanceof FormData) {
    opcoes = { method: "POST", body: corpo };
  } else if (corpo !== undefined) {
    opcoes = { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) };
  }
  const resposta = await fetch(url, opcoes);
  const dados = await resposta.json();
  return { ok: resposta.ok, dados };
}

export async function sair() {
  try { await api("/logout", {}); } catch { /* volta ao login mesmo assim */ }
  irPara("/login");
}

export function Topo({ children }) {
  return (
    <header className="topo">
      <button type="button" className="marca" onClick={() => irPara("/")}>
        <img src={logo} alt="Instituto Amor em Mechas" />
        <span>Ponto das Madrinhas</span>
      </button>
      <div className="topo-acoes">{children}</div>
    </header>
  );
}

export function Aviso({ aviso }) {
  if (!aviso?.texto) return null;
  return <p className={`aviso ${aviso.tipo ?? "info"}`} role="status">{aviso.texto}</p>;
}

export function Etapas({ atual }) {
  return (
    <ol className="etapas" aria-label={`Etapa ${atual} de 3`}>
      {["Rosto", "Atividade", "Resumo"].map((nome, indice) => {
        const numero = indice + 1;
        let estado = "";
        if (numero < atual) estado = "feita";
        if (numero === atual) estado = "atual";
        return <li key={nome} className={estado}><b>{numero < atual ? "✓" : numero}</b>{nome}</li>;
      })}
    </ol>
  );
}
