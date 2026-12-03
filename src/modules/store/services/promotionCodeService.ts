import { httpsCallable } from "firebase/functions";
import { functions } from "../../../firebase";
import type { CartSelection } from "../types";
import type {
  CodeRedemption,
  PromotionCodeConfig,
  PromotionCodeSnapshot,
} from "../promotionCodeTypes";
const call = async <T>(name: string, input: unknown): Promise<T> => {
  if (!functions)
    throw new Error("Promotion codes are temporarily unavailable.");
  return (await httpsCallable<unknown, T>(functions, name)(input)).data;
};
export const promotionCodeService = {
  list: (workspaceId: string) =>
    call<{ codes: PromotionCodeConfig[] }>("manageStorePromotionCodes", {
      workspaceId,
      action: "list",
    }),
  save: (workspaceId: string, config: PromotionCodeConfig) =>
    call<{ code: PromotionCodeConfig }>("manageStorePromotionCodes", {
      workspaceId,
      action: "save",
      ...(config.id ? { id: config.id } : {}),
      config,
    }),
  disable: (workspaceId: string, id: string) =>
    call<{ code: PromotionCodeConfig }>("manageStorePromotionCodes", {
      workspaceId,
      action: "disable",
      id,
    }),
  action: (workspaceId: string, id: string, action: 'activate' | 'disable' | 'delete' | 'restore') =>
    call<{code:PromotionCodeConfig}>('manageStorePromotionCodes',{workspaceId,id,action,...(action==='delete'?{confirmed:true}:{})}),
  duplicate: (workspaceId: string, id: string, code: string) => call<{code:PromotionCodeConfig}>('manageStorePromotionCodes',{workspaceId,id,code,action:'duplicate'}),
  history: (workspaceId: string, id: string) =>
    call<{ redemptions: CodeRedemption[] }>("manageStorePromotionCodes", {
      workspaceId,
      action: "history",
      id,
    }),
  previewPos: (workspaceId:string,order:Record<string,unknown>,code:string)=>call<{snapshot:PromotionCodeSnapshot}>('manageStorePromotionCodes',{workspaceId,order,code,action:'preview_pos'}),
  preview: (
    slug: string,
    promotionCode: string,
    selections: CartSelection[],
    serviceDate: string,
    groupShareCode?: string,
    schedule?: Record<string, unknown>,
  ) =>
    call<{ snapshot: PromotionCodeSnapshot }>(
      "previewPublicStorePromotionCode",
      {
        slug,
        order: {
          ...schedule, promotionCode,
          selections,
          serviceDate,
          ...(groupShareCode ? { groupShareCode } : {}),
        },
      },
    ),
};
