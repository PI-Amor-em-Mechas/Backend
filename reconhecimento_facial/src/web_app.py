"""Aplicacao Flask (app factory) + handlers SocketIO de voz.

Configure o banco e o servidor por variaveis de ambiente antes de executar
`python -m src.web_app`.
"""
from __future__ import annotations

import logging
import os
import socket
import threading
from datetime import datetime, timedelta, timezone

from flask import Flask, redirect, request, send_from_directory
from flask_socketio import SocketIO, disconnect as ws_disconnect, emit

from . import config
from . import db
from .security import PROFILE_ADMIN, current_profile
from .routes import auth as auth_bp
from .routes import employees as employees_bp
from .routes import lgpd as lgpd_bp
from .routes import recognition as recognition_bp
from .routes import tts as tts_bp
from .routes import voice_biometry as voice_biometry_bp
from .routes import voice_phrases as voice_phrases_bp
from .services.lgpd import apply_retention_policy
from .services.voice_engine import VoiceMatch, verify_speaker
from .voice.state import VoiceSession
from .voice.training import add_phrase, load_phrases
from .voice.vosk_engine import create_recognizer, feed_audio, finalize

LOGGER = logging.getLogger(__name__)

socketio: SocketIO | None = None

_voice_sessions: dict[str, VoiceSession] = {}

KEYWORD = "salvar"
# O reconhecedor costuma entender "salva" quando o R final nao e pronunciado.
KEYWORD_VARIANTS = {KEYWORD, "salva"}
CLEAR_KEYWORD = "apagar"
VOICE_NOT_AUTH_MSG = "Sessao de voz nao autenticada."
VOICE_BYTES_PER_SAMPLE = 2  # PCM16-LE mono


def _max_pcm_bytes() -> int:
    return int(
        config.VOICE_BIOMETRY_MAX_BUFFER_SECONDS
        * config.VOICE_SAMPLE_RATE
        * VOICE_BYTES_PER_SAMPLE
    )


def _append_pcm(session: VoiceSession, audio_bytes: bytes) -> None:
    session.pcm_buffer.extend(audio_bytes)
    cap = _max_pcm_bytes()
    if cap > 0 and len(session.pcm_buffer) > cap:
        # Mantem apenas a janela mais recente para evitar crescimento ilimitado.
        del session.pcm_buffer[: len(session.pcm_buffer) - cap]


def _reset_pcm(session: VoiceSession) -> None:
    session.pcm_buffer.clear()


def _verify_voice_biometry(session: VoiceSession) -> VoiceMatch | None:
    """Verifica o falante contra o voiceprint cadastrado do colaborador.

    Retorna None apenas em caso de erro inesperado (a sessao prossegue como
    se nao houvesse biometria; o erro e auditado).
    """
    try:
        return verify_speaker(
            employee_id=session.user_id,
            pcm_bytes=bytes(session.pcm_buffer),
            sample_rate=config.VOICE_SAMPLE_RATE,
        )
    except Exception as exc:
        LOGGER.exception("Falha na verificacao de biometria de voz: %s", exc)
        try:
            db.add_audit(
                actor=session.user_id,
                action="voice.biometry.error",
                target=session.user_id,
                details=str(exc)[:500],
            )
        except Exception:
            LOGGER.exception("Falha ao registrar audit de erro de biometria")
        return None


def _enforce_voice_biometry(session: VoiceSession) -> tuple[bool, dict]:
    """Aplica a politica de biometria de voz antes de persistir um comando.

    Retorna (autorizado, info) onde info contem score/threshold/reason.
    Quando VOICE_BIOMETRY_ENFORCE=False, o resultado e apenas auditado
    e o comando e sempre autorizado.
    """
    match = _verify_voice_biometry(session)
    if match is None:
        info = {"score": 0.0, "threshold": config.VOICE_BIOMETRY_THRESHOLD,
                "reason": "verification_error", "enrolled_samples": 0}
        return (not config.VOICE_BIOMETRY_ENFORCE), info

    info = {
        "score": round(match.score, 4),
        "threshold": match.threshold,
        "reason": match.reason,
        "enrolled_samples": match.enrolled_samples,
    }
    try:
        db.add_audit(
            actor=session.user_id,
            action="voice.biometry.verify",
            target=session.user_id,
            details=(
                f"matched={match.matched} score={info['score']} "
                f"th={info['threshold']} reason={info['reason']} "
                f"enrolled={info['enrolled_samples']}"
            ),
        )
    except Exception:
        LOGGER.exception("Falha ao registrar audit de biometria")

    if not config.VOICE_BIOMETRY_ENFORCE:
        return True, info
    return match.matched, info

def _configure_logging() -> None:
    level = getattr(logging, config.LOG_LEVEL.upper(), logging.INFO)
    logging.basicConfig(
        level=level,
        format="%(asctime)s [%(levelname)s] %(name)s - %(message)s",
    )

def _preload_models() -> None:
    if not config.PRELOAD_MODELS:
        LOGGER.info("Preload de modelos desativado por configuracao.")
        return

    LOGGER.info("Pre-carregando modelos de reconhecimento...")
    try:
        from .services.face_engine import warm_up_models as warm_up_face_models

        warm_up_face_models()
        LOGGER.info("Modelos faciais prontos.")
    except Exception:
        LOGGER.exception("Falha ao pre-carregar modelos faciais")

    try:
        from .voice.vosk_engine import get_model as warm_up_vosk_model

        warm_up_vosk_model()
        LOGGER.info("Modelo de voz Vosk pronto.")
    except Exception:
        LOGGER.exception("Falha ao pre-carregar modelo Vosk")

    if config.PRELOAD_VOICE_BIOMETRY_ENCODER:
        try:
            from .services.voice_engine import warm_up_encoder

            warm_up_encoder()
            LOGGER.info("Encoder de biometria de voz pronto.")
        except Exception:
            LOGGER.exception("Falha ao pre-carregar encoder de biometria de voz")

def _register_react_ui(app: Flask) -> None:
    """Serve as telas em React (web/) no lugar dos templates antigos.

    Defina PONTO_UI=classico para voltar as telas antigas. As regras de acesso
    sao as mesmas das rotas originais.
    """
    pages = {"/", "/login", "/recognition-window", "/register-window"}
    build_dir = os.path.join(app.static_folder or "", "app")
    if os.getenv("PONTO_UI", "").strip().lower() == "classico":
        return

    @app.before_request
    def _serve_react():
        if request.method != "GET" or request.path not in pages:
            return None
        if not os.path.isfile(os.path.join(build_dir, "index.html")):
            return None
        profile = current_profile()
        if request.path == "/login":
            if profile is not None:
                return redirect("/")
        elif profile is None:
            return redirect("/login")
        elif request.path == "/register-window" and profile != PROFILE_ADMIN:
            return redirect("/")
        return send_from_directory(build_dir, "index.html", max_age=0)

def create_app() -> tuple[Flask, SocketIO]:
    global socketio

    app = Flask(
        __name__,
        template_folder="templates",
        static_folder="static",
    )
    app.config["SECRET_KEY"] = config.load_or_create_secret_key()

    app.config.update(
        SESSION_COOKIE_HTTPONLY=True,
        SESSION_COOKIE_SAMESITE="Lax",
    )

    app.register_blueprint(auth_bp.bp)
    app.register_blueprint(employees_bp.bp)
    app.register_blueprint(recognition_bp.bp)
    app.register_blueprint(voice_phrases_bp.bp)
    app.register_blueprint(voice_biometry_bp.bp)
    app.register_blueprint(lgpd_bp.bp)
    app.register_blueprint(tts_bp.bp)

    async_mode = "gevent"
    try:
        import gevent  # type: ignore # noqa: F401
    except Exception:
        async_mode = "threading"

    socketio = SocketIO(
        app,
        async_mode=async_mode,
        ping_interval=25,
        ping_timeout=60,
        cors_allowed_origins=[],
    )

    _register_voice_handlers(socketio)
    _register_react_ui(app)
    return app, socketio

def _build_voice_recognizer():
    return create_recognizer(
        sample_rate=config.VOICE_SAMPLE_RATE,
        phrases=load_phrases(),
    )

def _cleanup_voice_auth() -> None:
    auth_lock, auth_map = recognition_bp.get_voice_auth_state()
    expiry = datetime.now(timezone.utc) - timedelta(minutes=10)
    with auth_lock:
        expired = [t for t, v in auth_map.items() if v["created_at"] < expiry]
        for t in expired:
            auth_map.pop(t, None)

def _check_and_clear(session: VoiceSession, new_text: str) -> bool:
    """Se a frase termina com a palavra-chave de limpar, descarta o texto."""
    stripped = new_text.strip()
    if not stripped.endswith(CLEAR_KEYWORD):
        return False
    session.accumulated_text = ""
    session.partial_text = ""
    _reset_pcm(session)
    return True


def _check_and_save(session: VoiceSession, new_text: str) -> dict | None:
    stripped = new_text.strip()
    words = stripped.split()
    if not words or words[-1].lower() not in KEYWORD_VARIANTS:
        return None
    text_part = " ".join(words[:-1])
    combined = (
        (session.accumulated_text + " " + text_part).strip()
        if session.accumulated_text
        else text_part
    )
    if not combined:
        session.accumulated_text = ""
        session.partial_text = ""
        _reset_pcm(session)
        return {"empty": True}

    authorized, biometry = _enforce_voice_biometry(session)
    if not authorized:
        # Mantem o texto acumulado; usuario pode tentar de novo (a fala
        # pode ter sido curta ou ruidosa). Apenas reseta o buffer PCM.
        _reset_pcm(session)
        return {"rejected": True, "biometry": biometry}

    cmd_id = db.add_voice_command(session.user_id, combined)
    add_phrase(combined)
    session.accumulated_text = ""
    session.partial_text = ""
    _reset_pcm(session)
    return {"id": cmd_id, "text": combined, "empty": False, "biometry": biometry}

def _emit_partial(session: VoiceSession, partial: str = "") -> None:
    emit("voice_partial", {
        "accumulated": session.accumulated_text,
        "partial": partial,
    })

def _accumulate(session: VoiceSession, text: str) -> None:
    stripped = text.strip()
    if not stripped:
        return
    session.accumulated_text = (
        (session.accumulated_text + " " + stripped).strip()
        if session.accumulated_text
        else stripped
    )

def _register_voice_handlers(sio: SocketIO) -> None:
    @sio.on("voice_auth")
    def handle_voice_auth(data):
        _cleanup_voice_auth()
        token = data.get("token") if isinstance(data, dict) else None
        if not token:
            emit("voice_error", {"message": "Token de voz ausente."})
            ws_disconnect()
            return

        auth_lock, auth_map = recognition_bp.get_voice_auth_state()
        with auth_lock:
            auth = auth_map.get(token)

        if not auth:
            emit("voice_error", {"message": "Token de voz invalido ou expirado."})
            ws_disconnect()
            return

        sid = request.sid  # type: ignore[attr-defined]
        _voice_sessions.pop(sid, None)
        phrases = load_phrases()
        voice_enrolled = db.count_voice_embeddings(auth["employee_id"])
        LOGGER.info(
            "Voice session started for user %s (sid=%s) — grammar: %d phrases, voiceprints: %d",
            auth["employee_id"], sid, len(phrases), voice_enrolled,
        )
        _voice_sessions[sid] = VoiceSession(
            user_id=auth["employee_id"],
            user_name=auth["name"],
            recognizer=_build_voice_recognizer(),
        )
        emit("voice_ready", {
            "message": "Pronto para receber audio.",
            "phrases": len(phrases),
            "voice_enrolled": voice_enrolled,
            "biometry_enforced": config.VOICE_BIOMETRY_ENFORCE,
        })

    @sio.on("audio_chunk")
    def handle_audio_chunk(data):
        try:
            sid = request.sid  # type: ignore[attr-defined]
            session = _voice_sessions.get(sid)
            if not session:
                emit("voice_error", {"message": VOICE_NOT_AUTH_MSG})
                return

            if isinstance(data, (bytes, bytearray, memoryview)):
                audio_bytes = bytes(data)
            elif isinstance(data, list):
                audio_bytes = bytes(data)
            else:
                emit("voice_error", {"message": "Formato de audio invalido."})
                return

            if not audio_bytes:
                return

            _append_pcm(session, audio_bytes)

            final_text, partial_text = feed_audio(session.recognizer, audio_bytes)

            if final_text is not None:
                if _check_and_clear(session, final_text):
                    emit("voice_cleared", {"message": "Mensagem apagada."})
                    _emit_partial(session)
                    return
                result = _check_and_save(session, final_text)
                if result and result.get("empty"):
                    emit("voice_error", {"message": "Nada para salvar (texto vazio)."})
                elif result and result.get("rejected"):
                    emit("voice_rejected", {
                        "message": (
                            "Identidade da voz nao confere com o cadastro. "
                            "Comando nao salvo."
                        ),
                        "biometry": result.get("biometry", {}),
                    })
                elif result:
                    emit("voice_saved", {
                        "message": "Comando salvo com sucesso.",
                        "text": result["text"],
                        "id": result["id"],
                        "biometry": result.get("biometry", {}),
                    })
                else:
                    _accumulate(session, final_text)
                _emit_partial(session)
                return

            if partial_text is not None:
                session.partial_text = partial_text
                _emit_partial(session, partial_text)
        except Exception as exc:
            LOGGER.exception("Falha ao processar audio_chunk: %s", exc)
            emit("voice_error", {"message": "Erro ao processar audio de voz."})

    @sio.on("force_save")
    def handle_force_save():
        sid = request.sid  # type: ignore[attr-defined]
        session = _voice_sessions.get(sid)
        if not session:
            emit("voice_error", {"message": VOICE_NOT_AUTH_MSG})
            return

        remaining = finalize(session.recognizer).strip()
        if remaining.endswith(KEYWORD):
            remaining = remaining[: -len(KEYWORD)].strip()

        combined = (
            (session.accumulated_text + " " + remaining).strip()
            if session.accumulated_text
            else remaining
        )

        if not combined:
            emit("voice_error", {"message": "Nada para salvar (texto vazio)."})
            session.recognizer = _build_voice_recognizer()
            _reset_pcm(session)
            return

        authorized, biometry = _enforce_voice_biometry(session)
        if not authorized:
            _reset_pcm(session)
            session.recognizer = _build_voice_recognizer()
            emit("voice_rejected", {
                "message": (
                    "Identidade da voz nao confere com o cadastro. "
                    "Comando nao salvo."
                ),
                "biometry": biometry,
            })
            return

        cmd_id = db.add_voice_command(session.user_id, combined)
        add_phrase(combined)
        session.accumulated_text = ""
        session.partial_text = ""
        _reset_pcm(session)
        session.recognizer = _build_voice_recognizer()

        emit("voice_saved", {
            "message": "Comando salvo com sucesso.",
            "text": combined,
            "id": cmd_id,
            "biometry": biometry,
        })

    @sio.on("voice_train")
    def handle_voice_train(data):
        sid = request.sid  # type: ignore[attr-defined]
        session = _voice_sessions.get(sid)
        if not session:
            emit("voice_error", {"message": VOICE_NOT_AUTH_MSG})
            return
        phrase = ""
        if isinstance(data, dict):
            phrase = str(data.get("phrase", "")).strip()
        if not phrase:
            phrase = session.accumulated_text.strip()
        if not phrase:
            emit("voice_error", {"message": "Informe uma frase para treinar."})
            return
        phrases = add_phrase(phrase)
        session.recognizer = create_recognizer(
            sample_rate=config.VOICE_SAMPLE_RATE, phrases=phrases,
        )
        session.partial_text = ""
        emit("voice_trained", {
            "message": "Treino de voz atualizado com sucesso.",
            "phrase": phrase,
            "phrases": len(phrases),
        })

    @sio.on("disconnect")
    def handle_disconnect():
        sid = request.sid  # type: ignore[attr-defined]
        session = _voice_sessions.pop(sid, None)
        if session:
            LOGGER.info("Voice session ended for user %s (sid=%s)", session.user_id, sid)

def _start_retention_scheduler() -> None:
    """Dispara retencao a cada 6h em uma thread daemon."""
    def _loop():
        interval = 6 * 60 * 60
        while True:
            try:
                apply_retention_policy()
            except Exception:
                LOGGER.exception("Falha ao aplicar retencao periodica")
            threading.Event().wait(interval)

    thread = threading.Thread(target=_loop, name="lgpd-retention", daemon=True)
    thread.start()

def _resolve_bind_config() -> tuple[str, int]:
    host = os.getenv("HOST", "127.0.0.1").strip() or "127.0.0.1"
    if host == "127.0.0.0":
        raise SystemExit(
            "HOST=127.0.0.0 nao e um endereco valido para iniciar o servidor. "
            "Use HOST=127.0.0.1 para acesso local ou HOST=0.0.0.0 para aceitar conexoes da rede."
        )

    try:
        port = int(os.getenv("PORT", "5000"))
    except ValueError:
        raise SystemExit("PORT invalida. Use um numero inteiro, ex: PORT=5000")

    return host, port

def _ensure_port_available(host: str, port: int) -> int:
    auto_port_fallback = os.getenv("AUTO_PORT_FALLBACK", "false").lower() in {
        "1", "true", "yes",
    }

    if auto_port_fallback:
        max_tries = 20
        tries = 0
        while True:
            with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
                sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
                if sock.connect_ex((host, port)) != 0:
                    return port
            tries += 1
            if tries >= max_tries:
                raise SystemExit("Nao foi possivel encontrar porta livre para iniciar o servidor")
            LOGGER.warning("Porta %s em uso. Tentando %s...", port, port + 1)
            port += 1

    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        if sock.connect_ex((host, port)) == 0:
            raise SystemExit(
                f"Porta {port} em uso em {host}. "
                "Libere a porta ou ajuste HOST/PORT antes de iniciar."
            )
    return port

def main() -> None:
    _configure_logging()
    host, port = _resolve_bind_config()
    port = _ensure_port_available(host, port)

    config.ensure_directories()
    db.init_db()

    if not config.ADMIN_PROFILE_PASSWORD:
        LOGGER.warning(
            "ADMIN_PROFILE_PASSWORD nao definido. Login admin esta desabilitado. "
            "Defina a variavel de ambiente ADMIN_PROFILE_PASSWORD."
        )

    _preload_models()

    app, sio = create_app()

    try:
        apply_retention_policy()
    except Exception:
        LOGGER.exception("Falha ao aplicar politica de retencao LGPD no boot")
    _start_retention_scheduler()

    LOGGER.info("SocketIO async_mode: %s", sio.async_mode)

    LOGGER.info("Servidor iniciando em http://%s:%s", host, port)
    sio.run(app, host=host, port=port, debug=False, allow_unsafe_werkzeug=True)

if __name__ == "__main__":
    main()
