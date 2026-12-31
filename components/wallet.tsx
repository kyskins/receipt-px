"use client";
import { memo, useEffect } from "react";
import { PhantomWalletAdapter } from "@solana/wallet-adapter-phantom";
import { getWallets } from "@wallet-standard/app";
import type { Wallet } from "@wallet-standard/base";
import { createSignInMessage } from "@solana/wallet-standard-util";
import { checkInput } from "@/lib/siws";
import { standardSigner, type SolanaSigner } from "@/lib/solana-signer";
import {
  ethereumSigner,
  type EvmProvider,
  type EthereumSigner,
} from "@/lib/ethereum-provider";
import bs58 from "bs58";
import { Buffer } from "buffer";
export type Signer = SolanaSigner | EthereumSigner;
export type WalletClient = {
  rescan: () => void;
  options: SolanaSigner[];
  ethereum: EthereumSigner[];
  address?: string;
  activate: (s: Signer, address: string) => void;
  disconnect: () => Promise<void>;
};
type Props = { publish: (client: WalletClient) => void };

function legacyPhantom(adapter: PhantomWalletAdapter): SolanaSigner {
  const accounts = () =>
    adapter.publicKey ? [adapter.publicKey.toBase58()] : [];
  return {
    name: "Phantom",
    accounts,
    async connect(refresh) {
      if (refresh && adapter.connected) await adapter.disconnect();
      if (!adapter.connected) await adapter.connect();
      return accounts();
    },
    async sign(address, input, linkTo) {
      if (!accounts().includes(address)) throw Error("Wallet changed");
      const message = createSignInMessage(checkInput(input, address, linkTo));
      const signature = await adapter.signMessage(message);
      if (!accounts().includes(address)) throw Error("Wallet changed");
      return { signature, format: "siws" };
    },
    disconnect: () => adapter.disconnect(),
    subscribe(fn) {
      adapter.on("connect", fn).on("disconnect", fn);
      return () => {
        adapter.off("connect", fn).off("disconnect", fn);
      };
    },
  };
}

// Fallback for MetaMask builds that advertise EIP-6963 but don't register
// a native Solana wallet. No relay, RPC credentials or automatic prompts.
function metamaskSolana(): SolanaSigner {
  const scope = "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp" as const;
  const listeners = new Set<() => void>();
  let keys: string[] = [];
  async function init() {
    const { getDefaultTransport, getMultichainClient } =
      await import("@metamask/multichain-api-client");
    globalThis.Buffer ??= Buffer;
    const instance = getMultichainClient({
      transport: getDefaultTransport({
        defaultTimeout: 90000,
        warmupTimeout: 2000,
      }),
    });
    instance.onNotification(() => {
      void sync().catch(() => update([]));
    });
    return instance;
  }
  let current: ReturnType<typeof init> | undefined;
  const client = () => (current ??= init());
  function update(list: readonly string[]) {
    const next = [
      ...new Set(
        list
          .filter((k) => k.startsWith(scope + ":"))
          .map((k) => k.slice(scope.length + 1)),
      ),
    ];
    if (keys.join() !== next.join()) {
      keys = next;
      listeners.forEach((fn) => fn());
    }
    return keys;
  }
  async function sync() {
    const session = await (await client()).getSession();
    return update(session?.sessionScopes[scope]?.accounts ?? []);
  }
  return {
    name: "MetaMask",
    accounts: () => keys,
    async connect(refresh) {
      const c = await client();
      if (!refresh && (await sync()).length) return keys;
      const session = await c.createSession({
        optionalScopes: { [scope]: { methods: [], notifications: [] } },
        sessionProperties: { solana_accountChanged_notifications: true },
      });
      const accounts = update(session.sessionScopes[scope]?.accounts ?? []);
      if (!accounts.length) throw Error("No Solana account");
      return accounts;
    },
    async sign(address, input, linkTo) {
      if (!(await sync()).includes(address)) throw Error("Wallet changed");
      const message = Buffer.from(
        createSignInMessage(checkInput(input, address, linkTo)),
      ).toString("base64");
      const result = (await (
        await client()
      ).invokeMethod({
        scope,
        request: {
          method: "signMessage",
          params: { message, account: { address } },
        },
      })) as { signature: string; signedMessage: string };
      if (result.signedMessage !== message || !(await sync()).includes(address))
        throw Error("Wallet changed");
      return { signature: bs58.decode(result.signature), format: "siws" };
    },
    async disconnect() {
      if (current) await (await client()).revokeSession({ scopes: [scope] });
      update([]);
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
  };
}
type Injected = EvmProvider & {
  isMetaMask?: boolean;
  isPhantom?: boolean;
  providers?: Injected[];
};
export default memo(function WalletBridge({ publish }: Props) {
  useEffect(() => {
    const registry = getWallets(),
      cache = new WeakMap<Wallet, SolanaSigner>();
    const phantom = new PhantomWalletAdapter(),
      legacy = legacyPhantom(phantom),
      meta = metamaskSolana();
    const evm = new Map<EvmProvider, EthereumSigner>();
    let hasMeta = false;
    let active: Signer | undefined,
      selected: string | undefined,
      unwatch: (() => void) | undefined;
    function activate(s: Signer, key: string) {
      unwatch?.();
      active = s;
      selected = key;
      unwatch = s.subscribe?.(update);
      update();
    }
    async function disconnect() {
      const old = active;
      unwatch?.();
      active = undefined;
      selected = undefined;
      update();
      if (old && !("ethereum" in old)) await old.disconnect();
    }
    function update() {
      const options: SolanaSigner[] = [];
      for (const wallet of registry.get()) {
        const signer = cache.get(wallet) ?? standardSigner(wallet);
        if (signer && !options.some((o) => o.name === signer.name)) {
          cache.set(wallet, signer);
          options.push(signer);
        }
      }
      if (
        phantom.readyState === "Installed" &&
        !options.some((o) => o.name === "Phantom")
      )
        options.unshift(legacy);
      if (hasMeta) {
        meta.name = options.some((o) => /metamask/i.test(o.name))
          ? "MetaMask · Multi-account"
          : "MetaMask";
        options.push(meta);
      }
      const accounts = active?.accounts() ?? [];
      const address =
        active && "ethereum" in active
          ? accounts[0]?.toLowerCase()
          : selected && accounts.includes(selected)
            ? selected
            : accounts[0];
      publish({
        options,
        rescan,
        ethereum: [...evm.values()],
        address,
        activate,
        disconnect,
      });
    }
    function add(name: string, provider: EvmProvider, metamask: boolean) {
      if (
        !provider ||
        typeof provider.request !== "function" ||
        evm.has(provider)
      )
        return;
      if (metamask) hasMeta = true;
      evm.set(provider, ethereumSigner(name.slice(0, 48), provider));
      update();
    }
    function announce(e: Event) {
      const detail = (e as CustomEvent).detail;
      if (typeof detail?.info?.name === "string")
        add(
          detail.info.name,
          detail.provider,
          detail.info.rdns === "io.metamask",
        );
    }
    function fallback() {
      const w = window as Window & {
        ethereum?: Injected;
        phantom?: { ethereum?: Injected };
      };
      const injected = w.ethereum;
      for (const provider of new Set([
        ...(injected?.providers ?? []),
        w.phantom?.ethereum,
        injected,
      ])) {
        if (!provider) continue;
        const isPhantom =
          provider === w.phantom?.ethereum || !!provider.isPhantom;
        const name = isPhantom
          ? "Phantom"
          : provider.isMetaMask
            ? "MetaMask"
            : "Browser wallet";
        if ([...evm.values()].some((s) => s.name === name)) continue;
        add(name, provider, name === "MetaMask");
      }
    }
    function rescan() {
      window.dispatchEvent(new Event("eip6963:requestProvider"));
      fallback();
      update();
    }
    const off = [
      registry.on("register", update),
      registry.on("unregister", update),
    ];
    phantom.on("readyStateChange", update);
    window.addEventListener("eip6963:announceProvider", announce);
    window.addEventListener("ethereum#initialized", fallback);
    window.dispatchEvent(new Event("eip6963:requestProvider"));
    const timer = window.setTimeout(fallback, 400);
    window.addEventListener("focus", fallback);
    update();
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", fallback);
      off.forEach((fn) => fn());
      unwatch?.();
      phantom.off("readyStateChange", update);
      window.removeEventListener("eip6963:announceProvider", announce);
      window.removeEventListener("ethereum#initialized", fallback);
    };
  }, [publish]);
  return null;
});
