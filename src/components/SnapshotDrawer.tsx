import React, { useState } from 'react';
import {
  RiDeleteBinLine,
  RiHistoryLine,
  RiRestartLine,
  RiSave3Line,
} from '@remixicon/react';
import { Drawer, DrawerBody, DrawerHeader } from '@/components/base/drawer/drawer';
import { Input } from '@/components/base/input/input';
import { Button } from '@/components/base/buttons/button';
import { IconButton } from '@/components/base/buttons/icon-button';
import { Chip } from '@/components/base/badges/chip';
import { AlertDialog } from '@/components/base/modal/modal';
import type { ResumeDocument } from '@/core/resumeSchema';
import { useOptionalI18n } from '@/core/i18n';

export interface StoredSnapshot {
  id: string;
  label: string;
  savedAt: string;
  fingerprint: string;
  overallScore: number;
  isBaseline?: boolean;
  document: ResumeDocument;
}

interface SnapshotDrawerProps {
  isOpen: boolean;
  snapshots: StoredSnapshot[];
  maxSnapshots: number;
  currentRole: string;
  onSaveSnapshot: (customLabel: string) => void;
  onRestoreSnapshot: (snap: StoredSnapshot) => void;
  onDeleteSnapshot: (id: string) => void;
  onOpenUpgradeModal: () => void;
  onClose: () => void;
}

export const SnapshotDrawer: React.FC<SnapshotDrawerProps> = ({
  isOpen,
  snapshots,
  maxSnapshots,
  currentRole,
  onSaveSnapshot,
  onRestoreSnapshot,
  onDeleteSnapshot,
  onOpenUpgradeModal,
  onClose,
}) => {
  const locale = useOptionalI18n()?.locale ?? 'zh-CN';
  const isEn = locale === 'en-US';
  const [labelDraft, setLabelDraft] = useState('');
  const [pendingDelete, setPendingDelete] = useState<StoredSnapshot | null>(null);

  const handleSave = () => {
    const role = currentRole.trim() || (isEn ? 'General' : '通用版');
    onSaveSnapshot(labelDraft.trim() || (isEn ? `${role} · Manual Snapshot` : `${role} · 手动快照`));
    setLabelDraft('');
  };

  return (
    <>
      <Drawer
        isOpen={isOpen}
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
        placement="end"
        size="md"
      >
        <DrawerHeader
          icon={RiHistoryLine}
          title={isEn
            ? `Snapshots (${snapshots.length} / ${maxSnapshots})`
            : `版本快照（${snapshots.length} / ${maxSnapshots}）`}
          description={isEn
            ? 'Save tailored versions for different roles and restore them anytime.'
            : '保存不同岗位的定制版本，随时一键回滚'}
          closeLabel={isEn ? 'Close snapshots' : '关闭快照抽屉'}
        />

        <DrawerBody className="space-y-4">
          <div className="space-y-2 rounded-2xl border border-separator-border bg-background-secondary-default p-3.5">
            <Input
              label={isEn ? 'Name this version' : '为当前版本命名'}
              size="small"
              value={labelDraft}
              onChange={setLabelDraft}
              placeholder={isEn
                ? 'e.g., ByteDance - Staff Frontend'
                : `例如：字节跳动-${currentRole || 'AI前端'}-终版`}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleSave();
                }
              }}
            />
            <div className="flex items-center justify-between gap-2">
              <Button
                variant="primary"
                size="small"
                leadingIcon={RiSave3Line}
                onClick={handleSave}
              >
                {isEn ? 'Save snapshot' : '保存当前快照'}
              </Button>
              {snapshots.length >= maxSnapshots ? (
                <Button variant="secondary" size="xs" onClick={onOpenUpgradeModal}>
                  {isEn ? 'Upgrade to 30 snapshots (Pro)' : '升级至 30 份容量 (Pro)'}
                </Button>
              ) : null}
            </div>
          </div>

          {snapshots.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border-button-default p-6 text-center text-body-2-regular text-text-tertiary">
              {isEn ? 'No snapshots yet. Importing a résumé saves its original version as a baseline.' : '尚未保存任何版本快照；导入老简历会自动锁定「老简历原始基线快照」。'}
            </div>
          ) : (
            <div className="space-y-2.5">
              {snapshots.map((snap) => (
                <div
                  key={snap.id}
                  className="space-y-2 rounded-2xl border border-border-button-default bg-background-primary-default p-3.5 shadow-2xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-body-medium text-text-primary">
                          {snap.label}
                        </span>
                        {snap.isBaseline ? (
                          <Chip color="orange" variant="caption">
                            {isEn ? 'Original baseline' : '原始基线'}
                          </Chip>
                        ) : null}
                      </div>
                      <div className="mt-1 text-caption-1-regular text-text-tertiary">
                        {new Date(snap.savedAt).toLocaleString(locale)}
                      </div>
                    </div>
                    <Chip
                      color={
                        snap.overallScore >= 85
                          ? 'lime'
                          : snap.overallScore >= 72
                            ? 'blue'
                            : 'orange'
                      }
                      variant="caption"
                    >
                      {isEn ? `${snap.overallScore} / 100` : `${snap.overallScore} 分`}
                    </Chip>
                  </div>

                  <div className="flex items-center justify-end gap-1 pt-1">
                    <Button
                      variant="secondary"
                      size="xs"
                      leadingIcon={RiRestartLine}
                      onClick={() => {
                        onRestoreSnapshot(snap);
                        onClose();
                      }}
                    >
                      {isEn ? 'Restore' : '恢复'}
                    </Button>
                    <IconButton
                      size="small"
                      icon={RiDeleteBinLine}
                      aria-label={isEn ? `Delete snapshot ${snap.label}` : `删除快照 ${snap.label}`}
                      onClick={() => setPendingDelete(snap)}
                      className="text-text-error-primary"
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </DrawerBody>
      </Drawer>

      <AlertDialog
        isOpen={Boolean(pendingDelete)}
        onOpenChange={(open) => {
          if (!open) setPendingDelete(null);
        }}
        title={isEn ? 'Delete this snapshot?' : '确认删除该版本快照？'}
        description={
          pendingDelete
            ? isEn
              ? `“${pendingDelete.label}” (${pendingDelete.overallScore}/100) will be permanently deleted. Your current résumé will not change.`
              : `将永久移除「${pendingDelete.label}」（${pendingDelete.overallScore} 分），当前正在编辑的画布不受影响。`
            : ''
        }
        confirmLabel={isEn ? 'Delete snapshot' : '确认删除'}
        cancelLabel={isEn ? 'Cancel' : '取消'}
        onConfirm={() => {
          if (pendingDelete) {
            onDeleteSnapshot(pendingDelete.id);
            setPendingDelete(null);
          }
        }}
      />
    </>
  );
};
