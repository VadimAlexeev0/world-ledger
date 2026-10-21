import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import type { FormEvent } from "react";

import { authClient } from "@/lib/auth-client";
import { notify } from "@/lib/toast";

import {
  AuthField,
  AuthFrame,
  FIELD_INPUT,
  PrimaryButton,
  TextButton,
} from "./auth-frame";

const MIN_PASSWORD = 8;

export const ForgotPasswordForm = ({ onBack }: { onBack: () => void }) => {
  const [email, setEmail] = useState("");
  const [pending, setPending] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setPending(true);
    const { error } = await authClient.requestPasswordReset({
      email,
      redirectTo: `${window.location.origin}/reset-password`,
    });
    setPending(false);
    if (error) {
      notify.error(error.message || error.statusText);
      return;
    }
    // The answer is the same whether or not the address has an account.
    notify.success(
      "If that address has an account, a reset link is on its way"
    );
    onBack();
  };

  return (
    <AuthFrame
      title="Reset password"
      note="We'll send a link to set a new one."
    >
      <form onSubmit={submit} className="space-y-5">
        <AuthField label="Email" htmlFor="reset-email">
          <input
            id="reset-email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={FIELD_INPUT}
          />
        </AuthField>
        <PrimaryButton disabled={pending} className="mt-2">
          {pending ? "Sending" : "Send reset link"}
        </PrimaryButton>
      </form>
      <div className="mt-6">
        <TextButton onClick={onBack}>Back to sign in</TextButton>
      </div>
    </AuthFrame>
  );
};

export const NewPasswordForm = ({ token }: { token: string | undefined }) => {
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);

  if (!token) {
    return (
      <AuthFrame
        title="Link expired"
        note="This reset link has expired or was already used. Ask for a new one from sign-in."
      >
        <PrimaryButton type="button" onClick={() => navigate({ to: "/login" })}>
          Back to sign in
        </PrimaryButton>
      </AuthFrame>
    );
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setPending(true);
    const { error } = await authClient.resetPassword({
      newPassword: password,
      token,
    });
    setPending(false);
    if (error) {
      notify.error(error.message || error.statusText);
      return;
    }
    notify.success("Password changed");
    navigate({ to: "/login" });
  };

  return (
    <AuthFrame title="New password" note="At least 8 characters.">
      <form onSubmit={submit} className="space-y-5">
        <AuthField label="Password" htmlFor="new-password">
          <input
            id="new-password"
            type="password"
            autoComplete="new-password"
            required
            minLength={MIN_PASSWORD}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={FIELD_INPUT}
          />
        </AuthField>
        <PrimaryButton disabled={pending} className="mt-2">
          {pending ? "Saving" : "Set password"}
        </PrimaryButton>
      </form>
    </AuthFrame>
  );
};
