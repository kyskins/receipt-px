"use client";
import Link from "next/link";
import { useSyncExternalStore } from "react";
import { useApp } from "@/components/shell";
import { Lock } from "pixelarticons/react/Lock.js";
const subscribe = () => () => {};
export default function Connect() {
  const { t, login, me, busy, installed } = useApp();
  const host = useSyncExternalStore(
    subscribe,
    () => location.host,
    () => "",
  );
  return (
    <main className="wrap page authPage">
      <section className="panel stack gate">
        <div className="between">
          <span className="row mono">
            <Lock className="pixel-icon" /> MULTI-CHAIN
          </span>
          <small>{host}</small>
        </div>
        <h1>{t("Войти с кошельком", "Connect a wallet")}</h1>
        <p>
          {t(
            "Сверьте домен и адрес в вашем кошельке. Подпишите только сообщение о входе. Транзакций и комиссий нет.",
            "Check the domain and wallet address in your wallet. Sign only the login message. No transactions or fees.",
          )}
        </p>
        <div
          role="status"
          className={"walletStatus mono " + (installed || me ? "positive" : "")}
        >
          {me
            ? t("Сессия подтверждена", "Session verified")
            : "Solana · EVM · TON · TRON · Bitcoin"}
        </div>
        {me ? (
          <Link className="btn primary" href="/profile">
            {t("Открыть профиль", "Open profile")}
          </Link>
        ) : (
          <button
            className="primary"
            disabled={busy || !host || installed === undefined}
            onClick={login}
          >
            {busy
              ? t("Проверьте запрос…", "Check your wallet…")
              : t("Выбрать кошелёк", "Choose wallet")}
          </button>
        )}
      </section>
    </main>
  );
}
