"use client";
import { useEffect, useState, useRef, useReducer } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, useApp, CopyText, type Translate } from "./shell";
import { Tabs } from "./ui/pixel";
import { linkStep } from "@/lib/guards";
import type { WalletClient, Signer } from "./wallet";
import type { SolanaSigner } from "@/lib/solana-signer";
import { AddAddress } from "./portfolio";
import { short } from "@/lib/model";

function feedback(error: unknown, t: Translate) {
  const message = error instanceof Error ? error.message : String(error);
  if (
    /reject|denied|cancel/i.test(message) ||
    (error as { code?: number })?.code === 4001
  )
    return t("Запрос отменён.", "Request cancelled.");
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
      "Сеть в кошельке не совпадает с сетью входа. Проверьте сеть Solana и повторите вход.",
      "Wallet network mismatch. Check the Solana network and sign in again.",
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
  keys: { walletAddress: string }[];
  ethereum: { address: string }[];
  extra: { verified: boolean }[];
  max: number;
};
type Props = {
  close: () => void;
  wallet?: WalletClient;
  linking: boolean;
  authorize: (signer: Signer, address: string) => Promise<void>;
};
export function WalletChooser({ wallet, linking, authorize, close }: Props) {
  const { t, me, busy } = useApp();
  const [network, networkSet] = useState<"Solana" | "Ethereum">("Solana");
  const [selected, select] = useState<Signer>();
  const [choice, choose] = useState("");
  const [error, report] = useState("");
  const [connecting, wait] = useState(false);
  const [ledger, loadLedger] = useState<typeof import("./ledger")>();
  const [index, setIndex] = useState("0"),
    [change, setChange] = useState(true);
  const device = useRef<SolanaSigner | undefined>(undefined);
  const [, redraw] = useReducer((v) => v + 1, 0);
  const eth = network === "Ethereum";
  const linked = useQuery({
    queryKey: ["wallets"],
    queryFn: () => api<Linked>("wallets"),
    enabled: linking && !!me,
  });
  const keys = linked.data?.keys ?? [],
    ethereum = linked.data?.ethereum ?? [];
  const limit =
    linking &&
    !!linked.data &&
    keys.length +
      ethereum.length +
      linked.data.extra.filter((x) => x.verified).length >=
      linked.data.max;
  const disabled = busy || connecting || limit || (linking && !linked.data);
  const options = (eth ? wallet?.ethereum : wallet?.options) ?? [];
  const accounts = selected?.accounts() ?? [];
  const known = eth
    ? ethereum.map((a) => a.address)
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
      await authorize(selected, picked);
      if (linking) choose("");
    } catch (e) {
      report(feedback(e, t));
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
          {keys.length +
            ethereum.length +
            linked.data.extra.filter((a) => a.verified).length}{" "}
          / {linked.data.max} ·{" "}
          {t(
            "По одной подписи для каждого адреса",
            "One signature per address",
          )}
        </small>
      )}
      {linking && !selected && !ledger && (
        <Tabs
          items={["Solana", "Ethereum"] as const}
          value={network}
          label={(v) => (v === "Ethereum" ? "Ethereum · 0x" : v)}
          set={(v) => {
            if (!connecting) {
              reset();
              networkSet(v);
            }
          }}
        />
      )}
      <p>
        {eth
          ? t(
              "Выберите аккаунты 0x в Ethereum Mainnet. Каждый подписанный адрес входит в портфель USD. Вход доступен через Solana.",
              "Select 0x accounts on Ethereum Mainnet. Each signed address counts toward your USD portfolio. Sign-in uses Solana.",
            )
          : linking
            ? t(
                "После привязки с этого адреса Solana можно будет войти в профиль.",
                "This Solana address will be able to sign in to your profile.",
              )
            : t(
                "Для входа выберите Solana-кошелёк и подтвердите адрес.",
                "Choose a Solana wallet and verify your address.",
              )}
      </p>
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
      {selected ? (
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
                  ? t("Ожидаем подпись…", "Waiting for signature…")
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
          {!hardware && (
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
              {s.name} →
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
      {linking && !selected && !ledger && !connecting && !busy && (
        <div className="stack portfolio">
          {!limit && <AddAddress verify />}
          <AddAddress />
        </div>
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
