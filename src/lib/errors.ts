import { ConvexError } from "convex/values";

export function errorMessage(error: unknown): string {
  return error instanceof ConvexError && typeof error.data === "string"
    ? error.data
    : "Não foi possível salvar. Tente de novo.";
}
