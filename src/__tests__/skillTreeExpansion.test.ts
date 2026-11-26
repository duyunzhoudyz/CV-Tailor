import { describe, expect, it } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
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

    // Collapse all hides expanded leaves; expand all restores visibility across domains
    await user.click(screen.getByRole('button', { name: '全部收起' }));
    expect(within(treeGrid).queryByRole('row', { name: /^TypeScript/ })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '全部展开' }));
    expect(await screen.findByText('TypeScript')).toBeInTheDocument();
    expect(screen.getByText('vLLM')).toBeInTheDocument();
  });
});
