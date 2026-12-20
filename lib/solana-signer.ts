import type { Wallet, WalletAccount } from "@wallet-standard/base";
import type {
  StandardConnectFeature,
  StandardDisconnectFeature,
  StandardEventsFeature,
} from "@wallet-standard/features";
import type {
  SolanaSignInFeature,
  SolanaSignMessageFeature,
  SolanaSignOffchainMessageFeature,
} from "@solana/wallet-standard-features";
import { createSignInMessage } from "@solana/wallet-standard-util";
import bs58 from "bs58";
import { checkInput, type SignInput } from "./siws";
import { signingBytes, type SignatureFormat } from "./offchain";

export type SolanaSigner = {
  name: string;
  accounts: () => string[];
  connect: (refresh?: boolean) => Promise<string[]>;
  sign: (
    address: string,
    text: SignInput,
    linkTo?: string,
  ) => Promise<{ signature: Uint8Array; format: SignatureFormat }>;
  disconnect: () => Promise<void>;
  subscribe?: (changed: () => void) => () => void;
  hardware?: boolean;
};
type Features = Partial<
  StandardConnectFeature &
    StandardDisconnectFeature &
    StandardEventsFeature &
    SolanaSignInFeature &
    SolanaSignMessageFeature &
    SolanaSignOffchainMessageFeature
>;
function isSolana(account: WalletAccount) {
  return (
    account.chains.includes("solana:mainnet") &&
    account.publicKey.length === 32 &&
    bs58.encode(Uint8Array.from(account.publicKey)) === account.address
  );
}
export function standardSigner(wallet: Wallet): SolanaSigner | undefined {
  const capabilities = () => wallet.features as Features;
  const f = capabilities();
  if (
    !wallet.chains.includes("solana:mainnet") ||
    !f["standard:connect"]?.connect ||
    !(
      f["solana:signIn"]?.signIn ||
      f["solana:signMessage"]?.signMessage ||
      f["solana:signOffchainMessage"]?.supportedMessageVersions.includes(1)
    )
  )
    return;
  const accounts = () => wallet.accounts.filter(isSolana).map((a) => a.address);
  const disconnect = async () => {
    await capabilities()["standard:disconnect"]?.disconnect();
  };
  return {
    name: wallet.name,
    accounts,
    disconnect,
    subscribe: (notify) =>
      capabilities()["standard:events"]?.on("change", notify) ?? (() => {}),
    async connect(refresh) {
      if (refresh && accounts().length) await disconnect();
      if (!accounts().length)
        await capabilities()["standard:connect"]!.connect();
      if (!accounts().length) throw Error("No Solana account");
      return accounts();
    },
    async sign(address, text, linkTo) {
      const input = checkInput(text, address, linkTo);
      const account = wallet.accounts.find(
        (a) => isSolana(a) && a.address === address,
      );
      if (!account) throw Error("Wallet changed");
      const features = capabilities();
      const bytes = createSignInMessage(input);
      const signIn = features["solana:signIn"],
        signMessage = features["solana:signMessage"],
        offchain = features["solana:signOffchainMessage"];
      let signed: Uint8Array,
        signature: Uint8Array,
        format: SignatureFormat = "siws";
      const canSign =
        signMessage && account.features.includes("solana:signMessage");
      // Keep the exact SIWS bytes and selected account in Phantom's test mode
      // and in wallets that may otherwise default to their first account.
      if (
        canSign &&
        (accounts().length > 1 ||
          /metamask/i.test(wallet.name) ||
          wallet.name === "Phantom" ||
          !signIn)
      ) {
        const [out] = await signMessage.signMessage({
          account,
          message: bytes.slice(),
        });
        signed = out.signedMessage;
        signature = out.signature;
      } else if (signIn) {
        const [out] = await signIn.signIn(input);
        if (out.account.address !== address) throw Error("Wallet changed");
        signed = out.signedMessage;
        signature = out.signature;
      } else if (
        offchain?.supportedMessageVersions.includes(1) &&
        account.features.includes("solana:signOffchainMessage")
      ) {
        const [out] = await offchain.signOffchainMessage({
          messageVersion: 1,
          account,
          message: new TextDecoder().decode(bytes),
          requiredSigners: [account.publicKey],
        });
        signed = Uint8Array.from(out.signedOffchainMessage);
        signature = Uint8Array.from(out.signature);
        format = "ocms-v1";
      } else throw Error("Signing unavailable");
      const expected =
        format === "siws"
          ? bytes
          : signingBytes(new TextDecoder().decode(bytes), address, format);
      if (
        signed.length !== expected.length ||
        !expected.every((b, i) => signed[i] === b) ||
        signature.length !== 64
      )
        throw Error("Signed message mismatch");
      if (!accounts().includes(address)) throw Error("Wallet changed");
      return { signature, format };
    },
  };
}
