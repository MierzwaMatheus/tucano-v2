import { describe, expect, test } from "vitest";
import { gatekeyFrontConfig } from "../../src/lib/gatekey";

describe("gatekeyFrontConfig", () => {
  test("sem variáveis, é a produção", () => {
    expect(gatekeyFrontConfig({})).toEqual({
      issuer: "https://auth.mmlo.app/t/mmlo",
      clientId: "tucano",
      accountUrl: "https://auth.mmlo.app/conta",
    });
  });

  test("com variáveis, usa o issuer de dev e deriva o link da conta da origem dele", () => {
    expect(
      gatekeyFrontConfig({
        VITE_GATEKEY_ISSUER: "http://localhost:5199/t/mmlo",
        VITE_GATEKEY_CLIENT_ID: "tucano-dev",
      }),
    ).toEqual({
      issuer: "http://localhost:5199/t/mmlo",
      clientId: "tucano-dev",
      accountUrl: "http://localhost:5199/conta",
    });
  });
});
