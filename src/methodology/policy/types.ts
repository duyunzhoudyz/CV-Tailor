import type {
  AudienceProfile, CareerStage, CareerStateFlag, DomainFamilyId, DossierField, EvidenceRecord, ExtensionBlock,
  ExtensionBlockKind, PreferredPageLimit, ResumeDocument, ResumeSectionKey, ResumeVisibilityOptions, SectionSlot, SubmissionTrackId,
} from '../../core/resumeSchema';

export type {
  SubmissionTrackId, DomainFamilyId, CareerStateFlag, EvidenceVisibility, EvidenceSourceState, ExtensionBlockKind,
  PreferredPageLimit, AudienceProfile, ExtensionBlockEntry, ExtensionBlock, EvidenceRecord, SectionSlot, DossierField,
} from '../../core/resumeSchema';
export type PolicyResumeDocument = ResumeDocument;

export type SectionPriority = `core:${ResumeSectionKey}` | `block:${ExtensionBlockKind}`;
export type PaperSize = 'A4' | 'Letter';

export interface DomainPack {
  id: string;
  version: string;
  domainFamilies: readonly DomainFamilyId[];
  metrics: readonly { unit: string; scope: string; example: string }[];
  evidenceSlots: Readonly<Record<'quantity' | 'outcome' | 'credential' | 'public-proof', string>>;
  strongVerbs: readonly string[];
  neutralVerbs: readonly string[];
  sectionPriority: readonly SectionPriority[];
  byok: { guideline: string; positive: string; negative: string; bannedJargon: readonly string[] };
  greeting: { intro: string; evidenceLabel: string };
}

export interface SubmissionTrackConfig {
  id: SubmissionTrackId;
  version: string;
  label: string;
  mode: 'resume' | 'card' | 'cv';
  papers: readonly PaperSize[];
  maxPages: 1 | 2 | null;
  allowOnePageFitter: boolean;
  penalizeMultiPage: boolean;
  penalizeUnquantified: boolean;
  exemptNeutralVerbs: readonly string[];
  allowAvatar: boolean;
  anonymousPublicExam: boolean;
  enforceEeo: boolean;
  checkEducation: boolean;
  checkInternshipSeparation: boolean;
  checkRepresentativeWorks: boolean;
  paywall: false;
  sectionPriority: readonly SectionPriority[];
  draftDossierFields: readonly DossierField[];
  hints: readonly string[];
}

export interface PresentationPreferences {
  preferredPageLimit?: PreferredPageLimit;
  paper?: PaperSize;
  showAvatar?: boolean;
  sectionPriority?: readonly SectionPriority[];
}

export interface PostingPolicy extends PresentationPreferences {
  jd?: string;
}

export interface ResolvePolicyInput {
  domainFamily?: DomainFamilyId;
  secondaryDomainFamily?: DomainFamilyId;
  careerStage?: CareerStage;
  submissionTrack?: SubmissionTrackId;
  states?: readonly CareerStateFlag[];
  postingPolicy?: PostingPolicy;
  userOverrides?: PresentationPreferences;
}

export interface ResolvedPolicy {
  domainFamily: DomainFamilyId;
  secondaryDomainFamily?: DomainFamilyId;
  careerStage: CareerStage;
  states: readonly CareerStateFlag[];
  track: SubmissionTrackConfig;
  pack: DomainPack;
  packLoaded: boolean;
  secondaryPack?: DomainPack;
  packIds: readonly string[];
  sectionPriority: readonly SectionPriority[];
  preferredPageLimit: PreferredPageLimit;
  paper: PaperSize;
  showAvatar: boolean;
  jd?: string;
  invariants: Readonly<{ preventFabrication: true; preventResponsibilityEscalation: true; privateByDefault: true }>;
  decisions: readonly {
    field: string;
    source: 'core' | 'posting' | 'user' | 'track' | 'stage' | 'state' | 'pack';
    reason: string;
  }[];
  versionKey: string;
}

export interface AudienceInferenceResult extends AudienceProfile {
  careerStage: CareerStage;
  confidence: 'high' | 'medium' | 'low';
  capsule: string;
  signals: readonly { domainFamily: DomainFamilyId; score: number }[];
}

export type HardGateStatus = 'ready' | 'warning' | 'blocked';
export interface HardGateCheck {
  kind: 'degree' | 'major' | 'years' | 'credential' | 'language' | 'political-status' | 'education' | 'internship' | 'eeo' | 'representative-works';
  status: HardGateStatus;
  requirement: string;
  note: string;
}

export interface HardGateReadinessReport {
  status: HardGateStatus;
  checks: readonly HardGateCheck[];
  effectiveFullTimeMonths: number | null;
}

export interface ChannelDraftCard {
  track: SubmissionTrackId;
  locale: 'zh-CN' | 'en-US';
  title: string;
  fields: Readonly<Record<string, string>>;
  tags: readonly string[];
  greeting?: string;
  summary?: string;
  timeline?: readonly { label: string; startDate: string; endDate: string }[];
  representativeWorks?: readonly { title: string; venue?: string; year?: string; status?: string; authorRole?: string; link?: string }[];
  hints: readonly string[];
}

export type ResumeViewPurpose = 'editor' | 'audit' | ResumeVisibilityOptions['purpose'];
export interface ResumeProjectedView extends Pick<ResumeDocument, 'basics' | 'experience' | 'projects' | 'skills' | 'education' | 'certifications' | 'customSections'> {
  purpose: ResumeViewPurpose;
  track: SubmissionTrackId;
  locale: ResumeDocument['locale'];
  targetRole: string;
  sectionSlots: readonly SectionSlot[];
  extensionBlocks: readonly ExtensionBlock[];
  evidenceRecords: readonly EvidenceRecord[];
  showAvatar: boolean;
  paper: PaperSize;
}
