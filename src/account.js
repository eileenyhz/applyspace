import { api, HttpError } from "./ui.js";

let googleSetup;
let activeEntry;

function loadGoogleScript() {
  if (window.google?.accounts?.id) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    const timeout = window.setTimeout(() => reject(new Error("Google timed out")), 12000);
    script.onload = () => {
      clearTimeout(timeout);
      resolve();
    };
    script.onerror = () => {
      clearTimeout(timeout);
      reject(new Error("Google unavailable"));
    };
    document.head.append(script);
  });
}

function googleError(container, error) {
  const status = container.querySelector('[role="status"]');
  const retry = document.createElement("button");
  retry.type = "button";
  retry.className = "quiet";
  retry.dataset.act = "google-retry";
  retry.textContent = "Reload Google sign-in";
  container.querySelector("[data-google-button]").replaceChildren();
  status.hidden = false;
  status.textContent = error instanceof HttpError
    ? error.message + " "
    : "Google sign-in could not connect. ";
  status.append(retry);
}

async function prepareGoogle() {
  await loadGoogleScript();
  const { clientId, nonce } = await api("auth/google/challenge", { method: "POST" });
  const identity = window.google.accounts.id;
  identity.initialize({
    client_id: clientId,
    nonce,
    auto_select: false,
    callback: async ({ credential }) => {
      const entry = activeEntry;
      if (!entry?.container.isConnected || !credential) return;
      try {
        await entry.onCredential(credential);
      } catch (error) {
        googleError(entry.container, error);
      }
    },
  });
  return identity;
}

export async function mountGoogleSignIn(container, onCredential) {
  activeEntry = { container, onCredential };
  try {
    // GIS uses one configuration per page. Both forms share its nonce and callback.
    googleSetup ??= prepareGoogle();
    const identity = await googleSetup;
    if (!container.isConnected) return;
    const button = container.querySelector("[data-google-button]");
    identity.renderButton(button, {
      type: "standard",
      theme: "outline",
      size: "large",
      text: "continue_with",
      width: Math.min(400, Math.floor(button.getBoundingClientRect().width)),
    });
    container.querySelector('[role="status"]').hidden = true;
  } catch (error) {
    if (container.isConnected) googleError(container, error);
  }
}
