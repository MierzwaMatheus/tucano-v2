import { DatabaseReader, type MutationCtx, type QueryCtx } from "../_generated/server";
import { getAuthUserId } from "./currentUser";
import { Doc, Id } from "../_generated/dataModel";

export type OwnedTable =
  | "transactions"
  | "creditCards"
  | "categories"
  | "contacts"
  | "shoppingLists"
  | "shoppingItems"
  | "productCatalog"
  | "envelopes"
  | "envelopeTypes"
  | "recurringRules";

export async function getOwned<T extends OwnedTable>(
  db: DatabaseReader,
  id: Id<T>,
  userId: Id<"users">,
  notFoundMessage: string,
): Promise<Doc<T>> {
  const doc = (await db.get(id)) as Doc<T> | null;
  if (!doc || doc.userId !== userId) throw new Error(notFoundMessage);
  return doc;
}

export async function requireUserId(ctx: QueryCtx | MutationCtx): Promise<Id<"users">> {
  const userId = await getAuthUserId(ctx);
  if (!userId) throw new Error("Não autenticado");
  return userId;
}
