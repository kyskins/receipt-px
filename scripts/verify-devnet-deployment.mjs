// Read-only. No keypair, application environment or wallet is required.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Connection, PublicKey } from "@solana/web3.js";
import bs58 from "bs58";

const [file, signature] = process.argv.slice(2);
assert(
  file && signature,
  "Expected the SBF artifact path and upgrade signature",
);
const bytes = await readFile(file);
assert(bytes.length > 0 && bytes.subarray(0, 4).equals(Buffer.from("\x7fELF")));
const rpc = new Connection("https://api.devnet.solana.com", "finalized");
assert.equal(
  await rpc.getGenesisHash(),
  "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG",
);
const program = new PublicKey("6CMvuQ1UEHcXTWgdWPMr3iprZ1wwjGN12eGGa8KRacaQ");
const loader = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
const [dataAddress] = PublicKey.findProgramAddressSync(
  [program.toBuffer()],
  loader,
);
const [executable, state] = await rpc.getMultipleAccountsInfo([
  program,
  dataAddress,
]);
assert(executable?.executable && executable.owner.equals(loader));
assert.equal(executable.data.readUInt32LE(0), 2);
assert(executable.data.subarray(4).equals(dataAddress.toBuffer()));
assert(state?.owner.equals(loader) && state.data.readUInt32LE(0) === 3);
const slot = Number(state.data.readBigUInt64LE(4));
assert.equal(state.data[12], 1, "Expected an upgradeable program");
const authority = new PublicKey(state.data.subarray(13, 45));
// Agave can produce v1 messages that web3.js 1.x cannot deserialize.
const response = await fetch(rpc.rpcEndpoint, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  signal: AbortSignal.timeout(15000),
  body: JSON.stringify({
    jsonrpc: "2.0",
    id: 1,
    method: "getTransaction",
    params: [
      signature,
      {
        encoding: "json",
        commitment: "finalized",
        maxSupportedTransactionVersion: 1,
      },
    ],
  }),
});
assert(response.ok, "Devnet RPC unavailable");
const { result: tx, error } = await response.json();
assert(!error, error?.message);
assert(tx?.meta && tx.meta.err === null, "Upgrade not finalized successfully");
assert.equal(tx.transaction.signatures[0], signature);
assert.equal(
  tx.slot,
  slot,
  "Signature does not match the latest deployment slot",
);
const message = tx.transaction.message;
const keys = [
  ...message.accountKeys,
  ...(tx.meta.loadedAddresses?.writable ?? []),
  ...(tx.meta.loadedAddresses?.readonly ?? []),
];
const signed = message.accountKeys.slice(
  0,
  message.header.numRequiredSignatures,
);
assert(signed.includes(authority.toBase58()), "Upgrade authority did not sign");
assert(
  message.instructions.some(
    (ix) =>
      keys[ix.programIdIndex] === loader.toBase58() &&
      Buffer.from(bs58.decode(ix.data)).equals(Buffer.from([3, 0, 0, 0])) &&
      keys[ix.accounts[0]] === dataAddress.toBase58() &&
      keys[ix.accounts[1]] === program.toBase58() &&
      keys[ix.accounts[6]] === authority.toBase58(),
  ),
  "Missing upgrade instruction for this program",
);
assert(
  state.data.subarray(45, 45 + bytes.length).equals(bytes),
  "Program bytes differ",
);
assert(
  state.data.subarray(45 + bytes.length).every((x) => x === 0),
  "Unexpected trailing data",
);
console.log({
  network: "devnet",
  program: program.toBase58(),
  slot,
  finalized: true,
  sha256: createHash("sha256").update(bytes).digest("hex"),
});
