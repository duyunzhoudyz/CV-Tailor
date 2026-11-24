import { describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { DEFAULT_RESUME_DOCUMENT, SAMPLE_PRESETS } from '../core/sampleResumes';
import { RESUME_TEMPLATES } from '../templates/templateCatalog';
import type { ResumeDocument } from '../core/resumeSchema';
import { auditResumeDocument } from '../methodology/resumeAuditEngine';
import { BasicsSection } from '../components/editor/BasicsSection';
import { SkillsEducationSection } from '../components/editor/SkillsEducationSection';
import { CascaderField } from '../components/form/CascaderField';
import { RegionCascaderField } from '../components/form/RegionCascaderField';
import { ROLE_CASCADER_TREE } from '../methodology/careerProfiles';
import { ResumeSheetRenderer } from '../templates/ResumeSheetRenderer';

function BasicsHarness({ initial }: { initial: ResumeDocument }) {
  const [doc, setDoc] = useState(initial);
  return <BasicsSection doc={doc} onChangeDocument={setDoc} />;
}

function EducationHarness({ initial }: { initial: ResumeDocument }) {
  const [doc, setDoc] = useState(initial);
  const audit = auditResumeDocument(doc);
  return <SkillsEducationSection mode="education" doc={doc} audit={audit} onChangeDocument={setDoc} />;
}

describe('Complex Form Controls & Synchronization Regression Suite', () => {
  it('syncs social years vs campus graduation mode without clamping 2027 to 40 years', async () => {
    const campusPreset = SAMPLE_PRESETS.find((p) => p.id === 'campus-grad')!;
    const { rerender } = render(
      <BasicsSection doc={DEFAULT_RESUME_DOCUMENT} onChangeDocument={() => {}} />
    );
    expect(screen.getByLabelText('工作年限（年）')).toHaveValue('5');

    // Switching to campus preset automatically flips to campus graduation Select instead of "40"
    await act(async () => {
      rerender(<BasicsSection doc={campusPreset.document} onChangeDocument={() => {}} />);
      await Promise.resolve();
    });
    expect(screen.queryByLabelText('工作年限（年）')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /校招届别/ })).toBeInTheDocument();
  });

  it('preserves 100-point GPA (88.5 / 100), allows empty GPA, and supports customSections CRUD + A4 rendering', async () => {
    const user = userEvent.setup();
    const docWithPercentGpa: ResumeDocument = structuredClone(DEFAULT_RESUME_DOCUMENT);
    docWithPercentGpa.education[0].gpa = '88.5 / 100';
    docWithPercentGpa.education.push({
      id: 'edu-empty-gpa',
      school: '复旦大学',
      degree: '硕士研究生',
      major: '软件工程',
      location: '上海',
      startDate: '2021.09',
      endDate: '2024.06',
      gpa: '',
      honors: '',
    });
    docWithPercentGpa.customSections = [
      {
        id: 'cs-papers',
        title: '发表论文与专利',
        items: ['ICML 2026 Oral: Deterministic Structured Generation'],
      },
    ];

    render(<EducationHarness initial={docWithPercentGpa} />);
    const gpaInputs = screen.getAllByLabelText('GPA 数值');
    // 88.5 must NOT be truncated to 8
    expect(gpaInputs[0]).toHaveValue('88.5');
    // Empty GPA must stay empty instead of fabricating 3.8, AND can switch scale to 100-point to enter 92.5
    expect(gpaInputs[1]).toHaveValue('');
    const scaleSelects = screen.getAllByRole('button', { name: /GPA 满分制/ });
    await user.click(scaleSelects[1]);
    await user.click(screen.getByRole('option', { name: '百分制' }));
    await user.type(gpaInputs[1], '92.5');
    await user.tab();
    expect(gpaInputs[1]).toHaveValue('92.5');

    // Custom section is visible and editable
    expect(screen.getByDisplayValue('发表论文与专利')).toBeInTheDocument();
    expect(
      screen.getByText('ICML 2026 Oral: Deterministic Structured Generation')
    ).toBeInTheDocument();

    // Add a new custom section
    await user.click(screen.getByRole('button', { name: /新增扩展模块/ }));
    expect(screen.getByText('扩展模块 #2 标题')).toBeInTheDocument();

    // A4 Sheet renders customSections cleanly
    render(<ResumeSheetRenderer document={docWithPercentGpa} />);
    expect(screen.getByRole('heading', { name: '发表论文与专利' })).toBeInTheDocument();
  });

  it('operates CascaderField two-level selection and sibling clear button without nested interactive elements', async () => {
    const user = userEvent.setup();
    let captured: [string, string] = ['frontend', 'ai-frontend'];

    const { rerender } = render(
      <CascaderField
        label="岗位方向"
        options={ROLE_CASCADER_TREE}
        value={captured}
        allowClear
        onChange={(next) => {
          captured = next;
        }}
      />
    );

    const trigger = screen.getByRole('button', { name: '岗位方向' });
    // Clear button must be a sibling button, NOT nested inside trigger
    const clearBtn = screen.getByRole('button', { name: '清空岗位方向' });
    expect(trigger.contains(clearBtn)).toBe(false);

    await user.click(trigger);
    await user.click(screen.getByRole('button', { name: /后端 \/ 基础架构/ }));
    await user.click(screen.getByRole('button', { name: /Go \/ 分布式系统/ }));
    expect(captured).toEqual(['backend', 'go-distributed']);

    rerender(
      <CascaderField
        label="岗位方向"
        options={ROLE_CASCADER_TREE}
        value={captured}
        allowClear
        onChange={(next) => {
          captured = next;
        }}
      />
    );
    await user.click(screen.getByRole('button', { name: '清空岗位方向' }));
    expect(captured).toEqual(['', '']);
  });

  it('validates email format live in BasicsSection', async () => {
    const user = userEvent.setup();
    render(<BasicsHarness initial={DEFAULT_RESUME_DOCUMENT} />);
    const emailInput = screen.getByLabelText(/电子邮箱/);
    await user.clear(emailInput);
    await user.type(emailInput, 'not-an-email');
    expect(screen.getByText(/邮箱格式无效/)).toBeInTheDocument();
  });

  it('supports China province-city-district 3-level region cascader, freeform input, and bilingual A4 rendering', async () => {
    const user = userEvent.setup();
    let selectedLoc = '';
    render(
      <RegionCascaderField
        label="所在地区"
        value={selectedLoc}
        onChange={(loc) => {
          selectedLoc = loc;
        }}
      />
    );

    await user.click(screen.getByRole('button', { name: '所在地区' }));
    await user.click(screen.getByRole('button', { name: '浙江省' }));
    await user.click(screen.getByRole('button', { name: '杭州市' }));
    await user.click(screen.getByRole('button', { name: '余杭区' }));
    expect(selectedLoc).toBe('浙江 · 杭州 · 余杭区');

    // Bilingual A4 rendering displays dual-language section titles AND real English body content
    const bilingualDoc: ResumeDocument = {
      ...structuredClone(DEFAULT_RESUME_DOCUMENT),
      locale: 'bilingual',
    };
    const { unmount } = render(<ResumeSheetRenderer document={bilingualDoc} />);
    expect(screen.getByRole('heading', { name: '个人优势 · Summary' })).toBeInTheDocument();
    expect(screen.getByText(/Zhiyuan Lin/)).toBeInTheDocument();
    expect(screen.getByText(/CloudMatrix AI Technologies/)).toBeInTheDocument();
    expect(screen.getByText(/至今 \/ Present/)).toBeInTheDocument();
    unmount();

    // Pure English mode renders full English resume (no Chinese body leakage)
    const englishDoc: ResumeDocument = {
      ...structuredClone(DEFAULT_RESUME_DOCUMENT),
      locale: 'en-US',
    };
    render(<ResumeSheetRenderer document={englishDoc} />);
    expect(screen.getByRole('heading', { name: 'Zhiyuan Lin' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Professional Experience' })).toBeInTheDocument();
    expect(screen.getByText(/Spearheaded a rich-text/)).toBeInTheDocument();
    expect(screen.queryByText(/学业成绩：/)).not.toBeInTheDocument();
  });

  it('renders all 16 templates cleanly and deduplicates overlapping bilingual tech stacks with zero React key errors', () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const productPreset = SAMPLE_PRESETS.find((p) => p.id === 'product-growth')!;
    const bilingualProduct: ResumeDocument = {
      ...structuredClone(productPreset.document),
      locale: 'bilingual',
    };

    for (const tpl of RESUME_TEMPLATES) {
      const { unmount } = render(
        <ResumeSheetRenderer document={bilingualProduct} previewTemplateId={tpl.id} />
      );
      const sheet = document.getElementById('resume-a4-sheet');
      expect(sheet).not.toBeNull();
      expect(sheet?.getAttribute('data-template-id')).toBe(tpl.id);
      unmount();
    }

    const dupKeyErrors = errSpy.mock.calls.filter((args) =>
      String(args[0] || '').includes('same key')
    );
    expect(dupKeyErrors).toHaveLength(0);
    errSpy.mockRestore();
  });
});
