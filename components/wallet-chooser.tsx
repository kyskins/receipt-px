"use client";
import { useEffect, useState, useRef, useReducer } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, useApp, CopyText, type Translate } from "./shell";
import { Tabs } from "./ui/pixel";
import { linkStep } from "@/lib/guards";
import type { WalletClient, Signer } from "./wallet";
import type { SolanaSigner } from "@/lib/solana-signer";
import { QRCodeSVG } from "qrcode.react";
import { choices, btc, ton, tron, walletConnect } from "./chain-connect";
const tabs = ["Solana", "EVM", "TON", "TRON", "Bitcoin"] as const;
type Tab = (typeof tabs)[number];

import { walletWait } from "@/lib/wallet-wait";
import { short } from "@/lib/model";

function feedback(error: unknown, t: Translate) {
  const message = error instanceof Error ? error.message : String(error);
  if (message === "QR expired")
    return t(
      "Время подключения истекло. Откройте новый QR-код.",
      "Connection timed out. Open a new QR code.",
    );
  if (
    message === "Wallet response timeout" ||
    /request expired|request has expired/i.test(message)
  )
    return t(
      "Ответ кошелька не получен. Закройте старый запрос на телефоне и повторите вход или отсканируйте новый QR-код.",
      "No wallet response. Dismiss the old request on your phone, then retry or scan a new QR code.",
    );
  if (message === "Wallet request cancelled")
    return t(
      "Ожидание отменено. Закройте старый запрос на телефоне.",
      "Stopped waiting. Dismiss the old request on your phone.",
    );
  if (
    /reject|denied|cancel/i.test(message) ||
    (error as { code?: number })?.code === 4001
  )
    return t("Запрос отменён.", "Request cancelled.");
  if (message.startsWith("Sign in with the original")) return message;
  if (/already|conflict|belongs/i.test(message))
    return t(
      "Адрес уже привязан или зарезервирован. Выберите другой.",
      "Address already linked or reserved. Choose another account.",
    );
  if (/Wallet changed|disconnected/i.test(message))
    return t(
      "Аккаунт изменился. Подключитесь повторно и проверьте адрес.",
      "Account changed. Reconnect and review the address.",
    );
  if (/Ethereum Mainnet/i.test(message))
    return t(
      "Выберите Ethereum Mainnet в кошельке и повторите.",
      "Select Ethereum Mainnet in your wallet and retry.",
    );
  if (
    /No Solana|signing unavailable|unsupported method|not supported/i.test(
      message,
    )
  )
    return t(
      "Разрешите сайту доступ к аккаунту Solana с подписью сообщений. Для 0x выберите Ethereum.",
      "Allow a Solana account with message signing in site permissions. For 0x, choose Ethereum.",
    );
  if (/Ledger/i.test(message))
    return t(
      "Проверьте USB, разблокируйте Ledger и откройте обновлённое приложение Solana. Закройте Ledger Live.",
      "Unlock Ledger, open the updated Solana app, close Ledger Live and check the USB connection.",
    );
  if (/Finish the USD/i.test(message))
    return t("Сначала завершите раунд USD.", "Finish your USD round first.");
  if (/limit reached/i.test(message))
    return t("Достигнут лимит кошельков.", "Wallet limit reached.");
  if (/pending|already processing/i.test(message))
    return t(
      "Завершите предыдущий запрос в расширении.",
      "Complete the pending request in the extension.",
    );
  if (
    /chain|network/i.test(message) &&
    /invalid|wrong|mismatch|match/i.test(message)
  )
    return t(
      "Проверьте сеть Solana. Для Devnet в Phantom откройте Настройки → Настройки разработчика → Тестовый режим → Solana Devnet и повторите вход.",
      "Check your Solana network. For Devnet in Phantom, open Settings → Developer Settings → Testnet Mode → Solana Devnet, then sign in again.",
    );
  if (/domain|origin|uri mismatch/i.test(message))
    return t(
      "Кошелёк не подтвердил домен. Сверьте адрес сайта и порт.",
      "The wallet could not confirm the domain. Check the site address and port.",
    );
  if (message === "Signed message mismatch")
    return t(
      "Кошелёк вернул изменённое сообщение или неверный формат подписи. Вход остановлен.",
      "The wallet returned different message bytes or an invalid signature format. Sign-in stopped.",
    );
  if (message === "Invalid signature")
    return t(
      "Сервер не подтвердил подпись. Сверьте аккаунт и повторите вход.",
      "Server signature verification failed. Check the selected account and retry.",
    );
  if (/signature|mismatch/i.test(message))
    return t(
      "Не удалось подтвердить подпись адреса. Проверьте аккаунт и формат подписи.",
      "Signature could not be verified. Check the selected account and signing support.",
    );
  return t(
    "Подключение не удалось. Проверьте разрешения сайта и запрос в расширении.",
    "Connection failed. Check site permissions and the wallet prompt.",
  );
}
type Linked = {
  all: { walletAddress: string; loginEnabled: boolean }[];
  keys: { walletAddress: string }[];
  ethereum: { address: string }[];
  extra: { verified: boolean }[];
  max: number;
};
export type MobileSign = {
  signal: AbortSignal;
  stage: (step: "phone" | "verify") => void;
};
type Props = {
  external: (
    name: string,
    family: string,
    reply: {
      address: string;
      signature: string;
      nonce: string;
      proof?: unknown;
    },
  ) => Promise<void>;
  close: () => void;
  wallet?: WalletClient;
  linking: boolean;
  authorize: (
    signer: Signer,
    address: string,
    mobile?: MobileSign,
  ) => Promise<void>;
};
function ExternalProof({
  family,
  linking,
  disabled,
  external,
}: {
  family: "Bitcoin" | "TRON";
  linking: boolean;
  disabled: boolean;
  external: Props["external"];
}) {
  const { t } = useApp();
  const [address, setAddress] = useState("");
  const [proof, setProof] = useState<{ message: string; nonce: string }>();
  const [signature, setSignature] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const tron = family === "TRON";
  const chainFamily = family.toUpperCase();
  const valid = tron
    ? /^(?:0x)?[0-9a-fA-F]{130}$/.test(signature)
    : /^[A-Za-z0-9+/]{80,510}={0,2}$/.test(signature);
  return (
    <details>
      <summary>
        {t("Подписать в другом приложении", "Sign in another app")} ·{" "}
        {tron ? "TRON V2" : "BIP-322 / BIP-137"}
      </summary>
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault();
          if (disabled || pending) return;
          setPending(true);
          setError("");
          try {
            if (!proof) {
              const data = await api<{ message: string; nonce: string }>(
                "wallets/auth/nonce",
                {
                  address: address.trim(),
                  chainFamily,
                  intent: linking ? "LINK" : "LOGIN",
                },
              );
              if (
                !data.message.startsWith(location.host + "\n") ||
                !data.message.includes(
                  "\nURI: " + location.origin + "\nNonce: " + data.nonce + "\n",
                )
              )
                throw Error("Wrong site or challenge");
              setProof(data);
            } else if (valid) {
              await external(family + " external", chainFamily, {
                address: address.trim(),
                nonce: proof.nonce,
                signature:
                  tron && !signature.startsWith("0x")
                    ? "0x" + signature
                    : signature,
              });
            }
          } catch (e) {
            setError(e instanceof Error ? e.message : feedback(e, t));
          } finally {
            setPending(false);
          }
        }}
      >
        <p>
          {t(
            "Нужна функция подписи сообщения в кошельке. Подпишите точный текст за 5 минут. Вставьте только подпись.",
            "Requires message signing in your wallet. Sign the exact text within 5 minutes. Paste only the signature.",
          )}
        </p>
        <input
          required
          aria-label={t("Публичный адрес", "Public address")}
          placeholder={tron ? "T…" : "bc1… / 1… / 3…"}
          autoComplete="off"
          spellCheck={false}
          disabled={disabled || pending || !!proof}
          value={address}
          maxLength={100}
          onChange={(e) => setAddress(e.target.value)}
          pattern={
            tron
              ? "T[1-9A-HJ-NP-Za-km-z]{33}"
              : "(?:[13]|bc1|BC1)[a-zA-Z0-9]{13,88}"
          }
        />
        {proof && (
          <>
            <textarea
              readOnly
              rows={7}
              aria-label={t("Сообщение для подписи", "Message to sign")}
              value={proof.message}
            />
            <CopyText
              text={proof.message}
              label={t("Скопировать сообщение", "Copy message")}
            />
            <input
              required
              autoComplete="off"
              spellCheck={false}
              aria-label={t("Подпись", "Signature")}
              placeholder={tron ? "Signature · hex" : "Signature · Base64"}
              maxLength={512}
              value={signature}
              onChange={(e) => setSignature(e.target.value.trim())}
            />
            <button
              type="button"
              disabled={pending || disabled}
              onClick={() => {
                setProof(undefined);
                setError("");
                setSignature("");
              }}
            >
              {t("Начать заново", "Start over")}
            </button>
          </>
        )}
        <button
          className="primary"
          disabled={disabled || pending || (proof ? !valid : !address.trim())}
        >
          {proof
            ? t("Проверить подпись", "Verify signature")
            : t("Получить сообщение", "Get message")}
        </button>
        {error && (
          <p role="alert" className="loss">
            {error}
          </p>
        )}
      </form>
    </details>
  );
}
export function MultiWalletModal({
  wallet,
  linking,
  authorize,
  close,
  external,
}: Props) {
  const { t, me, busy } = useApp();
  const [phase, setPhase] = useState<"prepare" | "phone" | "verify" | "">("");
  const [scanning, setScanning] = useState(false);
  const [network, networkSet] = useState<Tab>("Solana");
  const [selected, select] = useState<Signer>();
  const mobile = selected?.name === "WalletConnect";
  const [choice, choose] = useState("");
  const [error, report] = useState("");
  const [connecting, wait] = useState(false);
  const [ledger, loadLedger] = useState<typeof import("./ledger")>();
  const [index, setIndex] = useState("0"),
    [change, setChange] = useState(true);
  const device = useRef<SolanaSigner | undefined>(undefined);
  const [, redraw] = useReducer((v) => v + 1, 0);
  const config = useQuery({
    queryKey: ["chains"],
    queryFn: () =>
      api<{
        chains: { chainFamily: string; supportsAuth: boolean }[];
        projectId: string | null;
        demo: boolean;
      }>("chains"),
  });
  const list = [
    ...new Set(
      config.data?.chains
        .filter((c) => c.supportsAuth)
        .map((c) => tabs.find((t) => t.toUpperCase() === c.chainFamily))
        .filter((v): v is Tab => !!v) ?? tabs,
    ),
  ];
  const current = list.includes(network) ? network : list[0];
  const eth = current === "EVM",
    other = current && current !== "Solana" && !eth;
  const [uri, qr] = useState("");
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  async function request(
    name: string,
    fn: (signal: AbortSignal) => Promise<{
      address: string;
      nonce: string;
      signature: string;
      proof?: unknown;
    }>,
  ) {
    const c = new AbortController();
    controller.current = c;
    wait(true);
    report("");
    try {
      const reply = await fn(c.signal);
      c.signal.throwIfAborted();
      qr("");
      await external(name, current.toUpperCase(), reply);
    } catch (e) {
      if (!c.signal.aborted)
        report(e instanceof Error ? e.message : feedback(e, t));
    } finally {
      c.abort();
      qr("");
      wait(false);
    }
  }
  async function scan() {
    if (!config.data?.projectId || disabled) return;
    reset();
    networkSet("EVM");
    setScanning(true);
    const c = new AbortController();
    controller.current = c;
    wait(true);
    report("");
    try {
      const s = await walletWait(
        walletConnect(config.data.projectId, qr, c.signal),
        c.signal,
        240000,
        "QR expired",
      );
      qr("");
      await connect(s);
    } catch (e) {
      if (!c.signal.aborted) report(feedback(e, t));
    } finally {
      c.abort();
      setScanning(false);
      wait(false);
      qr("");
    }
  }
  const linked = useQuery({
    queryKey: ["wallets"],
    queryFn: () => api<Linked>("wallets"),
    enabled: linking && !!me,
  });
  const keys = linked.data?.keys ?? [],
    all = linked.data?.all ?? [];
  const limit =
    linking &&
    !!linked.data &&
    all.every((k) => k.loginEnabled) &&
    all.length >= linked.data.max;
  const disabled = busy || connecting || limit || (linking && !linked.data);
  const options = (eth ? wallet?.ethereum : wallet?.options) ?? [];
  const accounts = selected?.accounts() ?? [];
  const known = eth
    ? all.filter((a) => a.loginEnabled).map((a) => a.walletAddress)
    : keys.map((k) => k.walletAddress);
  const taken = (a: string) =>
    linking && linkStep(eth ? a.toLowerCase() : a, known) === "switch";
  const picked = accounts.includes(choice)
    ? choice
    : accounts.length === 1
      ? accounts[0]
      : "";
  const ready = picked && !taken(picked);
  const hardware = selected && "hardware" in selected && selected.hardware;
  useEffect(
    () =>
      selected?.subscribe?.(() => {
        choose("");
        redraw();
      }),
    [selected],
  );
  useEffect(
    () => () => {
      void device.current?.disconnect().catch(() => {});
    },
    [],
  );
  function reset() {
    void device.current?.disconnect().catch(() => {});
    device.current = undefined;
    select(undefined);
    choose("");
    report("");
    loadLedger(undefined);
  }
  async function connect(s: Signer, refresh = false) {
    if (disabled) return;
    wait(true);
    report("");
    choose("");
    try {
      const list = await s.connect(refresh);
      if (!list.length) throw Error("Wallet disconnected");
      select(s);
      if (list.length === 1) choose(list[0]);
    } catch (e) {
      report(feedback(e, t));
    } finally {
      wait(false);
    }
  }
  async function confirm() {
    if (disabled || !selected || !ready) return;
    report("");
    try {
      const c = new AbortController();
      controller.current = c;
      if (mobile) setPhase("prepare");
      await authorize(
        selected,
        picked,
        mobile ? { signal: c.signal, stage: setPhase } : undefined,
      );
      if (linking) choose("");
    } catch (e) {
      report(feedback(e, t));
    } finally {
      setPhase("");
    }
  }
  async function prepareLedger() {
    wait(true);
    report("");
    try {
      loadLedger(await import("./ledger"));
    } catch {
      report(feedback(Error("Ledger"), t));
    } finally {
      wait(false);
    }
  }
  return (
    <div className="stack walletPicker">
      {linking && linked.data && (
        <small>
          {all.length} / {linked.data.max} ·{" "}
          {t(
            "По одной подписи для каждого адреса",
            "One signature per address",
          )}
        </small>
      )}
      {!selected && !ledger && (
        <div className="chainTabs">
          <Tabs
            items={list}
            value={current}
            set={(v) => {
              if (!connecting) {
                reset();
                networkSet(v);
              }
            }}
          />
          {list.includes("EVM") &&
            (config.data?.projectId ? (
              <button disabled={disabled} onClick={scan}>
                QR / WalletConnect · Ethereum ↗
              </button>
            ) : (
              <small>
                QR / WalletConnect · {t("не настроен", "not configured")}
              </small>
            ))}
        </div>
      )}
      <small>
        {linking
          ? t(
              "Новый адрес сможет входить в этот профиль.",
              "This address will be able to sign in to this profile.",
            )
          : t("Выберите сеть для входа.", "Choose a network to sign in.")}
      </small>
      {config.data?.demo && <small className="tag">DEMO DATA · BALANCES</small>}
      {linking && linked.isError && (
        <button onClick={() => linked.refetch()}>
          {t("Повторить загрузку кошельков", "Retry loading wallets")}
        </button>
      )}
      {limit && (
        <p role="status">
          {t(
            "Достигнут лимит кошельков. Отвяжите один в профиле.",
            "Wallet limit reached. Unlink one in your profile.",
          )}
        </p>
      )}
      {scanning && (
        <small role="status">
          {t(
            "Откройте сканер WalletConnect в мобильном кошельке. Подключите Ethereum, затем нажмите «Подписать» на сайте.",
            "Scan with WalletConnect in your mobile wallet. Connect Ethereum, then select Sign in or Sign to link here.",
          )}
        </small>
      )}
      {uri && (
        <div className="stack qrConnect">
          <QRCodeSVG value={uri} size={208} marginSize={3} />
          <a className="btn" href={uri}>
            Open wallet ↗
          </a>
          <button onClick={() => controller.current?.abort()}>Cancel</button>
        </div>
      )}
      {scanning ? (
        !uri && (
          <button onClick={() => controller.current?.abort()}>
            {t("Отмена", "Cancel")}
          </button>
        )
      ) : !current ? (
        <p>Connections paused</p>
      ) : other ? (
        <div className="stack">
          {current === "TON"
            ? choices().TON.map(([name, found]) => (
                <button
                  key={name}
                  disabled={disabled}
                  onClick={() =>
                    request(name, (signal) => ton(name, linking, qr, signal))
                  }
                >
                  {name} · {found ? "DETECTED" : "QR / MOBILE"}
                </button>
              ))
            : current === "TRON"
              ? choices().TRON.map(([name, w, url]) =>
                  w ? (
                    <button
                      key={name}
                      disabled={disabled}
                      onClick={() => request(name, () => tron(w, linking))}
                    >
                      {name} · DETECTED
                    </button>
                  ) : (
                    <a key={name} href={url} target="_blank" rel="noreferrer">
                      {name} · Install ↗
                    </a>
                  ),
                )
              : choices().Bitcoin.map(([name, w, url]) =>
                  w ? (
                    <button
                      key={name}
                      disabled={disabled}
                      onClick={() => request(name, () => btc(name, w, linking))}
                    >
                      {name} · DETECTED
                    </button>
                  ) : (
                    <a key={name} href={url} target="_blank" rel="noreferrer">
                      {name} · Install ↗
                    </a>
                  ),
                )}
          {(current === "TRON" || current === "Bitcoin") && (
            <ExternalProof
              key={current}
              family={current}
              linking={linking}
              disabled={disabled}
              external={external}
            />
          )}
        </div>
      ) : selected ? (
        <section className="box stack linkSteps" aria-live="polite">
          <small>
            {selected.name} / {network}
          </small>
          <div className="stack walletChoices">
            {accounts.map((a) => (
              <button
                className="accountChoice"
                key={a}
                aria-pressed={picked === a}
                disabled={busy || connecting || taken(a)}
                onClick={() => {
                  choose(a);
                  report("");
                }}
              >
                <span>{short(a)}</span>
                <span>
                  {taken(a)
                    ? t("Уже привязан", "Already linked")
                    : picked === a
                      ? t("Выбран", "Selected")
                      : t("Выбрать", "Select")}
                </span>
              </button>
            ))}
          </div>
          {ready ? (
            <>
              <small>
                {t(
                  "Проверьте адрес перед подписью",
                  "Review address before signing",
                )}
              </small>
              <code>{picked}</code>
              <button className="primary" disabled={disabled} onClick={confirm}>
                {busy
                  ? phase === "verify"
                    ? t("Проверяем подпись…", "Verifying signature…")
                    : phase === "prepare"
                      ? t("Запрашиваем сообщение…", "Preparing message…")
                      : t("Ожидаем подпись…", "Waiting for signature…")
                  : linking
                    ? t("Подписать привязку", "Sign to link wallet")
                    : t("Подписать и войти", "Sign in")}
              </button>
            </>
          ) : (
            <p>
              {accounts.some((a) => !taken(a))
                ? t("Выберите адрес из списка.", "Choose an address above.")
                : hardware
                  ? t(
                      "Выберите другой номер аккаунта Ledger.",
                      "Choose another Ledger account index.",
                    )
                  : t(
                      "В расширении откройте подключения сайта и разрешите другой аккаунт. Затем подключитесь повторно.",
                      "Open site permissions in the extension, allow another account, then reconnect.",
                    )}
            </p>
          )}
          {phase === "phone" && (
            <>
              <small role="status">
                {t(
                  "Оставьте кошелёк открытым на телефоне. Если ответ не приходит, отмените ожидание и подключитесь заново.",
                  "Keep the wallet open on your phone. If the response is delayed, stop waiting and reconnect.",
                )}
              </small>
              <button onClick={() => controller.current?.abort()}>
                {t("Отменить ожидание", "Stop waiting")}
              </button>
            </>
          )}
          {mobile && !busy && (
            <button disabled={disabled} onClick={scan}>
              {t("Новый QR-код", "Scan a new QR code")}
            </button>
          )}
          {!hardware && !mobile && (
            <button disabled={disabled} onClick={() => connect(selected, true)}>
              {eth
                ? t("Разрешить ещё аккаунты", "Allow more accounts")
                : t(
                    "Сменить аккаунт · Переподключить",
                    "Switch account · Reconnect",
                  )}
            </button>
          )}
        </section>
      ) : ledger ? (
        <section className="box stack">
          <small>LEDGER / SOLANA · USB</small>
          <p>
            {t(
              "Разблокируйте Ledger, откройте приложение Solana и закройте Ledger Live. Сверьте адрес на экране устройства.",
              "Unlock Ledger, open the Solana app and close Ledger Live. Match the address on your device.",
            )}
          </p>
          <label>
            {t("Индекс аккаунта", "Account index")}
            <input
              type="number"
              value={index}
              min={0}
              max={99}
              disabled={connecting}
              onChange={(e) => setIndex(e.target.value)}
            />
          </label>
          <label>
            {t("Путь", "Path")}
            <select
              disabled={connecting}
              value={change ? "change" : "account"}
              onChange={(e) => setChange(e.target.value === "change")}
            >
              <option value="change">44′/501′/{index}′/0′</option>
              <option value="account">44′/501′/{index}′</option>
            </select>
          </label>
          <button
            className="primary"
            disabled={disabled || !/^\d{1,2}$/.test(index)}
            onClick={() => {
              try {
                const s = ledger.ledgerSigner(Number(index), change);
                device.current = s;
                void connect(s);
              } catch {
                report(feedback(Error("Ledger"), t));
              }
            }}
          >
            {t("Выбрать устройство USB", "Choose USB device")}
          </button>
        </section>
      ) : (
        <>
          {options.map((s, i) => (
            <button
              className="primary"
              disabled={disabled}
              key={s.name + i}
              onClick={() => connect(s)}
            >
              {s.name} · DETECTED →
            </button>
          ))}
          {!options.length && wallet && (
            <>
              <p>
                {eth
                  ? t(
                      "Откройте сайт в браузере с MetaMask или другим Ethereum-кошельком.",
                      "Open this site in a browser with MetaMask or another Ethereum wallet.",
                    )
                  : t(
                      "Расширение Solana не найдено. Проверьте доступ к этому сайту.",
                      "No Solana extension detected. Check access to this site.",
                    )}
              </p>
              <CopyText
                text={location.href}
                label={t("Скопировать ссылку", "Copy page link")}
              />
            </>
          )}
          {!eth &&
            ("hid" in navigator && window.isSecureContext ? (
              <button onClick={prepareLedger} disabled={disabled}>
                Ledger · USB →
              </button>
            ) : (
              <small>
                {t(
                  "Для Ledger по USB откройте сайт в Chrome или Edge.",
                  "For Ledger USB, open this site in Chrome or Edge.",
                )}
              </small>
            ))}
          {!options.some((o) => /metamask/i.test(o.name)) && (
            <details>
              <summary>MetaMask · {t("Нет в списке?", "Not listed?")}</summary>
              <p>
                {t(
                  "Обновите MetaMask, разрешите расширению доступ к этому сайту и перезагрузите страницу. Для Solana нужен аккаунт с адресом Solana.",
                  "Update MetaMask, allow the extension on this site, then reload. For Solana, select an account with a Solana address.",
                )}
              </p>
              <a
                href="https://metamask.io/download/"
                target="_blank"
                rel="noopener noreferrer"
              >
                Get MetaMask ↗
              </a>
            </details>
          )}
          {!eth && !options.some((o) => o.name === "Phantom") && (
            <a
              href="https://phantom.com/download"
              target="_blank"
              rel="noopener noreferrer"
            >
              Get Phantom ↗
            </a>
          )}
          {!eth && location.protocol === "https:" && (
            <a
              href={
                "https://phantom.com/ul/browse/" +
                encodeURIComponent(location.href) +
                "?ref=" +
                encodeURIComponent(location.origin)
              }
            >
              Phantom Mobile ↗
            </a>
          )}
        </>
      )}
      {!selected && !ledger && wallet && (
        <button disabled={connecting || busy} onClick={wallet.rescan}>
          {t("Обновить список расширений", "Rescan extensions")}
        </button>
      )}
      {linking && (
        <button disabled={connecting || busy} onClick={close}>
          {t("Готово", "Done")}
        </button>
      )}
      {connecting && (
        <small role="status">{t("Ожидаем подключения…", "Connecting…")}</small>
      )}
      {error && (
        <p className="loss" role="alert">
          {error}
        </p>
      )}
      {(selected || ledger) && (
        <button disabled={busy || connecting} onClick={reset}>
          {t("Назад к кошелькам", "Back to wallets")}
        </button>
      )}
      <small>
        {t(
          "Только подпись сообщения. Не вводите seed-фразу. Переводов и комиссий нет.",
          "Message only. No transfers or fees. Never enter your recovery phrase.",
        )}
      </small>
    </div>
  );
}
