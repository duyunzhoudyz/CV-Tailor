import { channelDossierFields } from '../../core/resumeSchema';
import type { SubmissionTrackConfig, SubmissionTrackId } from './types';

const resumeDefaults = {
  version: '1', mode: 'resume', papers: ['A4'], maxPages: 2,
  allowOnePageFitter: true, penalizeMultiPage: true, penalizeUnquantified: true,
  exemptNeutralVerbs: [], allowAvatar: true, anonymousPublicExam: false, enforceEeo: false,
  checkEducation: true, checkInternshipSeparation: false, checkRepresentativeWorks: false,
  paywall: false, sectionPriority: [], draftDossierFields: [], hints: [],
} as const satisfies Omit<SubmissionTrackConfig, 'id' | 'label'>;

export const submissionTracks: Readonly<Record<SubmissionTrackId, SubmissionTrackConfig>> = {
  'cn-ats-resume': {
    ...resumeDefaults, id: 'cn-ats-resume', label: '企业附件',
    checkInternshipSeparation: true,
    hints: ['北森 / Moka 等企业网申可附 1–2 页 PDF。', '检查院校、学历/学位、专业、起止时间，实习与全职分列。'],
  },
  'cn-platform-card': {
    ...resumeDefaults, id: 'cn-platform-card', label: '直聘平台卡片', mode: 'card', maxPages: null,
    allowOnePageFitter: false, penalizeMultiPage: false, checkEducation: false, allowAvatar: false,
    draftDossierFields: channelDossierFields['cn-platform-card'],
    hints: ['复制到 BOSS 直聘或猎聘后，核对意向与平台字段。'],
  },
  'cn-institutional': {
    ...resumeDefaults, id: 'cn-institutional', label: '报名表投递',
    exemptNeutralVerbs: ['负责', '配合', '参与'], anonymousPublicExam: true,
    draftDossierFields: channelDossierFields['cn-institutional'],
    hints: ['报名表实名填写。公考匿名材料需遮盖姓名、学校及可识别信息。', '证件照规格提示：一寸 295×413 像素；底色及格式请以公告为准。'],
  },
  'academic-clinical-cv': {
    ...resumeDefaults, id: 'academic-clinical-cv', label: '临床/学术长 CV', mode: 'cv', maxPages: null,
    allowOnePageFitter: false, penalizeMultiPage: false, penalizeUnquantified: false,
    checkRepresentativeWorks: true,
    sectionPriority: ['block:publications', 'block:clinical-practice', 'block:credentials', 'core:certifications', 'core:education'],
    hints: ['按实际状态标注论著、基金、规培与执业资格。'],
  },
  'international-en': {
    ...resumeDefaults, id: 'international-en', label: '海外英文网申',
    papers: ['A4', 'Letter'], allowAvatar: false, enforceEeo: true, checkEducation: false,
    draftDossierFields: channelDossierFields['international-en'],
    hints: ['Verify your LinkedIn URL and work authorization for the destination country.', 'Use A4 or Letter as requested. Leave the photo and EEO-sensitive fields out.'],
  },
};
