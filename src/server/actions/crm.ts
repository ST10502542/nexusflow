"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { defineAction } from "@/server/action";
import * as customers from "@/server/services/customers";
import * as deals from "@/server/services/deals";

const refresh = (customerId?: string) => {
  revalidatePath("/customers");
  revalidatePath("/dashboard");
  revalidatePath("/projects");
  if (customerId) revalidatePath(`/customers/${customerId}`);
};

export const createCustomer = defineAction(customers.customerSchema, (ctx, input) => {
  const r = customers.createCustomer(ctx, input);
  refresh();
  return r;
});

export const updateCustomer = defineAction(customers.customerSchema.extend({ customerId: z.string() }), (ctx, input) => {
  customers.updateCustomer(ctx, input);
  refresh(input.customerId);
  return {};
});

export const deleteCustomer = defineAction(z.object({ customerId: z.string() }), (ctx, input) => {
  customers.deleteCustomer(ctx, input);
  refresh();
  return {};
});

export const createDeal = defineAction(deals.dealSchema, (ctx, input) => {
  const r = deals.createDeal(ctx, input);
  refresh(input.customerId);
  return r;
});

export const updateDeal = defineAction(deals.dealSchema.extend({ dealId: z.string() }), (ctx, input) => {
  const { previousCustomerId } = deals.updateDeal(ctx, input);
  refresh(input.customerId);
  if (previousCustomerId !== input.customerId) refresh(previousCustomerId); // the deal left that customer's page
  return {};
});

// customerId stays in the input for client compatibility but is ignored: the path comes from the deleted row.
export const deleteDeal = defineAction(z.object({ dealId: z.string(), customerId: z.string().optional() }), (ctx, input) => {
  refresh(deals.deleteDeal(ctx, input).customerId);
  return {};
});
