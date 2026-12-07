import { useEffect, useState } from "react";
import { Topo, api, irPara, sair } from "../util";

export default function Inicio() {
  const [perfil, setPerfil] = useState(null);

  useEffect(() => {
    api("/me")
      .then(({ dados }) => (dados.profile ? setPerfil(dados.profile) : irPara("/login")))
      .catch(() => irPara("/login"));
  }, []);

  return (
    <>
      <Topo>
        {perfil && <span className="selo">{perfil === "admin" ? "Administração" : "Voluntária"}</span>}
        <button type="button" className="botao contorno" onClick={sair}>Sair</button>
      </Topo>
      <main className="centro">
        <section className="cartao largo">
          <h1>Olá! Vamos registrar seu ponto?</h1>
          <p className="suave">É rápido: o sistema reconhece seu rosto e você conta, por voz, o que vai fazer.</p>
          <ol className="passos">
            <li><b>1</b><strong>Olhe</strong><span>para a câmera</span></li>
            <li><b>2</b><strong>Confirme</strong><span>entrada ou saída</span></li>
            <li><b>3</b><strong>Fale</strong><span>sua atividade</span></li>
          </ol>
          <button type="button" className="botao grande" onClick={() => irPara("/recognition-window")}>Registrar ponto</button>
          {perfil === "admin" && (
            <button type="button" className="botao contorno grande" onClick={() => irPara("/register-window")}>
              Cadastrar e gerenciar pessoas
            </button>
          )}
        </section>
      </main>
    </>
  );
}
