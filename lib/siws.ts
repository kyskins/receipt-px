import { createSignInMessageText } from "@solana/wallet-standard-util";
export const inputFor = (
  uri: string,
  address: string,
  nonce: string,
  issuedAt: Date,
  expiresAt: Date,
  linkTo?: string,
  chainId: "solana:mainnet" | "solana:devnet" = "solana:mainnet",
) => ({
  domain: new URL(uri).host,
  uri,
  address,
  version: "1" as const,
  chainId,
  statement: linkTo
    ? "Link this wallet to RECEIPT.PX profile " +
      linkTo +
      ". This wallet will be able to sign in to that profile."
    : "Sign in to RECEIPT.PX. No transaction, fees or spending permission.",
  nonce,
  issuedAt: issuedAt.toISOString(),
  expirationTime: expiresAt.toISOString(),
});
export type SignInput = ReturnType<typeof inputFor>;
export function checkInput(input: SignInput, address: string, linkTo?: string) {
  const issue = new Date(input.issuedAt),
    end = new Date(input.expirationTime);
  if (
    !["solana:mainnet", "solana:devnet"].includes(input.chainId) ||
    +end - +issue !== 300000 ||
    +end <= Date.now() ||
    +issue > Date.now() + 30000 ||
    !/^[a-f0-9]{64}$/.test(input.nonce)
  )
    throw Error("Invalid challenge");
  const expected = inputFor(
    location.origin,
    address,
    input.nonce,
    issue,
    end,
    linkTo,
    input.chainId,
  );
  if (createSignInMessageText(expected) !== createSignInMessageText(input))
    throw Error("Unexpected sign-in message");
  return expected;
}
