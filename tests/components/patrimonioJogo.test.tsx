// @ts-nocheck
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import { HeroPanel } from "../../src/components/patrimonio/game/HeroPanel";
import { InventoryList, ReviewPanel } from "../../src/components/patrimonio/game/ReviewPanel";
import { BestiaryPanel } from "../../src/components/patrimonio/game/BestiaryPanel";
import { ChronicleBook, SeasonPanel } from "../../src/components/patrimonio/game/SeasonPanel";
import { SettingsForm } from "../../src/components/patrimonio/game/SettingsForm";
import { Chest } from "../../src/components/patrimonio/game/Chest";

const noop = () => {};
const entry = (trigger, over = {}) => ({
  trigger, creature: "Criatura sem nome", commonHour: null, total: 0, heldCount: 0, givenUpCount: 0,
  boughtCount: 0, savedCents: 0, lastSeenAt: null, ...over,
});

const review = (over = {}) => ({
  id: "r1", weekStart: "2026-12-06", status: "open", isReviewDay: false,
  steps: { transfersConfirmed: false, balancesUpdated: false, bestiarySeen: false, chestOpened: false },
  pendingTransfers: [{ id: "m1" }, { id: "m2" }], reward: null, pendingChests: [], ...over,
});

const reviewHtml = (r, extra = {}) =>
  renderToStaticMarkup(
    <ReviewPanel review={r} busy={false} error={null} onAction={noop} onOpenOldChest={noop} balancesHref="#potes" revealed={null} {...extra} />,
  );

describe("telas do jogo do Patrimônio", () => {
  test("herói: nível, XP que falta, encontros e eventos", () => {
    const html = renderToStaticMarkup(
      <HeroPanel hero={{
        xp: 210, level: 2, levelStartXp: 100, nextLevelXp: 300, xpIntoLevel: 110, xpForNextLevel: 200,
        seasonEncountersWon: 12, recentEvents: [{ action: "chest_opened", xp: 10, createdAt: Date.UTC(2026, 11, 6, 21) }],
      }} />,
    );
    expect(html).toContain(">2<");
    expect(html).toContain("faltam 90 XP para o nível 3");
    expect(html).toContain(">12<");
    expect(html).toContain("encontros vencidos na temporada");
    expect(html).toContain("Baú aberto");
    expect(html).toContain('aria-valuenow="110"');
  });

  test("revisão: os 4 passos em ordem, só o atual tem ação, pendências contadas", () => {
    const html = reviewHtml(review());
    const order = ["Transferências pendentes", "Saldos dos potes", "Bestiário da semana", "Baú"].map((s) => html.indexOf(s));
    expect(order.every((i, k) => i >= 0 && (k === 0 || i > order[k - 1]))).toBe(true);
    expect(html).toContain("2 transferências sugeridas esperam");
    expect(html).toContain("Revisei");
    expect(html).not.toContain("Abrir o baú");
  });

  test("revisão: no passo 2 mostra o atalho para os potes; no 4 o baú", () => {
    const s2 = reviewHtml(review({ steps: { transfersConfirmed: true, balancesUpdated: false, bestiarySeen: false, chestOpened: false } }));
    expect(s2).toContain('href="#potes"');
    const s4 = reviewHtml(review({ steps: { transfersConfirmed: true, balancesUpdated: true, bestiarySeen: true, chestOpened: false } }));
    expect(s4).toContain("Abrir o baú");
    expect(s4).toContain('data-lid="closed"');
  });

  test("baú aberto: prêmio e animação desligável por prefers-reduced-motion", () => {
    const html = reviewHtml(
      review({ status: "done", steps: { transfersConfirmed: true, balancesUpdated: true, bestiarySeen: true, chestOpened: true } }),
      { revealed: { id: "w", kind: "scroll", name: "Pergaminho de compra livre", description: null, maxCents: 15000, usedAt: null, createdAt: 1 } },
    );
    expect(html).toContain("Pergaminho de compra livre");
    expect(html).toMatch(/R\$\s*150,00/);
    expect(html).toContain("motion-reduce:transition-none");
    const open = renderToStaticMarkup(<Chest open />);
    expect(open).toContain('data-lid="open"');
  });

  test("revisão: baú de semana anterior fechado aparece", () => {
    const html = reviewHtml(review({ pendingChests: [{ reviewId: "old", weekStart: "2026-11-29" }] }));
    expect(html).toContain("Abrir o baú da semana de");
  });

  test("inventário: pergaminhos disponíveis e verba restante", () => {
    const html = renderToStaticMarkup(
      <InventoryList rewards={{
        inventory: [{ id: "a", kind: "decoration", name: "Sino da torre", description: null, maxCents: null, usedAt: null, createdAt: 1 }],
        scrolls: [{ id: "b", kind: "scroll", name: "Pergaminho", description: null, maxCents: 10000, usedAt: null, createdAt: 1 }],
        funBudgetLeftCents: 20000,
      }} />,
    );
    expect(html).toContain("Sino da torre");
    expect(html).toMatch(/até R\$\s*100,00/);
    expect(html).toMatch(/R\$\s*200,00/);
  });

  test("bestiário: criaturas com desenho, contagem semanal e da temporada, vilão", () => {
    const html = renderToStaticMarkup(
      <BestiaryPanel bestiary={{
        weekStart: "2026-12-06", scope: "season",
        villain: { trigger: "tedio", creature: "O Tédio das 23h", total: 3 },
        weekEntries: [entry("tedio", { creature: "O Tédio das 23h", total: 3, heldCount: 2, boughtCount: 1 }), entry("estresse"), entry("anuncio"), entry("outro")],
        entries: [entry("tedio", { creature: "O Tédio das 23h", total: 5, heldCount: 4 }), entry("estresse"), entry("anuncio"), entry("outro")],
      }} />,
    );
    expect(html).toContain("O Tédio das 23h (3)");
    expect(html).toContain("Na temporada: 5 aparições, segurou 4");
    expect(html).toContain("Ainda não apareceu");
    expect((html.match(/<svg/g) ?? []).length).toBeGreaterThanOrEqual(5);
  });

  test("temporada: chefe, capítulos desbloqueados e bloqueados, crônicas", () => {
    const html = renderToStaticMarkup(
      <SeasonPanel season={{
        id: "s", number: 2, title: "O Inverno", boss: "O Dragão do Rotativo", status: "active", startsAt: 1, endsAt: Date.UTC(2027, 2, 1),
        chapters: [{ title: "A muralha", text: "Texto liberado", unlockedAt: 5 }, { title: "O portão", text: "Segredo", unlockedAt: null }],
        items: [{ name: "Escudo", description: null }], chronicle: [], rewards: [],
      }} />,
    );
    expect(html).toContain("O Dragão do Rotativo");
    expect(html).toContain("Texto liberado");
    expect(html).not.toContain("Segredo");
    expect(html).toContain("1/2");
    const book = renderToStaticMarkup(
      <ChronicleBook seasons={[{ id: "a", number: 1, title: "Primeira", boss: "B", status: "finished", startsAt: 1, endsAt: 2, chapters: [], items: [], rewards: [], chronicle: [{ at: 3, text: "Guardado nos potes: R$ 10,00." }] }]} />,
    );
    expect(book).toContain("Guardado nos potes: R$ 10,00.");
    expect(renderToStaticMarkup(<ChronicleBook seasons={[]} />)).toContain("primeira página");
  });

  test("ajustes: verba, teto e meses com o alvo da reserva", () => {
    const html = renderToStaticMarkup(
      <SettingsForm
        settings={{ funBudgetCents: 40000, scrollMaxCents: 15000, reserveMonths: 6, avgMonthlySpendCents: 200000, reserveTargetCents: 1200000 }}
        busy={false} error={null} saved={false} onSave={noop}
      />,
    );
    expect(html).toContain('value="400,00"');
    expect(html).toContain('value="150,00"');
    expect(html).toContain('value="6"');
    expect(html).toMatch(/R\$\s*12\.000,00/);
  });
});
