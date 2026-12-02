export type * from './types';
// Runtime cross-layer consumers import the defining modules directly.
export { submissionTracks } from './tracks';
export { inferAudienceCoordinates, preloadDomainPack, resolvePolicySync } from './policyResolver';
export { buildChannelDraftCard, buildResumeView, evaluateHardGateReadiness } from './resumeViewProjector';
