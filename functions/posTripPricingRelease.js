// Explicit application rollout scope. No global write switch and no provider-operation authority.
// This immutable release artifact is reviewed with the exact protected Production candidate.
export const POS_TRIP_PRICING_RELEASE = Object.freeze({
  enabled: false,
  projectId: 'misechef-fa4bf',
  workspaceId: 'stShXwdbIzOh14ItTtQ4hRB5oBz1',
  storeId: 'stShXwdbIzOh14ItTtQ4hRB5oBz1',
  origin: 'https://misechef.ai',
});
const scopeMatches = ({projectId,workspaceId,storeId}={}) => POS_TRIP_PRICING_RELEASE.enabled === true
  && projectId === POS_TRIP_PRICING_RELEASE.projectId
  && workspaceId === POS_TRIP_PRICING_RELEASE.workspaceId
  && storeId === POS_TRIP_PRICING_RELEASE.storeId;
export const productionTripPricingUiEnabled = ({productionBuild,...scope}={}) => productionBuild === true && scopeMatches(scope);
export function productionTripPricingWritesEnabled(db,input,env=process.env){
  if(!scopeMatches({projectId:db?.projectId,workspaceId:input?.workspaceId,storeId:input?.storeId}))return false;
  const project=POS_TRIP_PRICING_RELEASE.projectId;
  if(!(env.GCLOUD_PROJECT||env.GOOGLE_CLOUD_PROJECT)
    || (env.GCLOUD_PROJECT&&env.GCLOUD_PROJECT!==project)
    || (env.GOOGLE_CLOUD_PROJECT&&env.GOOGLE_CLOUD_PROJECT!==project))return false;
  if(env.FUNCTIONS_EMULATOR||env.FIRESTORE_EMULATOR_HOST||env.FIREBASE_AUTH_EMULATOR_HOST||env.POS_TRIP_CHARGES_DEV)return false;
  return env.SELLING_WORKSPACE_ID === POS_TRIP_PRICING_RELEASE.workspaceId
    && env.PUBLIC_SITE_ORIGIN === POS_TRIP_PRICING_RELEASE.origin;
}
