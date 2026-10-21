import { useNavigate } from "@tanstack/react-router";
import { Button } from "@world-ledger/ui/components/button";
import { Input } from "@world-ledger/ui/components/input";
import { useState } from "react";
import type { FormEvent, ReactNode } from "react";

import { authClient } from "@/lib/auth-client";
import { notify } from "@/lib/toast";

import Field from "./field";

const MIN_PASSWORD = 8;

const AuthPanel = ({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) => (
  <div className="mx-auto mt-16 w-full max-w-sm px-4 pb-16">
    <p className="smallcaps text-muted-foreground mb-2 text-center">
      World Ledger
    </p>
    <h1 className="border-rule font-display mb-8 border-b-2 pb-4 text-center text-4xl font-semibold">
      {title}
    </h1>
    {children}
  </div>
);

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
    <AuthPanel title="Reset password">
      <form onSubmit={submit} className="space-y-4">
        <Field label="Email" htmlFor="reset-email">
          <Input
            id="reset-email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </Field>
        <Button type="submit" className="h-9 w-full" disabled={pending}>
          {pending ? "Sending" : "Send reset link"}
        </Button>
      </form>
      <div className="mt-4 text-center">
        <Button
          variant="link"
          onClick={onBack}
          className="text-muted-foreground hover:text-foreground"
        >
          Back to sign in
        </Button>
      </div>
    </AuthPanel>
  );
};

export const NewPasswordForm = ({ token }: { token: string | undefined }) => {
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);

  if (!token) {
    return (
      <AuthPanel title="Link expired">
        <Button
          className="h-9 w-full"
          onClick={() => navigate({ to: "/login" })}
        >
          Back to sign in
        </Button>
      </AuthPanel>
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
    <AuthPanel title="New password">
      <form onSubmit={submit} className="space-y-4">
        <Field label="Password" htmlFor="new-password">
          <Input
            id="new-password"
            type="password"
            autoComplete="new-password"
            required
            minLength={MIN_PASSWORD}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>
        <Button type="submit" className="h-9 w-full" disabled={pending}>
          {pending ? "Saving" : "Set password"}
        </Button>
      </form>
    </AuthPanel>
  );
};
