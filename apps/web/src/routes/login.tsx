import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";

import { ForgotPasswordForm } from "@/components/password-reset-forms";
import SignInForm from "@/components/sign-in-form";
import SignUpForm from "@/components/sign-up-form";

const RouteComponent = () => {
  const [view, setView] = useState<"sign-in" | "sign-up" | "forgot">("sign-in");

  if (view === "sign-up") {
    return <SignUpForm onSwitchToSignIn={() => setView("sign-in")} />;
  }
  if (view === "forgot") {
    return <ForgotPasswordForm onBack={() => setView("sign-in")} />;
  }
  return (
    <SignInForm
      onSwitchToSignUp={() => setView("sign-up")}
      onForgotPassword={() => setView("forgot")}
    />
  );
};

export const Route = createFileRoute("/login")({
  component: RouteComponent,
});
