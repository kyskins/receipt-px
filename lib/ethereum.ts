import { getAddress, verifyMessage } from "ethers";

export type EthereumProof = {
  nonce: string;
  issuedAt: string;
  expirationTime: string;
};
export function ethAddress(value: string) {
  if (!/^0x[0-9a-fA-F]{40}$/.test(value))
    throw Error("Invalid Ethereum address");
  return getAddress(value);
}
export function ethereumMessage(
  origin: string,
  account: string,
  profile: string,
  proof: EthereumProof,
) {
  const { nonce, issuedAt, expirationTime } = proof;
  const start = Date.parse(issuedAt),
    end = Date.parse(expirationTime);
  if (
    !/^[a-f0-9]{64}$/.test(nonce) ||
    end - start !== 300000 ||
    new Date(start).toISOString() !== issuedAt ||
    new Date(end).toISOString() !== expirationTime ||
    end <= Date.now() ||
    start > Date.now() + 30000
  )
    throw Error("Invalid challenge");
  return [
    new URL(origin).host + " wants you to sign in with your Ethereum account:",
    ethAddress(account),
    "",
    "Verify this Ethereum address for RECEIPT.PX profile " +
      profile +
      ". No login access, transfers or spending permissions.",
    "",
    "URI: " + origin,
    "Version: 1",
    "Chain ID: 1",
    "Nonce: " + nonce,
    "Issued At: " + issuedAt,
    "Expiration Time: " + expirationTime,
  ].join("\n");
}
export function verifyEthereum(
  message: string,
  account: string,
  signature: string,
) {
  try {
    return (
      /^0x[0-9a-fA-F]{130}$/.test(signature) &&
      verifyMessage(message, signature) === ethAddress(account)
    );
  } catch {
    return false;
  }
}
