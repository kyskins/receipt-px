import { api } from "./shell";
import { ethereumSigner, type EvmProvider } from "@/lib/ethereum-provider";
type Tron = {
  request: (q: { method: string }) => Promise<unknown>;
  tronWeb?: {
    defaultAddress: { base58: string };
    trx: { signMessageV2: (text: string) => Promise<string> };
  };
};
type Btc = {
  request?: (
    method: string,
    data: unknown,
  ) => Promise<{
    result?: {
      addresses?: { address: string; type?: string; purpose?: string }[];
      signature?: string;
      address?: string;
    };
    error?: unknown;
  }>;
  requestAccounts?: () => Promise<string[]>;
  signMessage?: (m: string, mode: string) => Promise<string>;
};
type Extensions = {
  tronLink?: Tron;
  tronWeb?: Tron["tronWeb"];
  okxwallet?: { bitcoin?: Btc; tronLink?: Tron };
  XverseProviders?: { BitcoinProvider: Btc };
  LeatherProvider?: Btc;
  unisat?: Btc;
  tonkeeper?: { tonconnect: unknown };
  mytonwallet?: { tonconnect: unknown };
};
export function choices() {
  const w = window as Window & Extensions;
  return {
    TRON: [
      ["TronLink", w.tronLink, "https://www.tronlink.org/"],
      ["OKX", w.okxwallet?.tronLink, "https://web3.okx.com/"],
    ] as const,
    Bitcoin: [
      ["Xverse", w.XverseProviders?.BitcoinProvider, "https://www.xverse.app/"],
      ["Leather", w.LeatherProvider, "https://leather.io/"],
      ["UniSat", w.unisat, "https://unisat.io/"],
      ["OKX", w.okxwallet?.bitcoin, "https://web3.okx.com/"],
    ] as const,
    TON: [
      ["Tonkeeper", w.tonkeeper?.tonconnect],
      ["MyTonWallet", w.mytonwallet?.tonconnect],
      ["Telegram Wallet", undefined],
    ] as const,
  };
}
type Reply = {
  address: string;
  signature: string;
  nonce: string;
  proof?: unknown;
};
const challenge = (chainFamily: string, link: boolean, address?: string) =>
  api<{ message: string; nonce: string }>("wallets/auth/nonce", {
    chainFamily,
    address,
    intent: link ? "LINK" : "LOGIN",
  });
export async function btc(name: string, w: Btc, link: boolean): Promise<Reply> {
  const leather = name === "Leather";
  const list = await w.requestAccounts?.();
  const data = list
    ? null
    : await w.request?.(
        leather ? "getAddresses" : "wallet_connect",
        leather
          ? {}
          : {
              addresses: ["payment", "ordinals"],
              message: "Choose a Bitcoin address for RECEIPT.PX",
            },
      );
  const entry =
    data?.result?.addresses?.find((a) =>
      leather ? a.type === "p2wpkh" : a.purpose === "payment",
    ) ?? data?.result?.addresses?.[0];
  const address = list?.[0] ?? entry?.address;
  if (!address) throw Error("No Bitcoin mainnet address returned");
  const { message, nonce } = await challenge("BITCOIN", link, address);
  if (w.signMessage) {
    const signature = await w.signMessage(
      message,
      address.startsWith("bc1") ? "bip322-simple" : "ecdsa",
    );
    return { address, nonce, signature };
  }
  const result = (
    await w.request?.(
      "signMessage",
      leather
        ? { message, network: "mainnet", paymentType: "p2wpkh" }
        : {
            address,
            message,
            protocol: address.startsWith("bc1") ? "BIP322" : "ECDSA",
          },
    )
  )?.result;
  if (!result?.signature || (result.address && result.address !== address))
    throw Error("Unsupported Bitcoin proof or account changed");
  return { address, nonce, signature: result.signature };
}
export async function tron(w: Tron, link: boolean): Promise<Reply> {
  await w.request({ method: "tron_requestAccounts" });
  const api = w.tronWeb ?? (window as Window & Extensions).tronWeb;
  const address = api?.defaultAddress?.base58;
  if (!api || !address)
    throw Error("Unlock TronLink and select a TRON account");
  const { message, nonce } = await challenge("TRON", link, address);
  const signature = await api.trx.signMessageV2(message);
  if (address !== api.defaultAddress.base58) throw Error("Wallet changed");
  return { address, signature, nonce };
}
export async function ton(
  name: string,
  link: boolean,
  qr: (url: string) => void,
  signal: AbortSignal,
) {
  const { TonConnect } = await import("@tonconnect/sdk");
  const { nonce } = await challenge("TON", link);
  const connector = new TonConnect({
    manifestUrl: location.origin + "/tonconnect-manifest.json",
    analytics: { mode: "off" },
  });
  const wallets = await connector.getWallets();
  const wallet = wallets.find(
    (w) =>
      w.appName ===
      (name === "Telegram Wallet" ? "telegram-wallet" : name.toLowerCase()),
  );
  if (!wallet) throw Error("Wallet unavailable");
  signal.throwIfAborted();
  return new Promise<Reply>((resolve, reject) => {
    const off = connector.onStatusChange((w) => {
      if (!w) return;
      const proof = w.connectItems?.tonProof;
      if (!proof || !("proof" in proof))
        reject(Error("Wallet did not provide ton_proof"));
      else
        resolve({
          nonce,
          address: w.account.address,
          signature: proof.proof.signature,
          proof: {
            ...proof.proof,
            chain: w.account.chain,
            stateInit: w.account.walletStateInit,
          },
        });
    }, reject);
    signal.addEventListener(
      "abort",
      () => {
        off();
        reject(Error("Connection cancelled"));
        if (connector.connected) void connector.disconnect().catch(() => {});
      },
      { once: true },
    );
    const options = {
      request: { tonProof: nonce },
      signal,
      openingDeadlineMS: 280000,
    };
    if ("injected" in wallet && wallet.injected && "jsBridgeKey" in wallet)
      connector.connect({ jsBridgeKey: wallet.jsBridgeKey }, options);
    else if ("bridgeUrl" in wallet && "universalLink" in wallet) {
      const url = connector.connect(
        { bridgeUrl: wallet.bridgeUrl, universalLink: wallet.universalLink },
        options,
      );
      if (!/^https:\/\//.test(url)) throw Error("Invalid wallet URL");
      qr(url);
    } else reject(Error("Open in the wallet browser"));
  });
}
async function initWalletConnect(projectId: string) {
  const { UniversalProvider } =
    await import("@walletconnect/universal-provider");
  const provider = await UniversalProvider.init({
    projectId,
    metadata: {
      name: "RECEIPT.PX",
      description: "Sign in by message",
      url: location.origin,
      icons: [location.origin + "/icon.svg"],
    },
  });
  return provider.client;
}
let relay: ReturnType<typeof initWalletConnect> | undefined;
export async function walletConnect(
  projectId: string,
  qr: (url: string) => void,
  signal: AbortSignal,
) {
  // Each explicit scan has its own proposal. Never reuse a stale session
  // selected by the SDK or let an old QR satisfy a new sign-in.
  const client = await (relay ??= initWalletConnect(projectId).catch((e) => {
    relay = undefined;
    throw e;
  }));
  signal.throwIfAborted();
  const chainId = "eip155:1";
  const { uri, approval } = await client.connect({
    requiredNamespaces: {
      eip155: {
        chains: [chainId],
        methods: ["personal_sign"],
        events: ["accountsChanged", "chainChanged"],
      },
    },
  });
  if (!signal.aborted && uri?.startsWith("wc:")) qr(uri);
  const { topic } = await approval();
  if (signal.aborted) {
    await client
      .disconnect({
        topic,
        reason: { code: 6000, message: "Pairing cancelled" },
      })
      .catch(() => {});
    signal.throwIfAborted();
  }
  const accounts = () => {
    if (!client.session.keys.includes(topic)) return [];
    const session = client.session.get(topic);
    if (session.expiry * 1000 <= Date.now()) return [];
    return Object.entries(session.namespaces)
      .filter(
        ([name, ns]) =>
          (name === "eip155" || name === chainId) &&
          ns.methods.includes("personal_sign"),
      )
      .flatMap(([, ns]) => ns.accounts)
      .filter((a) => a.startsWith(chainId + ":"))
      .map((a) => a.split(":")[2]);
  };
  if (!accounts().length) throw Error("Select Ethereum Mainnet");
  const provider: EvmProvider = {
    request: async (args) => {
      if (args.method === "eth_chainId") return "0x1";
      if (["eth_accounts", "eth_requestAccounts"].includes(args.method))
        return accounts();
      if (args.method !== "personal_sign")
        throw Object.assign(Error("Method unavailable"), { code: 4200 });
      if (!accounts().length) throw Error("Wallet disconnected");
      return client.request({
        topic,
        chainId,
        request: { method: args.method, params: args.params ?? [] },
        expiry: 300,
      });
    },
  };
  const signer = ethereumSigner("WalletConnect", provider);
  // A session update must not select an account from another pairing.
  signer.subscribe = (notify) => {
    const refresh = ({ topic: changed }: { topic: string }) => {
      if (changed === topic) void signer.connect().then(notify, notify);
    };
    client.on("session_update", refresh);
    client.on("session_delete", refresh);
    client.on("session_expire", refresh);
    return () => {
      client.off("session_update", refresh);
      client.off("session_delete", refresh);
      client.off("session_expire", refresh);
    };
  };
  return signer;
}
