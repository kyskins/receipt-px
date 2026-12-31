import { cookies } from "next/headers";
export const metadata = { title: "Beta terms" };
export default async function Page() {
  const ru = (await cookies()).get("px-lang")?.value === "ru";
  return (
    <main className="wrap page stack">
      <h1>{ru ? "Условия беты" : "Beta terms"}</h1>
      <section className="box stack">
        <p>
          {ru
            ? "Оценки для Solana, EVM-сетей, Bitcoin, TON и TRON могут запаздывать или быть неполными. Поддержка зависит от кошелька, сети и источника данных. Поиск адреса не подтверждает владение. Это не финансовая рекомендация."
            : "Estimates for Solana, EVM networks, Bitcoin, TON and TRON can be delayed or incomplete. Support depends on the wallet, network and data provider. A lookup is no proof of ownership. This is not financial advice."}
        </p>
        <p>
          {ru
            ? "Кредиты Sandbox и токены Devnet не обмениваются на деньги. Не отправляйте реальные средства. Денежные матчи отключены. Для их запуска потребуется проверка возраста и доступности в вашем регионе."
            : "Sandbox credits and Devnet tokens have no cash redemption. Never send real funds. Real-money matches are disabled. Age and regional eligibility would need verification before any real-money play."}
        </p>
      </section>
    </main>
  );
}
