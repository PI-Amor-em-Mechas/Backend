import { createRoot } from "react-dom/client";
import Admin from "./telas/Admin";
import Inicio from "./telas/Inicio";
import Login from "./telas/Login";
import Registro from "./telas/Registro";
import "./estilos.css";

const TELAS = {
  "/login": Login,
  "/": Inicio,
  "/recognition-window": Registro,
  "/register-window": Admin,
};

const Tela = TELAS[window.location.pathname] ?? Inicio;
createRoot(document.getElementById("root")).render(<Tela />);
