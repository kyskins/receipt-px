"use client";
import {
  DeviceManagementKitBuilder,
  DeviceActionStatus,
  type ExecuteDeviceActionReturnType,
} from "@ledgerhq/device-management-kit";
import { webHidTransportFactory } from "@ledgerhq/device-transport-kit-web-hid";
import {
  SignerSolanaBuilder,
  SignMessageVersion,
} from "@ledgerhq/device-signer-kit-solana";
import { firstValueFrom, filter, timeout } from "rxjs";
import { createSignInMessageText } from "@solana/wallet-standard-util";
import bs58 from "bs58";
import { checkInput } from "@/lib/siws";
import { signingBytes } from "@/lib/offchain";
import type { SolanaSigner } from "@/lib/solana-signer";

async function finish<T, E, I>(action: ExecuteDeviceActionReturnType<T, E, I>) {
  try {
    const state = await firstValueFrom(
      action.observable.pipe(
        filter(
          (s) =>
            s.status !== DeviceActionStatus.Pending &&
            s.status !== DeviceActionStatus.NotStarted,
        ),
        timeout(120000),
      ),
    );
    if (state.status === DeviceActionStatus.Completed) return state.output;
    throw Error("Ledger cancelled or unsupported");
  } catch (e) {
    action.cancel();
    throw e;
  }
}

// Build the SDK before the click that opens the browser's device chooser.
export function ledgerSigner(index: number, change: boolean): SolanaSigner {
  if (!Number.isInteger(index) || index < 0 || index > 99)
    throw Error("Invalid account index");
  const path = "44'/501'/" + index + "'" + (change ? "/0'" : "");
  const dmk = new DeviceManagementKitBuilder()
    .addTransport(webHidTransportFactory)
    .build();
  let sessionId: string | undefined, key: string | undefined;
  let closed = false;
  async function disconnect() {
    if (closed) return;
    closed = true;
    key = undefined;
    try {
      if (sessionId) await dmk.disconnect({ sessionId });
    } finally {
      dmk.close();
    }
  }
  return {
    name: "Ledger",
    hardware: true,
    accounts: () => (key ? [key] : []),
    disconnect,
    async connect() {
      try {
        const device = await firstValueFrom(
          dmk.startDiscovering({}).pipe(timeout(90000)),
        );
        if (closed) throw Error("Cancelled");
        sessionId = await dmk.connect({ device });
        const signer = new SignerSolanaBuilder({ dmk, sessionId }).build();
        key = await finish(signer.getAddress(path, { checkOnDevice: true }));
        if (bs58.decode(key).length !== 32) throw Error("Invalid address");
        return [key];
      } catch {
        await disconnect();
        throw Error("Ledger connection failed");
      }
    },
    async sign(address, input, linkTo) {
      if (!sessionId || key !== address || closed)
        throw Error("Wallet changed");
      const text = createSignInMessageText(checkInput(input, address, linkTo));
      const bytes = signingBytes(text, address, "ocms-v0");
      const signer = new SignerSolanaBuilder({ dmk, sessionId }).build();
      // Only a pre-encoded Solana off-chain envelope. Never request a transaction.
      const out = await finish(
        signer.signMessage(path, bytes, { version: SignMessageVersion.Raw }),
      );
      return { signature: bs58.decode(out.signature), format: "ocms-v0" };
    },
  };
}
