import { ethAddress, ethereumMessage, type EthereumProof } from "./ethereum";
import { hexlify, toUtf8Bytes } from "ethers";
export type EvmProvider = {
  request: (arg: { method: string; params?: unknown[] }) => Promise<unknown>;
  on?: (event: string, handler: (keys?: unknown) => void) => void;
  removeListener?: (event: string, handler: (keys?: unknown) => void) => void;
};
export type EthereumSigner = {
  name: string;
  ethereum: true;
  accounts: () => string[];
  connect: (refresh?: boolean) => Promise<string[]>;
  signEthereum: (
    address: string,
    proof: EthereumProof,
    profile: string,
  ) => Promise<string>;
  subscribe: (notify: () => void) => () => void;
};
export function ethereumSigner(
  name: string,
  provider: EvmProvider,
): EthereumSigner {
  let keys: string[] = [];
  const read = async (method: string) => {
    const response = await provider.request({ method });
    if (!Array.isArray(response)) throw Error("No Ethereum account");
    keys = [...new Set(response.map((x) => ethAddress(x)))];
    if (!keys.length) throw Error("No Ethereum account");
    return keys;
  };
  return {
    name,
    ethereum: true,
    accounts: () => keys,
    subscribe(notify) {
      const changed = (addresses?: unknown) => {
        keys = [];
        if (Array.isArray(addresses)) {
          try {
            keys = [...new Set(addresses.map((a) => ethAddress(a)))];
          } catch {}
          notify();
        } else void read("eth_accounts").then(notify, notify);
      };
      provider.on?.("accountsChanged", changed);
      return () => provider.removeListener?.("accountsChanged", changed);
    },
    async connect(refresh) {
      if (refresh) {
        try {
          await provider.request({
            method: "wallet_requestPermissions",
            params: [{ eth_accounts: {} }],
          });
          return read("eth_accounts");
        } catch (e) {
          if (![4200, -32601].includes((e as { code: number }).code)) throw e;
        }
      }
      return read("eth_requestAccounts");
    },
    async signEthereum(address, proof, profile) {
      const message = ethereumMessage(location.origin, address, profile, proof);
      async function check() {
        if (!(await read("eth_accounts")).includes(address))
          throw Error("Wallet changed");
        const chain = await provider.request({ method: "eth_chainId" });
        if (chain !== "0x1") throw Error("Select Ethereum Mainnet");
      }
      await check();
      const signature = await provider.request({
        method: "personal_sign",
        params: [hexlify(toUtf8Bytes(message)), address],
      });
      await check();
      if (typeof signature !== "string" || !/^0x[\da-f]{130}$/i.test(signature))
        throw Error("Invalid signature");
      return signature;
    },
  };
}
