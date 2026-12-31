"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Coins } from "pixelarticons/react/Coins.js";
import { Check } from "pixelarticons/react/Check.js";
import { short } from "@/lib/model";
import { api, CopyText, useApp } from "./shell";

type Grant = {
  amount: number;
  solAmount: number;
  devnetSol: number | null;
  hasFee: boolean | null;
  balance: number | null;
  status: "ready" | "pending" | "confirmed" | "failed";
  signature: string | null;
  nextAt: number | null;
};

export function TestTokens({ wallet, mint }: { wallet: string; mint: string }) {
  const { t, me } = useApp();
  const client = useQueryClient();
  const key = ["devnet-grant", me?.id, wallet, mint];
  const path = "stakes/faucet";
  const eligible = me?.signedWallet === wallet && !me?.viewAs;
  const query = useQuery({
    queryKey: key,
    queryFn: () => api<Grant>(path),
    enabled: eligible,
    retry: false,
    refetchInterval: ({ state }) =>
      state.data?.status === "pending"
        ? 4000
        : state.data?.hasFee === false
          ? 15000
          : 60000,
  });
  const claim = useMutation({
    mutationFn: () => api<Grant>(path, {}),
    retry: false,
    onSuccess: async (data) => {
      await client.cancelQueries({ queryKey: key });
      client.setQueryData(key, data);
    },
    onError: () => void query.refetch(),
  });
  const data = query.data;
  const pending = claim.isPending || data?.status === "pending";
  const confirmed = data?.status === "confirmed";
  const timeslot = data?.nextAt
    ? new Date(data.nextAt).toLocaleString(t("ru-RU", "en-GB"), {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      })
    : null;
  const retry = query.isError && !pending;
  return (
    <section
      className="box between tokenFaucet"
      aria-label={t("Тестовые токены", "Test tokens")}
    >
      <div className="faucetInfo" aria-live="polite">
        <strong className="mono">
          {data?.balance == null
            ? "—"
            : data.balance.toLocaleString("en-US", {
                maximumFractionDigits: 6,
              })}{" "}
          TEST SPL
          <small> · {short(wallet)}</small>
        </strong>
        {eligible && (
          <>
            <span className="mono">
              {data?.devnetSol == null
                ? "—"
                : data.devnetSol.toLocaleString("en-US", {
                    maximumFractionDigits: 9,
                  })}{" "}
              Devnet SOL
            </span>
            {data && (
              <strong className="mono">
                {t("За выдачу", "Per claim")} · {data.amount} TEST SPL +{" "}
                {data.solAmount} Devnet SOL
              </strong>
            )}
            {confirmed && data?.hasFee === false && (
              <small role="alert" className="error">
                {t(
                  "Не хватает Devnet SOL для комиссии. Скопируйте адрес, получите тестовые SOL в сети Devnet и обновите баланс.",
                  "You need Devnet SOL for fees. Copy your address, request SOL on Devnet and refresh the balance.",
                )}
              </small>
            )}
            <div className="row">
              <CopyText
                text={wallet}
                label={t("Скопировать адрес", "Copy address")}
              />
              <button
                type="button"
                disabled={query.isFetching || pending}
                onClick={() => void query.refetch()}
              >
                {t("Обновить баланс", "Refresh balance")}
              </button>
            </div>
          </>
        )}
        <small>
          {!eligible
            ? t(
                "Войдите основным кошельком.",
                "Sign in with your primary wallet.",
              )
            : pending
              ? t(
                  "Ждём подтверждения Devnet…",
                  "Waiting for Devnet confirmation…",
                )
              : confirmed
                ? t("Следующая выдача", "Next claim") + " · " + timeslot
                : data?.status === "failed"
                  ? t(
                      "Перевод не прошёл. Повторите запрос.",
                      "Transfer failed. Please retry.",
                    )
                  : t(
                      "Оба актива одной транзакцией раз в 24 часа. Адрес будет виден в Devnet.",
                      "Both assets in one transaction every 24 hours. Your address will be public on Devnet.",
                    )}
        </small>
        {!confirmed && !pending && (claim.error || query.error) && (
          <small className="error" role="alert">
            {(claim.error ?? query.error)?.message}
          </small>
        )}
        <div className="row">
          {data?.signature && (
            <a
              target="_blank"
              rel="noopener noreferrer"
              href={`https://explorer.solana.com/tx/${data.signature}?cluster=devnet`}
            >
              {t("Транзакция", "View transaction")} ↗
            </a>
          )}
          {(confirmed || claim.isError || query.isError) && (
            <a
              href="https://faucet.solana.com/"
              target="_blank"
              rel="noopener noreferrer"
            >
              {t("Дополнительные Devnet SOL", "Get extra Devnet SOL")} ↗
            </a>
          )}
        </div>
      </div>
      <button
        type="button"
        className={confirmed ? "" : "primary"}
        disabled={
          !eligible || pending || confirmed || (query.isLoading && !data)
        }
        onClick={() => (retry ? void query.refetch() : claim.mutate())}
      >
        {confirmed ? (
          <Check className="pixel-icon" />
        ) : (
          <Coins className="pixel-icon" />
        )}
        {pending
          ? t("Подтверждение…", "Confirming…")
          : confirmed
            ? t("Токены получены", "Tokens claimed")
            : retry
              ? t("Обновить статус", "Retry status")
              : t("Получить тестовые токены", "Get Test Tokens")}
      </button>
    </section>
  );
}
