import type { CareerStage, ResumeDocument, ResumeSectionKey } from '../../core/resumeSchema';

export type SubmissionTrackId = 'cn-ats-resume' | 'cn-platform-card' | 'cn-institutional' | 'academic-clinical-cv' | 'international-en';
export type DomainFamilyId = 'general' | 'software-ai' | 'product-growth' | 'finance-legal-consulting' | 'hardware-manufacturing-eng' | 'healthcare-pharma' | 'academic-research' | 'public-sector-education' | 'sales-service-retail' | 'design-creative-media' | 'skilled-trades-frontline';
export type CareerStateFlag = 'student' | 'employed' | 'job-seeking' | 'self-employed' | 'on-break' | 'returning' | 'switching' | 'leading' | 'confidential' | 'immediate';
export type EvidenceVisibility = 'private' | 'review-before-share' | 'shareable';
export type EvidenceSourceState = 'imported' | 'user-confirmed' | 'document-checked' | 'unresolved';
export type ExtensionBlockKind = 'publications' | 'credentials' | 'clinical-practice' | 'portfolio' | 'leadership-scope' | 'channel-dossier';
export type PreferredPageLimit = 'auto' | '1-page' | '2-page' | 'unlimited-cv';

export interface AudienceProfile {
  domainFamily: DomainFamilyId;
  secondaryDomainFamily?: DomainFamilyId;
  submissionTrack: SubmissionTrackId;
  states: CareerStateFlag[];
  userConfirmed?: boolean;
}

export interface ExtensionBlockEntry {
  id: string;
  fields: Record<string, string | number | boolean | string[] | undefined>;
  visibility?: EvidenceVisibility;
  evidenceIds?: string[];
}

export interface ExtensionBlock {
  id: string;
  kind: ExtensionBlockKind;
  kindVersion: number;
  title: string;
  visibility?: EvidenceVisibility;
  entries: ExtensionBlockEntry[];
}

export interface EvidenceRecord {
  id: string;
  kind: 'quantity' | 'credential' | 'outcome' | 'text';
  label: string;
  value: Record<string, string | number | boolean | undefined>;
  sourceRef?: {
    section: string;
    itemId?: string;
    fieldPath?: string;
    excerpt?: string;
  };
  state: EvidenceSourceState;
  visibility: EvidenceVisibility;
}

export interface SectionSlot {
  ref: string;
  visible: boolean;
}

export interface ResumeDocumentP1Extensions {
  audienceProfile: AudienceProfile;
  extensionBlocks: ExtensionBlock[];
  evidenceRecords: EvidenceRecord[];
  layout: { sectionSlots?: SectionSlot[] };
}

// Keep accepting legacy documents while W1A adds sectionSlots and unlimited-cv.
export type PolicyResumeDocument = Omit<ResumeDocument, 'layout' | 'targetProfile'> &
  Partial<Omit<ResumeDocumentP1Extensions, 'layout'>> & {
    layout: ResumeDocument['layout'] & ResumeDocumentP1Extensions['layout'];
    targetProfile: Omit<ResumeDocument['targetProfile'], 'preferredPageLimit'> & { preferredPageLimit: PreferredPageLimit };
  };

export type SectionPriority = `core:${ResumeSectionKey}` | `block:${ExtensionBlockKind}`;
export type DossierField = 'politicalStatus' | 'nativePlace' | 'ethnicity' | 'birthDate' | 'gender' | 'maritalStatus' | 'expectedSalary' | 'currentSalary' | 'earliestStartDate' | 'workAuthorization' | 'linkedinUrl' | 'photoSpecNote';
export type InstitutionalPdfField = 'politicalStatus' | 'nativePlace' | 'photoSpecNote' | 'licenseNo';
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
  userOverrides?: PresentationPreferences & { institutionalPdfFields?: readonly InstitutionalPdfField[] };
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
  institutionalPdfFields: readonly InstitutionalPdfField[];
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

export type ResumeViewPurpose = 'editor' | 'audit' | 'byok' | 'a4-pdf' | 'channel-draft';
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
