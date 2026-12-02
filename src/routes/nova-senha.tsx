import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowRight, Eye, EyeOff, Lock } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Session } from "@supabase/supabase-js";
import { toast } from "@/lib/toast";

import { AuthField, AuthPending, AuthShell } from "@/components/auth/auth-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { supabase } from "@/integrations/supabase/client";
import {
  capturePasswordLink,
  contaDeConvite,
  forgetLinkType,
  resolvePasswordLink,
  type PasswordLinkType,
} from "@/lib/password-link";

/** Lê o tipo do link no endereço de agora (ou o que já ficou guardado nesta aba). */
function captureLink(): PasswordLinkType | null {
  if (typeof window === "undefined") return null;
  return capturePasswordLink(window.location, window.sessionStorage, Date.now());
}

export const Route = createFileRoute("/nova-senha")({
  // a sessão do link só existe no navegador (ver routes/login.tsx)
  ssr: false,
  pendingComponent: AuthPending,
  // Recuperação e convite chegam com `#...&type=recovery|invite`, e o cliente
  // do Auth apaga o hash assim que cria a sessão. O tipo é capturado aqui,
  // antes de a tela montar, para a tela não depender de ganhar essa corrida.
  beforeLoad: () => {
    captureLink();
  },
  component: NovaSenhaPage,
});

type LinkState = "checking" | "ready" | "invalid";

function NovaSenhaPage() {
  const navigate = useNavigate();
  const [linkState, setLinkState] = useState<LinkState>("checking");
  // convite: "Crie sua senha" e a pessoa segue logada; recuperação: senha nova e login
  const [mode, setMode] = useState<PasswordLinkType>("recovery");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [confirmationError, setConfirmationError] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmation, setShowConfirmation] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const passwordInputRef = useRef<HTMLInputElement>(null);
  const confirmationInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    let recoveryEvent = false;
    // lido ANTES de esperar a sessão: depois dela o hash já foi apagado
    const linkType = captureLink();
    if (linkType) setMode(linkType);

    const decide = (session: Session | null) => {
      if (!active) return;
      const decision = resolvePasswordLink({
        hasSession: Boolean(session),
        linkType,
        recoveryEvent,
        // convite novo chega como recuperação: a marca da conta diz que é convite
        conviteNaConta: contaDeConvite(session?.user.user_metadata),
      });
      setMode(decision.mode);
      setLinkState(decision.state);
    };

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY") recoveryEvent = true;
      // SIGNED_IN é o evento do convite; os dois chegam depois da sessão criada
      if (event === "PASSWORD_RECOVERY" || event === "SIGNED_IN" || event === "INITIAL_SESSION") {
        if (session) decide(session);
      }
    });

    void supabase.auth.getSession().then(({ data }) => decide(data.session));

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  const convite = mode === "invite";

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;

    const nextPasswordError = validarSenha(password);
    const nextConfirmationError = !confirmation
      ? "Confirme a senha."
      : confirmation !== password
        ? "As senhas não coincidem."
        : "";
    setPasswordError(nextPasswordError);
    setConfirmationError(nextConfirmationError);

    if (nextPasswordError || nextConfirmationError) {
      if (nextPasswordError) passwordInputRef.current?.focus();
      else confirmationInputRef.current?.focus();
      return;
    }

    setSubmitting(true);
    try {
      // a marca do convite sai junto com a senha: a próxima recuperação é recuperação
      const { error } = await supabase.auth.updateUser(
        convite ? { password, data: { convite: null } } : { password },
      );
      if (error) {
        toast.error(
          convite ? "Não foi possível criar a senha" : "Não foi possível atualizar a senha",
          { description: error.message },
        );
        return;
      }
      forgetLinkType(window.sessionStorage);

      // convite: a pessoa acabou de chegar e já está dentro; segue para o app
      if (convite) {
        toast.success("Senha criada", {
          description: "Use este e-mail e esta senha nas próximas vezes que entrar.",
        });
        await navigate({ to: "/", replace: true });
        return;
      }

      const { error: signOutError } = await supabase.auth.signOut();
      toast.success("Senha atualizada", {
        description: "Entre com sua nova senha.",
      });
      await navigate({ to: signOutError ? "/" : "/login", replace: true });
    } finally {
      setSubmitting(false);
    }
  };

  const invalido = linkState === "invalid";
  // o convite chega como recuperação: até a sessão dizer qual é, título neutro
  const conferindo = linkState === "checking";

  return (
    <AuthShell
      eyebrow={conferindo ? "Acesso" : convite && !invalido ? "Convite" : "Recuperar acesso"}
      title={
        conferindo
          ? "Abrindo o link."
          : invalido
            ? "Este link expirou."
            : convite
              ? "Crie sua senha."
              : "Defina sua nova senha."
      }
      lead={
        conferindo
          ? "Em instantes você cria a sua senha."
          : invalido
            ? "Ele já foi usado ou passou do prazo. Se era um convite, peça outro a um administrador. Se já tem senha, clique em “Esqueci minha senha” no login."
            : convite
              ? "Você entra com o e-mail do convite e esta senha. Use pelo menos 6 caracteres."
              : "Use pelo menos 6 caracteres e confirme a senha para salvar."
      }
      trocaKey={`${linkState}-${mode}`}
    >
      {linkState === "checking" ? (
        <p className="lsf-note" role="status">
          Verificando o link…
        </p>
      ) : invalido ? (
        <Link to="/login" className="lsf-btn">
          Voltar para o login
          <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      ) : (
        <form
          onSubmit={handleSubmit}
          noValidate
          aria-label={convite ? "Criar senha" : "Definir nova senha"}
          aria-busy={submitting}
        >
          <PasswordField
            id="new-password"
            label={convite ? "Senha" : "Nova senha"}
            dica="Mínimo de 6 caracteres"
            placeholder="Crie uma senha"
            value={password}
            visible={showPassword}
            error={passwordError}
            inputRef={passwordInputRef}
            autoComplete="new-password"
            onChange={(value) => {
              setPassword(value);
              if (passwordError && !validarSenha(value)) setPasswordError("");
              if (confirmationError && value === confirmation) setConfirmationError("");
            }}
            onBlur={() => setPasswordError(validarSenha(password))}
            onToggleVisibility={() => setShowPassword((visible) => !visible)}
          />
          <PasswordField
            id="confirm-password"
            label={convite ? "Confirmar senha" : "Confirmar nova senha"}
            placeholder={convite ? "Repita a senha" : "Repita a nova senha"}
            value={confirmation}
            visible={showConfirmation}
            error={confirmationError}
            inputRef={confirmationInputRef}
            autoComplete="new-password"
            onChange={(value) => {
              setConfirmation(value);
              if (confirmationError && value === password) setConfirmationError("");
            }}
            onBlur={() =>
              setConfirmationError(
                !confirmation
                  ? "Confirme a senha."
                  : confirmation !== password
                    ? "As senhas não coincidem."
                    : "",
              )
            }
            onToggleVisibility={() => setShowConfirmation((visible) => !visible)}
          />

          <button type="submit" className="lsf-btn mt-2" disabled={submitting}>
            {submitting ? <Spinner /> : null}
            {submitting ? "Salvando…" : convite ? "Criar senha e entrar" : "Salvar nova senha"}
            {!submitting ? <ArrowRight className="size-4" aria-hidden="true" /> : null}
          </button>
        </form>
      )}
    </AuthShell>
  );
}

function PasswordField({
  id,
  label,
  dica,
  placeholder,
  value,
  visible,
  error,
  inputRef,
  autoComplete,
  onChange,
  onBlur,
  onToggleVisibility,
}: {
  id: string;
  label: string;
  dica?: string;
  placeholder: string;
  value: string;
  visible: boolean;
  error: string;
  inputRef: React.RefObject<HTMLInputElement | null>;
  autoComplete: string;
  onChange: (value: string) => void;
  onBlur: () => void;
  onToggleVisibility: () => void;
}) {
  const errorId = `${id}-error`;

  return (
    <AuthField
      id={id}
      rotulo={label}
      dica={dica}
      erro={error}
      icone={<Lock className="size-[18px]" aria-hidden="true" />}
    >
      <Input
        ref={inputRef}
        id={id}
        type={visible ? "text" : "password"}
        autoComplete={autoComplete}
        placeholder={placeholder}
        style={{ paddingRight: 52 }}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onBlur={onBlur}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        minLength={6}
        required
      />
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="lsf-eye h-9 w-9 text-[var(--via-text-muted)] hover:text-[var(--via-text-primary)] active:scale-100"
        aria-label={visible ? `Ocultar ${label.toLowerCase()}` : `Mostrar ${label.toLowerCase()}`}
        aria-pressed={visible}
        onClick={onToggleVisibility}
      >
        {visible ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
      </Button>
    </AuthField>
  );
}

function validarSenha(value: string) {
  if (!value) return "Digite a senha.";
  if (value.length < 6) return "A senha precisa ter pelo menos 6 caracteres.";
  return "";
}
