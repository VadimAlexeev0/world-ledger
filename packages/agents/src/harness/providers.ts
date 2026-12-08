import { catalogueModel } from "./catalogue";
import type { Protocol } from "./catalogue";
import { createChatModel } from "./chat";
import type { ChatDialect } from "./chat";
import { createMessagesModel } from "./messages";
import type { MessagesAuth } from "./messages";
import type { Model, ModelRequest } from "./model";

// The model providers (architecture.md §5): each speaks one or both protocols, and every request
// names its provider and model, so any job can move to any provider that serves a model for it
// (owner, 8 Dec 2026: "abstract out providers so later can add more and use them
// interchangeably"). Adding a provider is an entry here, its key and base URL in the stage's
// environment, and its models in catalogue.ts.

interface ProviderSpec {
  label: string;
  // Replies carry the turn's cost; otherwise every model needs a price in the catalogue.
  reportsCost: boolean;
  chat?: ChatDialect;
  messages?: MessagesAuth;
}

export const PROVIDERS = {
  // Open models in OpenAI's format, Claude in Anthropic's, all on the owner's plan (cc-stage, 24 Oct;
  // every job from 8 Dec 2026).
  commandcode: {
    label: "Command Code",
    reportsCost: false,
    chat: "commandcode",
    messages: "bearer",
  },
  openrouter: { label: "OpenRouter", reportsCost: true, chat: "openrouter" },
  anthropic: { label: "Anthropic", reportsCost: false, messages: "x-api-key" },
} as const satisfies Record<string, ProviderSpec>;

export type ProviderId = keyof typeof PROVIDERS;

export const providerIds = Object.keys(PROVIDERS) as ProviderId[];

export const isProviderId = (value: string): value is ProviderId =>
  Object.hasOwn(PROVIDERS, value);

/** Where a provider is reached: its key, and its endpoint through the gateway or direct. */
export interface ProviderAccess {
  apiKey: string;
  baseURL: string;
}

export interface ProvidersOptions {
  fetch?: typeof fetch;
  timeoutMs?: number;
  // The clock that decides peak prices; tests set it.
  now?: () => Date;
  // Shown in OpenRouter's activity log.
  title?: string;
  // More request fields for chat providers, for trials.
  extra?: Record<string, unknown>;
}

const specOf = (id: ProviderId): ProviderSpec => PROVIDERS[id];

/** The protocol a request travels by: the catalogue's, else the provider's only one. */
export const protocolOf = (provider: string, model: string): Protocol => {
  const known = catalogueModel(provider, model);
  if (known) {
    return known.protocol;
  }
  const spec = isProviderId(provider) ? specOf(provider) : undefined;
  return spec?.chat ? "chat" : "messages";
};

/** Why a provider and model cannot run a turn, or null when they can. */
export const unusable = (provider: string, model: string): string | null => {
  if (!isProviderId(provider)) {
    return `unknown provider ${provider}; known: ${providerIds.join(", ")}`;
  }
  const spec = specOf(provider);
  const protocol = protocolOf(provider, model);
  if (!spec[protocol]) {
    return `${spec.label} does not speak ${protocol}`;
  }
  // An unpriced model would spend outside the daily cap.
  if (!spec.reportsCost && !catalogueModel(provider, model)?.price) {
    return `${model} on ${spec.label} has no price in catalogue.ts; add it before use`;
  }
  return null;
};

/** One model function over every provider the stage has a key for. */
export const createProviders = (
  access: Partial<Record<ProviderId, ProviderAccess>>,
  options: ProvidersOptions = {}
): Model => {
  const clients = new Map<string, Model>();
  for (const id of providerIds) {
    const reach = access[id];
    if (!reach?.apiKey) {
      continue;
    }
    const spec = specOf(id);
    if (spec.chat) {
      clients.set(
        `${id}:chat`,
        createChatModel({
          ...reach,
          ...options,
          provider: id,
          dialect: spec.chat,
          reportsCost: spec.reportsCost,
        })
      );
    }
    if (spec.messages) {
      clients.set(
        `${id}:messages`,
        createMessagesModel({
          ...reach,
          ...options,
          provider: id,
          auth: spec.messages,
        })
      );
    }
  }
  // Async, so a request that cannot run fails as a rejected turn like any other.
  // oxlint-disable-next-line require-await -- the client's promise is returned as it is
  return async (request: ModelRequest) => {
    const problem = unusable(request.provider, request.model);
    if (problem) {
      throw new Error(problem);
    }
    const client = clients.get(
      `${request.provider}:${protocolOf(request.provider, request.model)}`
    );
    if (!client) {
      throw new Error(`no key for ${request.provider} in this stage`);
    }
    return client(request);
  };
};
