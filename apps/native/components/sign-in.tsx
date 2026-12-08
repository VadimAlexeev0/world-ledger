import { useForm } from "@tanstack/react-form";
import {
  Button,
  FieldError,
  Input,
  Label,
  Spinner,
  TextField,
  useToast,
} from "heroui-native";
import type { InputRef } from "heroui-native";
import { useRef } from "react";
import { Pressable, View } from "react-native";
import z from "zod";

import { Txt } from "@/components/txt";
import { authClient } from "@/lib/auth-client";
import { getErrorMessage } from "@/lib/form-error";
import { queryClient } from "@/utils/orpc";

import { ENV } from "../src/env";

const signInSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, "Email is required")
    .email("Enter a valid email address"),
  password: z.string().min(1, "Password is required"),
});

// The server resends the verification link on every unverified sign-in attempt.
const signInError = (error: { code?: string; message?: string }): string =>
  error.code === "EMAIL_NOT_VERIFIED"
    ? "Email not verified. Check your inbox for a new link."
    : error.message || "Failed to sign in";

export const SignIn = () => {
  const passwordInputRef = useRef<InputRef>(null);
  const { toast } = useToast();

  const form = useForm({
    defaultValues: {
      email: "",
      password: "",
    },
    validators: {
      onSubmit: signInSchema,
    },
    onSubmit: async ({ value, formApi }) => {
      await authClient.signIn.email(
        {
          email: value.email.trim(),
          password: value.password,
        },
        {
          onError({ error }) {
            toast.show({ variant: "danger", label: signInError(error) });
          },
          onSuccess() {
            formApi.reset();
            queryClient.invalidateQueries();
          },
        }
      );
    },
  });

  // The reset link opens the web app, which sets the new password; the app then signs in as usual.
  const requestReset = async () => {
    const email = form.getFieldValue("email").trim();
    if (!z.email().safeParse(email).success) {
      toast.show({
        variant: "danger",
        label: "Enter your email address first",
      });
      return;
    }
    const { error } = await authClient.requestPasswordReset({
      email,
      redirectTo: `${ENV.EXPO_PUBLIC_WEB_URL}/reset-password`,
    });
    toast.show(
      error
        ? { variant: "danger", label: error.message || "Failed to send link" }
        : {
            label: "If that address has an account, a reset link is on its way",
          }
    );
  };

  return (
    <View>
      <form.Subscribe
        selector={(state) => ({
          isSubmitting: state.isSubmitting,
          validationError: getErrorMessage(state.errorMap.onSubmit),
        })}
      >
        {({ isSubmitting, validationError }) => (
          <>
            <FieldError isInvalid={Boolean(validationError)} className="mb-3">
              {validationError}
            </FieldError>

            <View className="gap-3">
              <form.Field name="email">
                {(field) => (
                  <TextField>
                    <Label>Email</Label>
                    <Input
                      value={field.state.value}
                      onBlur={field.handleBlur}
                      onChangeText={field.handleChange}
                      placeholder="email@example.com"
                      keyboardType="email-address"
                      autoCapitalize="none"
                      autoComplete="email"
                      textContentType="emailAddress"
                      returnKeyType="next"
                      blurOnSubmit={false}
                      onSubmitEditing={() => {
                        passwordInputRef.current?.focus();
                      }}
                    />
                  </TextField>
                )}
              </form.Field>

              <form.Field name="password">
                {(field) => (
                  <TextField>
                    <Label>Password</Label>
                    <Input
                      ref={passwordInputRef}
                      value={field.state.value}
                      onBlur={field.handleBlur}
                      onChangeText={field.handleChange}
                      placeholder="••••••••"
                      secureTextEntry
                      autoComplete="password"
                      textContentType="password"
                      returnKeyType="go"
                      onSubmitEditing={form.handleSubmit}
                    />
                  </TextField>
                )}
              </form.Field>

              <Button
                onPress={form.handleSubmit}
                isDisabled={isSubmitting}
                className="mt-1"
              >
                {isSubmitting ? (
                  <Spinner size="sm" color="default" />
                ) : (
                  <Button.Label>Sign In</Button.Label>
                )}
              </Button>
              <Pressable
                accessibilityRole="button"
                onPress={requestReset}
                hitSlop={8}
                className="items-center py-2 active:opacity-60"
              >
                <Txt t="callout" color="rd-accent" weight={500}>
                  Forgot password
                </Txt>
              </Pressable>
            </View>
          </>
        )}
      </form.Subscribe>
    </View>
  );
};
