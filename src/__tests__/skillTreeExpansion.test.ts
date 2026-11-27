import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React, { useState } from 'react';
import {
  COMMON_CERTIFICATIONS,
  SKILL_CATEGORY_TREE,
  type TreeOption,
} from '../methodology/careerProfiles';
import { TreeSelectField } from '../components/form/TreeSelectField';
import { PRESET_SKILL_CATEGORIES } from '../components/editor/SkillsEducationSection';

function collectLeaves(nodes: TreeOption[]): TreeOption[] {
  const leaves: TreeOption[] = [];
  for (const node of nodes) {
    if (node.children && node.children.length > 0) {
      leaves.push(...collectLeaves(node.children));
    } else {
      leaves.push(node);
    }
  }
  return leaves;
}

function collectAllNodes(nodes: TreeOption[]): TreeOption[] {
  const all: TreeOption[] = [];
  for (const node of nodes) {
    all.push(node);
    if (node.children && node.children.length > 0) {
      all.push(...collectAllNodes(node.children));
    }
  }
  return all;
}

function assertNoDuplicateLabelsInBranch(nodes: TreeOption[]) {
  const seen = new Set<string>();
  for (const node of nodes) {
    const key = node.label.trim().toLowerCase();
    expect(seen.has(key), `duplicate label in same branch: "${node.label}"`).toBe(false);
    seen.add(key);
    if (node.children && node.children.length > 0) {
      assertNoDuplicateLabelsInBranch(node.children);
    }
  }
}

describe('Full-Domain Skill Tree Expansion & TreeSelectField Search Suite', () => {
  it('covers >= 12 top-level domains, >= 550 total leaves, and >= 30 leaves per domain in a clean 3-level hierarchy', () => {
    expect(SKILL_CATEGORY_TREE.length).toBeGreaterThanOrEqual(12);

    const allLeaves = collectLeaves(SKILL_CATEGORY_TREE);
    expect(allLeaves.length).toBeGreaterThanOrEqual(550);

    for (const domain of SKILL_CATEGORY_TREE) {
      expect(domain.children && domain.children.length >= 2, `${domain.label} should have subcategories`).toBe(true);
      const domainLeaves = collectLeaves([domain]);
      expect(
        domainLeaves.length,
        `${domain.label} should contain >= 30 leaf skills (got ${domainLeaves.length})`
      ).toBeGreaterThanOrEqual(30);

      // Verify clean 3-level taxonomy: domain -> subcategory -> leaf
      for (const sub of domain.children!) {
        expect(sub.children && sub.children.length > 0, `${sub.label} should have leaf skills`).toBe(true);
        for (const leaf of sub.children!) {
          expect(leaf.children).toBeUndefined();
          expect(leaf.label.trim()).toBe(leaf.label);
          expect(leaf.label.length).toBeGreaterThan(0);
        }
      }
    }
  });

  it('guarantees globally unique node IDs, globally unique leaf labels, and expanded certifications & preset categories', () => {
    const allNodes = collectAllNodes(SKILL_CATEGORY_TREE);
    const idSet = new Set<string>();
    for (const node of allNodes) {
      expect(idSet.has(node.id), `duplicate node id: "${node.id}"`).toBe(false);
      idSet.add(node.id);
    }

    assertNoDuplicateLabelsInBranch(SKILL_CATEGORY_TREE);

    const allLeaves = collectLeaves(SKILL_CATEGORY_TREE);
    const leafLabelSet = new Set<string>();
    for (const leaf of allLeaves) {
      const normalized = leaf.label.trim().toLowerCase();
      expect(leafLabelSet.has(normalized), `duplicate leaf skill across tree: "${leaf.label}"`).toBe(false);
      leafLabelSet.add(normalized);
    }

    expect(COMMON_CERTIFICATIONS.length).toBeGreaterThanOrEqual(50);
    const certSet = new Set(COMMON_CERTIFICATIONS.map((c) => c.trim().toLowerCase()));
    expect(certSet.size).toBe(COMMON_CERTIFICATIONS.length);

    expect(PRESET_SKILL_CATEGORIES.length).toBeGreaterThanOrEqual(15);
    expect(new Set(PRESET_SKILL_CATEGORIES).size).toBe(PRESET_SKILL_CATEGORIES.length);
  });

  it('filters skills by English/Chinese keywords and subcategory name, auto-expands matches, and toggles selection', async () => {
    const user = userEvent.setup();

    function Harness() {
      const [vals, setVals] = useState<string[]>([]);
      return React.createElement(TreeSelectField, {
        label: '专业技能',
        treeOptions: SKILL_CATEGORY_TREE,
        values: vals,
        onChange: setVals,
      });
    }

    render(React.createElement(Harness));
    await user.click(screen.getByRole('button', { name: '打开技能树选择器' }));

    const totalLeaves = collectLeaves(SKILL_CATEGORY_TREE).length;
    expect(
      await screen.findByText(`共 ${SKILL_CATEGORY_TREE.length} 大类 · ${totalLeaves} 项技能`)
    ).toBeInTheDocument();

    const searchInput = screen.getByRole('searchbox', { name: '搜索技能或分类' });
    const treeGrid = screen.getByRole('treegrid', { name: '技能树' });

    // 1. Case-insensitive English keyword search auto-expands matching AI branch
    await user.type(searchInput, 'vllm');
    const vllmRow = await within(treeGrid).findByRole('row', { name: /vLLM/ });
    expect(screen.getByText(/命中/)).toBeInTheDocument();

    // Check leaf skill
    await user.click(vllmRow);
    await waitFor(() => {
      expect(screen.getByText('已选 1 项')).toBeInTheDocument();
    });

    // Uncheck leaf skill
    await user.click(within(treeGrid).getByRole('row', { name: /vLLM/ }));
    await waitFor(() => {
      expect(screen.getByText('已选 0 项')).toBeInTheDocument();
    });

    // Re-check vLLM then clear search and test Chinese keyword search
    await user.click(within(treeGrid).getByRole('row', { name: /vLLM/ }));
    await waitFor(() => {
      expect(screen.getByText('已选 1 项')).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: '清空搜索' }));
    expect(searchInput).toHaveValue('');

    // 2. Chinese keyword search across domain/leaf
    await user.type(searchInput, '单细胞测序');
    const scRow = await within(treeGrid).findByRole('row', { name: /单细胞测序分析/ });
    await user.click(scRow);
    await waitFor(() => {
      expect(screen.getByText('已选 2 项')).toBeInTheDocument();
    });

    // 3. Subcategory name search exposes its child leaves
    await user.click(screen.getByRole('button', { name: '清空搜索' }));
    await user.type(searchInput, '商业智能');
    expect(await within(treeGrid).findByRole('row', { name: /Tableau/ })).toBeInTheDocument();
  }, 15000);

  it('supports empty-search custom tag fallback and expand-all / collapse-all controls', async () => {
    const user = userEvent.setup();

    function Harness() {
      const [vals, setVals] = useState<string[]>([]);
      return React.createElement(TreeSelectField, {
        label: '专业技能',
        treeOptions: SKILL_CATEGORY_TREE,
        values: vals,
        onChange: setVals,
      });
    }

    render(React.createElement(Harness));
    await user.click(screen.getByRole('button', { name: '打开技能树选择器' }));

    const searchInput = await screen.findByRole('searchbox', { name: '搜索技能或分类' });
    const treeGrid = screen.getByRole('treegrid', { name: '技能树' });

    // Empty search state offers direct custom tag addition
    await user.type(searchInput, 'ZigLang');
    const quickAddBtn = await screen.findByRole('button', { name: /直接添加「ZigLang」/ });
    await user.click(quickAddBtn);
    await waitFor(() => {
      expect(screen.getByText('已选 1 项')).toBeInTheDocument();
      expect(searchInput).toHaveValue('');
    });

    // Collapse all hides expanded leaves; domain-scoped expand restores active domain without mounting unrelated domains
    await user.click(screen.getByRole('button', { name: '全部收起' }));
    expect(within(treeGrid).queryByRole('row', { name: /^TypeScript/ })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '展开当前领域' }));
    expect(await screen.findByText('TypeScript')).toBeInTheDocument();
    expect(screen.queryByText('vLLM')).not.toBeInTheDocument();
  });

  it('guards IME composition Enter & blur, pins preferredRoleCategory, exposes accessible selection state, and operates 2-column rail + selected-only + tray controls', async () => {
    const user = userEvent.setup();

    function Harness() {
      const [vals, setVals] = useState<string[]>([]);
      return React.createElement(TreeSelectField, {
        label: '专业技能',
        treeOptions: SKILL_CATEGORY_TREE,
        values: vals,
        preferredRoleCategory: 'backend',
        onChange: setVals,
      });
    }

    render(React.createElement(Harness));

    // 1. IME composition Enter and blur must NOT commit partial draft text
    const draftInput = screen.getByRole('textbox', { name: '专业技能' });
    await user.type(draftInput, 'zhuan');
    fireEvent.keyDown(draftInput, { key: 'Enter', keyCode: 229, isComposing: true });
    fireEvent.blur(draftInput);
    expect(draftInput).toHaveValue('zhuan');
    expect(screen.queryByText('zhuan')).not.toBeInTheDocument();

    // Regular Enter commits cleanly
    fireEvent.keyDown(draftInput, { key: 'Enter', keyCode: 13 });
    await waitFor(() => {
      expect(draftInput).toHaveValue('');
      expect(screen.getByText('zhuan')).toBeInTheDocument();
    });

    // 2. Open two-column picker -> preferredRoleCategory ('backend') is pinned first & auto-expanded
    await user.click(screen.getByRole('button', { name: '打开技能树选择器' }));
    const domainNav = await screen.findByRole('navigation', { name: '技能大类快捷导航' });
    const navButtons = within(domainNav).getAllByRole('button');
    // Button 0 is "全部领域", Button 1 must be the pinned "后端与分布式架构" with "本岗" marker
    expect(navButtons[1]).toHaveTextContent('后端与分布式架构');
    expect(navButtons[1]).toHaveTextContent('本岗');

    // Collapsed branch placeholder must NOT leak focusable real descendant IDs
    const treeGrid = screen.getByRole('treegrid', { name: '技能树' });
    expect(treeGrid.querySelector('[data-key="sub-fe-core"]')).toBeNull();

    // 3. Switch domain via left navigation rail and verify accessible leaf state + aria-checked checkbox sync
    await user.click(within(domainNav).getByRole('button', { name: /AI \/ 大模型与算法工程/ }));
    const vllmRow = await within(treeGrid).findByRole('row', { name: /vLLM，未选/ });
    expect(within(vllmRow).getByRole('checkbox', { name: 'vLLM' })).toHaveAttribute(
      'aria-checked',
      'false'
    );
    await user.click(vllmRow);
    await waitFor(() => {
      const checkedRow = within(treeGrid).getByRole('row', { name: /vLLM，已选/ });
      expect(checkedRow).toBeInTheDocument();
      expect(within(checkedRow).getByRole('checkbox', { name: 'vLLM' })).toHaveAttribute(
        'aria-checked',
        'true'
      );
    });

    // 4. "仅看已选" filter isolates selected skills, and bottom tray allows removing & closing via "完成"
    await user.click(screen.getByRole('button', { name: /仅看已选/ }));
    expect(within(treeGrid).getByRole('row', { name: /vLLM，已选/ })).toBeInTheDocument();

    const removeTrayBtn = screen.getByRole('button', { name: '移除已选技能 vLLM' });
    await user.click(removeTrayBtn);
    await waitFor(() => {
      expect(screen.getByText('已选 1 项')).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: '清空已选' }));
    await waitFor(() => {
      expect(screen.getByText('已选 0 项')).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: '完成' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: '技能分类树选择器' })).not.toBeInTheDocument();
    });
  }, 15000);
});
